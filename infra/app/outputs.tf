output "url" {
  description = "Open this in the browser (self-signed certificate: accept the warning once)"
  value       = "https://${aws_lb.main.dns_name}"
}

output "dashboard" {
  description = "The CloudWatch dashboard"
  value       = "https://${var.region}.console.aws.amazon.com/cloudwatch/home?region=${var.region}#dashboards/dashboard/${aws_cloudwatch_dashboard.main.dashboard_name}"
}

output "servers" {
  description = "The 2 EC2 servers (open a shell from the console: EC2 > Connect > Session Manager)"
  value       = { A = aws_instance.app[0].id, B = aws_instance.app[1].id }
}
