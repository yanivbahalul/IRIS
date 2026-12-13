# Tells the Gmail add-on the new address at the end of every apply, so nobody has to paste IRIS_URL.
# The add-on is also deployed as an Apps Script web app; its doPost (gmail/addon.js) sets IRIS_URL,
# only with the secret IRIS_TOKEN and only for a CloudFront address.

# Both come from Parameter Store: /iris/addon_webhook, the add-on's web app address (Apps Script > Deploy >
# Manage deployments), and /iris/addon_token, the same secret as the add-on's IRIS_TOKEN script property.
locals {
  addon_webhook = nonsensitive(lookup(local.settings, "/iris/addon_webhook", ""))
  addon_token   = lookup(local.settings, "/iris/addon_token", "")
}

variable "addon_notify" {
  description = "Tell the add-on the new address after apply. iris.bat sets false and does it itself, with curl."
  type        = bool
  default     = true
}

resource "terraform_data" "addon_url" {
  count            = var.addon_notify && local.addon_webhook != "" ? 1 : 0
  triggers_replace = [aws_cloudfront_distribution.main.domain_name]

  provisioner "local-exec" {
    command = <<-SH
      if curl -sL -m 60 --data-urlencode "url=$URL" --data-urlencode "token=$TOKEN" "$HOOK" | grep -q 'IRIS_URL updated'; then
        echo "Gmail add-on: IRIS_URL is now $URL"
      else
        echo "WARNING: the Gmail add-on did not take the new address. Set IRIS_URL by hand: $URL"
      fi
    SH
    environment = {
      URL   = "https://${aws_cloudfront_distribution.main.domain_name}"
      HOOK  = local.addon_webhook
      TOKEN = nonsensitive(local.addon_token) # not printed anywhere; unmarked so the line above is shown
    }
  }
}
