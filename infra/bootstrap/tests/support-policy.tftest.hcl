# Mocked policy regression only: no backend or AWS account is configured.
mock_provider "aws" {}
run "exact_support_bucket_metadata_and_objects" {
  command = plan
  variables {
    account_id                 = "123456789012"
    region                     = "eu-west-1"
    prefix                     = "eventsphere-unit-pilot"
    support_bucket             = "eventsphere-unit-pilot-123456789012-eu-west-1-session"
    oidc_subject               = "repo:unit-owner@17/unit-repo@23:ref:refs/heads/main"
    existing_oidc_provider_arn = null
    credentials_file           = "unused-mock-profile"
    config_file                = "unused-mock-config"
  }
  assert {
    condition = length([
      for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement
      if statement.Sid == "SupportList" && statement.Resource == "arn:aws:s3:::${var.support_bucket}" && statement.Action == ["s3:ListBucket"] && try(statement.Condition, null) == null
    ]) == 1
    error_message = "HeadBucket (no prefix) and Terraform env:/ listing require metadata listing on the exact dedicated bucket."
  }
  assert {
    condition = length([
      for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement
      if statement.Sid == "StateAndPrivateRecords" && statement.Resource == ["arn:aws:s3:::${var.support_bucket}/application/terraform.tfstate", "arn:aws:s3:::${var.support_bucket}/sessions/*"]
    ]) == 1
    error_message = "Metadata listing must not expand object access or permit non-default workspace state."
  }
  assert {
    condition     = length(aws_iam_role_policy.delivery.policy) <= 10240 && !aws_s3_bucket.session.force_destroy
    error_message = "Keep the inline policy bounded and require exact version cleanup."
  }
}
