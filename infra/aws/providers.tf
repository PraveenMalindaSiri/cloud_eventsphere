provider "aws" {
  region                   = var.region
  profile                  = "eventsphere-pilot"
  shared_credentials_files = [var.credentials_file]
  shared_config_files      = [var.config_file]
  allowed_account_ids      = [var.account_id]
  skip_metadata_api_check  = true
  default_tags { tags = { Project = var.prefix, Environment = "pilot", ManagedBy = "Terraform" } }
}
