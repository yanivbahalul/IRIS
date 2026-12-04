# The Google Safe Browsing key lives here, not in the code. The servers read it with their IAM role.
resource "aws_secretsmanager_secret" "safe_browsing" {
  name                    = "iris/safe-browsing-key"
  description             = "Google Safe Browsing API key for the IRIS live checks"
  recovery_window_in_days = 0 # deleted at once on destroy, so the next apply can create it again
}

resource "aws_secretsmanager_secret_version" "safe_browsing" {
  count         = var.safe_browsing_key == "" ? 0 : 1
  secret_id     = aws_secretsmanager_secret.safe_browsing.id
  secret_string = var.safe_browsing_key
}
