# The part made ahead of time (../database): the VPC, the RDS database and the alarm topic. Read from its Terraform state.
data "terraform_remote_state" "database" {
  backend = "local"
  config  = { path = "${path.module}/../database/terraform.tfstate" }
}

locals {
  base     = data.terraform_remote_state.database.outputs
  vpc_id   = local.base.vpc_id
  vpc_cidr = local.base.vpc_cidr
  azs      = local.base.azs
}
