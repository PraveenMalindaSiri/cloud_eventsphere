# Deliberately not a configurable environment: future AWS uses a separate root.
provider "aws" {
  region                      = "us-east-1"
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  skip_region_validation      = true
  max_retries                 = 1

  endpoints {
    apigateway     = "http://127.0.0.1:4566"
    lambda         = "http://127.0.0.1:4566"
    iam            = "http://127.0.0.1:4566"
    cloudwatchlogs = "http://127.0.0.1:4566"
    sts            = "http://127.0.0.1:4566"
    sqs            = "http://127.0.0.1:4566"
    scheduler      = "http://127.0.0.1:4566"
    dynamodb       = "http://127.0.0.1:4566"
  }
}
