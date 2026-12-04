# Who can talk to whom: internet -> CloudFront (HTTPS) -> load balancer (80, CloudFront only) -> servers (8080)
# -> database (5432) and cache (6379).
# Nothing else comes in.

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "alb" {
  name        = "iris-alb"
  description = "Load balancer: HTTPS from the internet" # AWS cannot rename it in place; the rule below is what counts
  vpc_id      = local.vpc_id

  ingress {
    description     = "HTTP from CloudFront only (its published address list)"
    from_port       = 80
    to_port         = 80
    protocol        = "tcp"
    prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
  }
  egress {
    description = "to the servers"
    from_port   = 8080
    to_port     = 8080
    protocol    = "tcp"
    cidr_blocks = [local.vpc_cidr]
  }
}

resource "aws_security_group" "app" {
  name        = "iris-app"
  description = "Servers: only the load balancer may connect"
  vpc_id      = local.vpc_id

  ingress {
    description     = "IRIS from the load balancer"
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    description = "out through the NAT: live checks, AWS services, packages"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# the database's group is made with the database (../database); this is its one rule
resource "aws_vpc_security_group_ingress_rule" "db_from_app" {
  security_group_id            = local.base.db_security_group_id
  description                  = "PostgreSQL from the servers"
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_security_group" "cache" {
  name        = "iris-cache"
  description = "ElastiCache: only the servers may connect"
  vpc_id      = local.vpc_id

  ingress {
    description     = "Redis from the servers"
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }
}
