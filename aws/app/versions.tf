terraform {
  required_version = ">= 1.10"
  # the state lives in S3, so every copy of the repo, on any computer, sees the same AWS.
  # iris.sh creates the bucket (iris-tfstate-<account id>) and passes its name to terraform init.
  backend "s3" {
    key          = "app/terraform.tfstate"
    region       = "eu-north-1"
    encrypt      = true
    use_lockfile = true
  }
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.70" }
    random  = { source = "hashicorp/random", version = "~> 3.6" }
    archive = { source = "hashicorp/archive", version = "~> 2.4" }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "iris" }
  }
}
