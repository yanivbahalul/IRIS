# The 2 servers. The IRIS code goes to them as a zip in a private S3 bucket; each server downloads it at boot,
# fetches the public lists, and starts IRIS. A new version of the code means new servers (user_data changes).

data "archive_file" "app" {
  type        = "zip"
  source_dir  = "${path.module}/../.."
  output_path = "${path.module}/build/iris.zip"
  excludes = [
    ".git", ".git/**", "node_modules", "node_modules/**", "aws", "aws/**", "gmail", "gmail/**", "docs", "docs/**",
    "data/top_sites.txt", "data/phishing_domains.txt", "data/impersonated.txt", "data/risky_tlds.txt",
    "data/public_suffix_list.dat", "data/updated.txt", "scans.db", ".env", ".gitignore",
    # not used by the servers: editing them must not mean new servers
    "README.md", "iris.sh", "iris.bat", ".github", ".github/**", ".DS_Store", "**/.DS_Store", ".impeccable", ".impeccable/**",
  ]
}

resource "aws_s3_bucket" "app" {
  bucket_prefix = "iris-app-"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "app" {
  bucket                  = aws_s3_bucket.app.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_object" "app" {
  bucket = aws_s3_bucket.app.id
  key    = "iris.zip"
  source = data.archive_file.app.output_path
  etag   = data.archive_file.app.output_md5
}

# --- what a server is allowed to do (no keys on the machine: it gets short-lived credentials from this role) ---
resource "aws_iam_role" "app" {
  name = "iris-app"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

locals {
  param_arn = "arn:aws:ssm:${var.region}:${data.aws_caller_identity.me.account_id}:parameter/iris"
}

resource "aws_iam_role_policy" "app" {
  name = "iris-app"
  role = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.app.arn}/${aws_s3_object.app.key}" },
      { Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = local.base.db_secret_arn },
      # of the settings in Parameter Store, the servers read only the Google key
      { Effect = "Allow", Action = "ssm:GetParameter", Resource = "${local.param_arn}/safe_browsing_key" },
      {
        Effect   = "Deny"
        Action   = ["ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath"]
        Resource = [local.param_arn, "${local.param_arn}/alarm_email", "${local.param_arn}/addon_webhook", "${local.param_arn}/addon_token"]
      },
    ]
  })
}

# send logs to CloudWatch, and let you open a shell from the AWS console (Session Manager) with no SSH port open
resource "aws_iam_role_policy_attachment" "cloudwatch" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy"
}

resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "app" {
  name = "iris-app"
  role = aws_iam_role.app.name
}

data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "app" {
  count                       = 2
  ami                         = data.aws_ssm_parameter.al2023.value
  instance_type               = var.instance_type
  subnet_id                   = aws_subnet.app[count.index].id
  vpc_security_group_ids      = [aws_security_group.app.id]
  iam_instance_profile        = aws_iam_instance_profile.app.name
  associate_public_ip_address = false
  user_data_replace_on_change = true

  user_data = templatefile("${path.module}/user_data.sh.tftpl", {
    server        = count.index == 0 ? "A" : "B"
    region        = var.region
    node_version  = var.node_version
    app_zip       = "s3://${aws_s3_bucket.app.id}/${aws_s3_object.app.key}"
    app_md5       = data.archive_file.app.output_md5
    start_sh      = file("${path.module}/start.sh")
    db_host       = local.base.db_address
    db_name       = local.base.db_name
    db_secret_arn = local.base.db_secret_arn
    sb_param      = "/iris/safe_browsing_key"
    log_group     = aws_cloudwatch_log_group.app.name
    cache_url     = "redis://${aws_elasticache_cluster.main.cache_nodes[0].address}:6379"
  })

  metadata_options {
    http_tokens = "required"
  }

  root_block_device {
    volume_type = "gp3"
    encrypted   = true
  }

  tags = { Name = "iris-${count.index == 0 ? "a" : "b"}" }

  depends_on = [aws_nat_gateway.main, aws_route_table_association.app]
}
