provider "aws" {
  region                   = var.region
  profile                  = var.auth_mode == "local" ? "eventsphere-pilot" : null
  shared_credentials_files = var.auth_mode == "local" ? [var.credentials_file] : null
  shared_config_files      = var.auth_mode == "local" ? [var.config_file] : null
  allowed_account_ids      = [var.account_id]
  skip_metadata_api_check  = true
  default_tags { tags = { Project = var.prefix, Environment = "pilot", ManagedBy = "Terraform" } }
}
