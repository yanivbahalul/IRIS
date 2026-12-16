variable "region" {
  description = "AWS region (the same as ../database)"
  type        = string
  default     = "eu-north-1"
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

variable "memo_skip" {
  description = "Senders MEMO ignores, comma-separated (a test address). Empty: MEMO counts everyone."
  type        = string
  default     = ""
}

variable "app_repo" {
  description = "Where the servers download the IRIS code from"
  type        = string
  default     = "https://github.com/yanivbahalul/IRIS"
}

variable "app_commit" {
  description = "The commit the servers run. ./iris.sh sets it to the latest commit on GitHub's main."
  type        = string
  default     = "main"
}
