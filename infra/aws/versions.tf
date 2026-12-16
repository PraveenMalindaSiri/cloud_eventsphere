terraform {
  required_version = ">= 1.16.3, < 2.0.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "6.74.0" }
  }
  # Operator scripts supply the sole project-local working state path.
  backend "local" {}
}
