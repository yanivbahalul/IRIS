# CloudFront is the front door: HTTPS with a real certificate (*.cloudfront.net), so neither the browser nor the
# Gmail add-on has to accept a self-signed one. It passes every request to the load balancer and caches nothing.

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

# every header, cookie and query string goes to the servers, except Host (the load balancer has its own)
data "aws_cloudfront_origin_request_policy" "all_but_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

resource "aws_cloudfront_distribution" "main" {
  enabled         = true
  comment         = "IRIS"
  price_class     = "PriceClass_100" # Europe and North America only: the cheapest
  http_version    = "http2and3"
  is_ipv6_enabled = true

  origin {
    origin_id   = "alb"
    domain_name = aws_lb.main.dns_name
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only" # inside AWS, to a load balancer that accepts only CloudFront
      origin_ssl_protocols   = ["TLSv1.2"]
    }
    custom_header {
      name  = "X-IRIS-Origin"
      value = random_password.origin.result
    }
  }

  default_cache_behavior {
    target_origin_id         = "alb"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_but_host.id
    compress                 = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
