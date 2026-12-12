terraform {
  required_version = "= 1.16.3"
  required_providers {
    aws = { source = "hashicorp/aws", version = "6.74.0" }
  }
  # The guarded laptop command supplies .local/aws/bootstrap/terraform.tfstate.
  backend "local" {}
}
