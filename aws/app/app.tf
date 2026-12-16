# The 2 servers. Each one downloads the IRIS code from GitHub at boot, at one fixed commit (var.app_commit),
# fetches the public lists, and starts IRIS. A new commit means new servers (user_data changes).

# --- what a server is allowed to do (no keys on the machine: it gets short-lived credentials from this role) ---
resource "aws_iam_role" "app" {
  name = "iris-app"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

locals {
  # the Google key; Secrets Manager adds a random ending to every secret's ARN
  google_key_arn = "arn:aws:secretsmanager:${var.region}:${data.aws_caller_identity.me.account_id}:secret:iris/google_key-*"
}

resource "aws_iam_role_policy" "app" {
  name = "iris-app"
  role = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      # only two secrets: the database password and the Google key (not iris/settings, which only Terraform reads)
      { Effect = "Allow", Action = "secretsmanager:GetSecretValue", Resource = [local.base.db_secret_arn, local.google_key_arn] },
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

# the newest Amazon Linux 2023, from Amazon itself
data "aws_ami" "al2023" {
  most_recent = true
  owners      = ["amazon"]
  filter {
    name   = "name"
    values = ["al2023-ami-2023.*-kernel-6.18-x86_64"]
  }
}

resource "aws_instance" "app" {
  count                       = 2
  ami                         = data.aws_ami.al2023.id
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
    app_repo      = var.app_repo
    app_commit    = var.app_commit
    start_sh      = file("${path.module}/start.sh")
    db_host       = local.base.db_address
    db_name       = local.base.db_name
    db_secret_arn = local.base.db_secret_arn
    google_secret = "iris/google_key"
    log_group     = aws_cloudwatch_log_group.app.name
    memo_skip     = var.memo_skip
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

  # new code: the new servers are built and join the load balancer first, then the old ones go,
  # so the site never has zero servers (the load balancer sends only to servers that pass /health)
  lifecycle {
    create_before_destroy = true
  }

  depends_on = [aws_nat_gateway.main, aws_route_table_association.app]
}
