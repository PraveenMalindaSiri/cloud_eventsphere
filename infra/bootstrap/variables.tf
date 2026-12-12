variable "account_id" { type = string }
variable "region" { type = string }
variable "prefix" { type = string }
variable "support_bucket" { type = string }
variable "oidc_subject" {
  type = string
  validation {
    condition     = can(regex("^repo:[A-Za-z0-9_.@/-]+:ref:refs/heads/main$", var.oidc_subject))
    error_message = "Use the explicitly verified repository/main OIDC subject, including immutable IDs where applicable."
  }
}
variable "existing_oidc_provider_arn" {
  type     = string
  default  = null
  nullable = true
}
variable "credentials_file" { type = string }
variable "config_file" { type = string }
