variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id)) && var.account_id != "000000000000"
    error_message = "Expected a configured personal AWS account ID."
  }
}
variable "region" {
  type = string
  validation {
    condition     = can(regex("^[a-z]{2}(-[a-z]+){1,2}-[1-9]$", var.region)) && !can(regex("^(cn-|us-gov-|us-iso)", var.region))
    error_message = "Use an explicitly chosen commercial AWS region."
  }
}
variable "prefix" {
  type = string
  validation {
    condition     = can(regex("^eventsphere-[a-z0-9][a-z0-9-]{2,24}$", var.prefix))
    error_message = "Use a unique eventsphere- project/environment prefix."
  }
}
variable "auth_mode" {
  type    = string
  default = "local"
  validation {
    condition     = contains(["local", "github"], var.auth_mode)
    error_message = "Use explicit local-profile or GitHub temporary-credential authentication."
  }
}
variable "credentials_file" {
  type     = string
  default  = null
  nullable = true
}
variable "config_file" {
  type     = string
  default  = null
  nullable = true
}
variable "reserved_concurrency" {
  type    = number
  default = -1
  validation {
    condition     = var.reserved_concurrency == -1
    error_message = "This reviewed pilot uses unreserved concurrency (-1)."
  }
}
