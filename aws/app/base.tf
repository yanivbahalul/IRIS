# The part made ahead of time (../database): the VPC, the RDS database and the alarm topic. Read from its Terraform state in S3.
data "aws_caller_identity" "me" {}

data "terraform_remote_state" "database" {
  backend = "s3"
  config = {
    bucket = "iris-tfstate-${data.aws_caller_identity.me.account_id}"
    key    = "database/terraform.tfstate"
    region = var.region
  }
}

# the settings live in Secrets Manager (iris/settings): ./iris.sh writes them, and you can edit them in the AWS console
data "aws_secretsmanager_secret_version" "settings" {
  secret_id = "iris/settings"
}

locals {
  settings = jsondecode(data.aws_secretsmanager_secret_version.settings.secret_string)
  base     = data.terraform_remote_state.database.outputs
  vpc_id   = local.base.vpc_id
  vpc_cidr = local.base.vpc_cidr
  azs      = local.base.azs
}
