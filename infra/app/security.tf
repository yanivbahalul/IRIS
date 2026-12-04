# Who can talk to whom: internet -> load balancer (443) -> servers (8080) -> database (5432) and cache (6379).
# Nothing else comes in.

resource "aws_security_group" "alb" {
  name        = "iris-alb"
  description = "Load balancer: HTTPS from the internet"
  vpc_id      = local.vpc_id

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description = "HTTP, only to redirect to HTTPS"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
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
