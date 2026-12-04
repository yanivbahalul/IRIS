variable "region" {
  description = "AWS region (the same as ../database)"
  type        = string
  default     = "eu-north-1"
}

variable "alarm_email" {
  description = "Where CloudWatch alarms are sent. AWS emails a confirmation link first."
  type        = string
  default     = ""
}

variable "safe_browsing_key" {
  description = "Google Safe Browsing API key. Goes into Secrets Manager only. Set it in terraform.tfvars (Git ignores that file)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "instance_type" {
  type    = string
  default = "t3.micro"
}

variable "cache_node_type" {
  type    = string
  default = "cache.t3.micro"
}

variable "node_version" {
  description = "Node.js version the servers install (IRIS needs 22.5 or newer)"
  type        = string
  default     = "22.12.0"
}
