# Tells the Gmail add-on the new address at the end of every apply, so nobody has to paste IRIS_URL.
# The add-on is also deployed as an Apps Script web app; its doPost (gmail/addon.js) sets IRIS_URL,
# only with the secret IRIS_TOKEN and only for a CloudFront address.

variable "addon_webhook" {
  description = "The add-on's web app address (Apps Script > Deploy > Manage deployments). Empty: set IRIS_URL by hand."
  type        = string
  default     = ""
}

variable "addon_token" {
  description = "The same secret as the add-on's IRIS_TOKEN script property. Set it in terraform.tfvars (Git ignores that file)."
  type        = string
  default     = ""
  sensitive   = true
}

resource "terraform_data" "addon_url" {
  count            = var.addon_webhook == "" ? 0 : 1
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
      HOOK  = var.addon_webhook
      TOKEN = nonsensitive(var.addon_token) # not printed anywhere; unmarked so the line above is shown
    }
  }
}
