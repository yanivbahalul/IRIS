# Made ahead of time (the assignment allows it: RDS takes the longest to create).
# The private network, the database in it, and the alarm email (alarms.tf). Everything else is in ../app.

variable "region" {
  type    = string
  default = "eu-north-1"
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  azs = slice(data.aws_availability_zones.available.names, 0, 2)
}

resource "aws_vpc" "main" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = "iris" }
}

# one database subnet in each of the 2 data centers; they keep the VPC's main route table, so no way to the internet
resource "aws_subnet" "db" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.${count.index + 20}.0/24"
  availability_zone = local.azs[count.index]
  tags              = { Name = "iris-db-${count.index + 1}" }
}

resource "aws_db_subnet_group" "main" {
  name       = "iris"
  subnet_ids = aws_subnet.db[*].id
}

# no rule here yet: ../app adds "only the servers, on 5432" once the servers exist
resource "aws_security_group" "db" {
  name        = "iris-db"
  description = "Database: only the servers may connect"
  vpc_id      = aws_vpc.main.id
}

# AWS makes the password itself and keeps it in Secrets Manager: it never appears in code, Git or Terraform state
resource "aws_db_instance" "history" {
  identifier                  = "iris-history"
  engine                      = "postgres"
  engine_version              = "16"
  instance_class              = var.db_instance_class
  allocated_storage           = 20
  storage_type                = "gp3"
  storage_encrypted           = true
  db_name                     = "iris"
  username                    = "iris_admin"
  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.main.name
  vpc_security_group_ids      = [aws_security_group.db.id]
  publicly_accessible         = false
  multi_az                    = false
  backup_retention_period     = 1    # one day of automatic backups: restore to any minute of the last day, costs ~$0
  delete_automated_backups    = true # destroy removes them with the database, so nothing is left that costs money
  skip_final_snapshot         = true
  deletion_protection         = false
  apply_immediately           = true
}

# what ../app needs to know about this part
output "region" { value = var.region }
output "vpc_id" { value = aws_vpc.main.id }
output "vpc_cidr" { value = aws_vpc.main.cidr_block }
output "azs" { value = local.azs }
output "db_subnet_ids" { value = aws_subnet.db[*].id }
output "db_security_group_id" { value = aws_security_group.db.id }
output "db_address" { value = aws_db_instance.history.address }
output "db_name" { value = aws_db_instance.history.db_name }
output "db_identifier" { value = aws_db_instance.history.identifier }
output "db_secret_arn" { value = aws_db_instance.history.master_user_secret[0].secret_arn }
