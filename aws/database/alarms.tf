# Where CloudWatch alarms are sent. Made here, with the database, so a rebuild of ../app
# keeps the email subscription that is already confirmed (AWS asks to confirm every new one).

variable "alarm_email" {
  description = "Where CloudWatch alarms are sent. AWS emails a confirmation link first. Set it in terraform.tfvars (Git ignores that file)."
  type        = string
  default     = ""
}

resource "aws_sns_topic" "alarms" {
  name = "iris-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

output "alarms_topic_arn" { value = aws_sns_topic.alarms.arn }
