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

# the settings live in Parameter Store under /iris: ./iris.sh writes them, and you can edit them in the AWS console
data "aws_ssm_parameters_by_path" "settings" {
  path            = "/iris"
  with_decryption = true
}

locals {
  settings = zipmap(data.aws_ssm_parameters_by_path.settings.names, data.aws_ssm_parameters_by_path.settings.values)
  base     = data.terraform_remote_state.database.outputs
  vpc_id   = local.base.vpc_id
  vpc_cidr = local.base.vpc_cidr
  azs      = local.base.azs
}
