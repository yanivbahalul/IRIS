output "url" {
  description = "Open this in the browser, and set it as IRIS_URL in the Gmail add-on"
  value       = "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "dashboard" {
  description = "The CloudWatch dashboard"
  value       = "https://${var.region}.console.aws.amazon.com/cloudwatch/home?region=${var.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.main.dashboard_name}"
}

output "servers" {
  description = "The 2 EC2 servers (open a shell from the console: EC2 > Connect > Session Manager)"
  value       = { A = aws_instance.app[0].id, B = aws_instance.app[1].id }
}
