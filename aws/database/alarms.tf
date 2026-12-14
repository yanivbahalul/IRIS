# Where CloudWatch alarms are sent. Made here, with the database, so a rebuild of ../app
# keeps the email subscription that is already confirmed (AWS asks to confirm every new one).

# the settings live in Secrets Manager (iris/settings): ./iris.sh writes them, and you can edit them in the AWS console
data "aws_secretsmanager_secret_version" "settings" {
  secret_id = "iris/settings"
}

locals {
  # where CloudWatch alarms are sent; AWS emails a confirmation link first
  alarm_email = nonsensitive(lookup(jsondecode(data.aws_secretsmanager_secret_version.settings.secret_string), "alarm_email", ""))
}

resource "aws_sns_topic" "alarms" {
  name = "iris-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count     = local.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = local.alarm_email
}

data "aws_caller_identity" "me" {}

# Who may send to the topic: this account (the CloudWatch alarms, as in the default policy),
# and EventBridge, for the rules in ../app that email when a server stops or runs again (named iris-*).
resource "aws_sns_topic_policy" "alarms" {
  arn = aws_sns_topic.alarms.arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "ThisAccount"
        Effect    = "Allow"
        Principal = { AWS = "*" }
        Action = ["SNS:GetTopicAttributes", "SNS:SetTopicAttributes", "SNS:AddPermission", "SNS:RemovePermission",
        "SNS:DeleteTopic", "SNS:Subscribe", "SNS:ListSubscriptionsByTopic", "SNS:Publish"]
        Resource  = aws_sns_topic.alarms.arn
        Condition = { StringEquals = { "AWS:SourceOwner" = data.aws_caller_identity.me.account_id } }
      },
      {
        Sid       = "EventBridgeServerState"
        Effect    = "Allow"
        Principal = { Service = "events.amazonaws.com" }
        Action    = "sns:Publish"
        Resource  = aws_sns_topic.alarms.arn
        Condition = { ArnLike = { "aws:SourceArn" = "arn:aws:events:${var.region}:${data.aws_caller_identity.me.account_id}:rule/iris-*" } }
      },
    ]
  })
}

output "alarms_topic_arn" { value = aws_sns_topic.alarms.arn }
