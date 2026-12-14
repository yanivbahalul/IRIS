# The load balancer: checks each server every 10 seconds, takes one out after 2 missed checks.
# It is not the front door: CloudFront is (cloudfront.tf). The load balancer answers only requests that come
# from CloudFront and carry its secret header; anything else gets 403.

resource "aws_lb" "main" {
  name                       = "iris"
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = aws_subnet.public[*].id
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "app" {
  name                 = "iris-app"
  port                 = 8080
  protocol             = "HTTP"
  vpc_id               = local.vpc_id
  deregistration_delay = 10

  health_check {
    path                = "/health"
    matcher             = "200"
    interval            = 10
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 2
  }
}

resource "aws_lb_target_group_attachment" "app" {
  count            = 2
  target_group_arn = aws_lb_target_group.app.arn
  target_id        = aws_instance.app[count.index].id
  port             = 8080

  # new servers join the load balancer before the old ones leave it (as the servers themselves, in app.tf)
  lifecycle {
    create_before_destroy = true
  }
}

# the secret CloudFront adds to every request, so a request that skips CloudFront is refused
resource "random_password" "origin" {
  length  = 32
  special = false
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "Use the CloudFront address"
      status_code  = "403"
    }
  }
}

resource "aws_lb_listener_rule" "from_cloudfront" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 1

  condition {
    http_header {
      http_header_name = "X-IRIS-Origin"
      values           = [random_password.origin.result]
    }
  }
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
}

# Waits until each new server passes /health. With create_before_destroy on the servers, the old ones
# are removed only after this, so during a code update there is always a healthy server.
resource "terraform_data" "healthy" {
  count            = 2
  triggers_replace = [aws_lb_target_group_attachment.app[count.index].id]

  provisioner "local-exec" {
    command = "aws elbv2 wait target-in-service --region ${var.region} --target-group-arn ${aws_lb_target_group.app.arn} --targets Id=${aws_instance.app[count.index].id},Port=8080"
  }
}
