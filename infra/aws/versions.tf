terraform {
  required_version = ">= 1.16.3, < 2.0.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "6.74.0" }
  }
  # Session setup supplies the single reviewed bucket/key; never initialise implicitly.
  backend "s3" {}
}
