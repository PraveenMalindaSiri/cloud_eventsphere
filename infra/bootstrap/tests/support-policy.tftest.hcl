# Mocked policy regression only: no backend or AWS account is configured.
mock_provider "aws" {}
run "exact_support_bucket_metadata_and_objects" {
  command = plan
  variables {
    account_id                 = "123456789012"
    region                     = "ap-south-1"
    prefix                     = "eventsphere-private-pilot"
    support_bucket             = "eventsphere-private-pilot-123456789012-ap-south-1-session"
    oidc_subject               = "repo:unit-owner@17/unit-repo@23:ref:refs/heads/main"
    existing_oidc_provider_arn = null
    credentials_file           = "unused-mock-profile"
    config_file                = "unused-mock-config"
  }
  assert {
    condition = length([
      for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement
      if statement.Resource == "arn:aws:s3:::${var.support_bucket}" && contains(statement.Action, "s3:ListBucket") && try(statement.Condition, null) == null
    ]) == 1
    error_message = "HeadBucket (no prefix) and Terraform env:/ listing require metadata listing on the exact dedicated bucket."
  }
  assert {
    condition = length([
      for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement
      if statement.Resource == ["arn:aws:s3:::${var.support_bucket}/application/terraform.tfstate", "arn:aws:s3:::${var.support_bucket}/sessions/*"]
    ]) == 1
    error_message = "Metadata listing must not expand object access or permit non-default workspace state."
  }
  assert {
    condition = alltrue([
      for action in ["s3:GetBucketAcl", "s3:GetBucketCORS", "s3:GetBucketWebsite", "s3:GetAccelerateConfiguration", "s3:GetBucketRequestPayment", "s3:GetBucketLogging", "s3:GetLifecycleConfiguration", "s3:GetReplicationConfiguration", "s3:GetBucketObjectLockConfiguration"] :
      length([for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement
        if contains(statement.Action, action) && statement.Resource == "arn:aws:s3:::${var.prefix}-${var.account_id}-${var.region}-web"
      ]) == 1 && length([for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement if contains(statement.Action, action)]) == 1
    ])
    error_message = "Pinned aws_s3_bucket reads must be allowed only on the exact frontend bucket, without object or support-bucket grants."
  }
  assert {
    condition = alltrue([
      for action in ["logs:ListTagsForResource", "logs:TagResource", "logs:UntagResource"] :
      length([for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement
        if contains(statement.Action, action) && statement.Resource == [for suffix in ["catalogue", "reservation", "reservation-publisher", "ticketing", "attendee-registration"] : "arn:aws:logs:${var.region}:${var.account_id}:log-group:/aws/lambda/${var.prefix}-${suffix}"]
      ]) == 1 && length([for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement : statement if contains(statement.Action, action)]) == 1
    ])
    error_message = "Log tagging APIs require the five exact unsuffixed log-group ARNs; never a trailing wildcard."
  }
  assert {
    condition = alltrue([for statement in jsondecode(aws_iam_role_policy.delivery.policy).Statement :
      alltrue([for action in statement.Action : !strcontains(action, "*")])
    ])
    error_message = "The delivery role must not gain wildcard actions."
  }
  assert {
    condition     = length(aws_iam_role_policy.delivery.policy) <= 10240 && !aws_s3_bucket.session.force_destroy
    error_message = "Keep the inline policy bounded and require exact version cleanup."
  }
}
