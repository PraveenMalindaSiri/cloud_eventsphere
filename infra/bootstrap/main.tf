provider "aws" {
  region                   = var.region
  profile                  = "eventsphere-pilot"
  shared_credentials_files = [var.credentials_file]
  shared_config_files      = [var.config_file]
  allowed_account_ids      = [var.account_id]
  skip_metadata_api_check  = true
  default_tags { tags = { Project = var.prefix, Purpose = "temporary-delivery-support", ManagedBy = "Terraform" } }
}
locals {
  account   = "arn:aws:iam::${var.account_id}"
  bucket    = "arn:aws:s3:::${var.support_bucket}"
  web       = "arn:aws:s3:::${var.prefix}-${var.account_id}-${var.region}-web"
  roles     = [for suffix in ["catalogue", "reservation", "reservation-publisher", "ticketing", "attendee-registration", "scheduler"] : "${local.account}:role/${var.prefix}-${suffix}"]
  functions = [for suffix in ["catalogue", "reservation", "reservation-publisher", "ticketing", "attendee-registration"] : "arn:aws:lambda:${var.region}:${var.account_id}:function:${var.prefix}-${suffix}"]
  tables    = [for suffix in ["catalogue-events", "reservation-capacity", "reservations", "ticket-sets", "ticket-entries"] : "arn:aws:dynamodb:${var.region}:${var.account_id}:table/${var.prefix}-${suffix}"]
}
resource "aws_s3_bucket" "session" {
  bucket        = var.support_bucket
  force_destroy = false
}
resource "aws_s3_bucket_public_access_block" "session" {
  bucket                  = aws_s3_bucket.session.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_ownership_controls" "session" {
  bucket = aws_s3_bucket.session.id
  rule { object_ownership = "BucketOwnerEnforced" }
}
resource "aws_s3_bucket_versioning" "session" {
  bucket = aws_s3_bucket.session.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "session" {
  bucket = aws_s3_bucket.session.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}
resource "aws_s3_bucket_policy" "session" {
  bucket = aws_s3_bucket.session.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "TLSOnly", Effect = "Deny", Principal = "*", Action = "s3:*", Resource = [local.bucket, "${local.bucket}/*"], Condition = { Bool = { "aws:SecureTransport" = "false" } } },
      { Sid = "SSE3Only", Effect = "Deny", Principal = "*", Action = "s3:PutObject", Resource = "${local.bucket}/*", Condition = { StringNotEquals = { "s3:x-amz-server-side-encryption" = "AES256" } } }
    ]
  })
}
resource "aws_iam_openid_connect_provider" "github" {
  count          = var.existing_oidc_provider_arn == null ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}
resource "aws_iam_role" "delivery" {
  name                 = "${var.prefix}-github-delivery"
  max_session_duration = 10800
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Action = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = var.existing_oidc_provider_arn != null ? var.existing_oidc_provider_arn : aws_iam_openid_connect_provider.github[0].arn }
      Condition = { StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com", "token.actions.githubusercontent.com:sub" = var.oidc_subject } }
    }]
  })
}
resource "aws_iam_role_policy" "delivery" {
  name = "reviewed-application-session"
  role = aws_iam_role.delivery.id
  policy = jsonencode({
    Version = "2012-10-17"
    // Keep source labels for review; omit optional Sids from the size-limited policy.
    Statement = [for statement in [
      { Sid = "Identity", Effect = "Allow", Action = ["sts:GetCallerIdentity"], Resource = "*" },
      { Sid = "SupportLocation", Effect = "Allow", Action = ["s3:GetBucketLocation", "s3:GetBucketVersioning", "s3:GetEncryptionConfiguration", "s3:GetBucketPublicAccessBlock", "s3:GetBucketOwnershipControls", "s3:GetBucketPolicy", "s3:ListBucket"], Resource = local.bucket },
      # HeadBucket has no s3:prefix; Terraform also lists its env:/ workspace prefix.
      # Only this dedicated bucket's metadata may be listed. Object grants stay exact.
      { Sid = "StateAndPrivateRecords", Effect = "Allow", Action = ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject"], Resource = ["${local.bucket}/application/terraform.tfstate", "${local.bucket}/sessions/*"] },
      { Sid = "ExactLocks", Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = ["${local.bucket}/application/terraform.tfstate.tflock", "${local.bucket}/sessions/operation-lock.json"] },
      { Sid = "ApplicationRoles", Effect = "Allow", Action = ["iam:CreateRole", "iam:DeleteRole", "iam:GetRole", "iam:UpdateAssumeRolePolicy", "iam:PutRolePolicy", "iam:GetRolePolicy", "iam:DeleteRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole", "iam:TagRole", "iam:UntagRole"], Resource = local.roles },
      { Sid = "PassLambdaRoles", Effect = "Allow", Action = ["iam:PassRole"], Resource = slice(local.roles, 0, 5), Condition = { StringEquals = { "iam:PassedToService" = "lambda.amazonaws.com" } } },
      { Sid = "PassSchedulerRole", Effect = "Allow", Action = ["iam:PassRole"], Resource = [local.roles[5]], Condition = { StringEquals = { "iam:PassedToService" = "scheduler.amazonaws.com" } } },
      { Sid = "Functions", Effect = "Allow", Action = ["lambda:CreateFunction", "lambda:GetFunction", "lambda:GetFunctionConfiguration", "lambda:GetPolicy", "lambda:DeleteFunction", "lambda:UpdateFunctionCode", "lambda:UpdateFunctionConfiguration", "lambda:PutFunctionConcurrency", "lambda:DeleteFunctionConcurrency", "lambda:GetFunctionConcurrency", "lambda:AddPermission", "lambda:RemovePermission", "lambda:ListVersionsByFunction", "lambda:ListTags", "lambda:TagResource", "lambda:UntagResource"], Resource = local.functions },
      { Sid = "Mapping", Effect = "Allow", Action = ["lambda:CreateEventSourceMapping", "lambda:GetEventSourceMapping", "lambda:UpdateEventSourceMapping", "lambda:DeleteEventSourceMapping", "lambda:ListTags", "lambda:TagResource", "lambda:UntagResource"], Resource = "arn:aws:lambda:${var.region}:${var.account_id}:event-source-mapping:*" },
      { Sid = "Tables", Effect = "Allow", Action = ["dynamodb:CreateTable", "dynamodb:DescribeTable", "dynamodb:UpdateTable", "dynamodb:DeleteTable", "dynamodb:DescribeContinuousBackups", "dynamodb:UpdateContinuousBackups", "dynamodb:DescribeTimeToLive", "dynamodb:UpdateTimeToLive", "dynamodb:ListTagsOfResource", "dynamodb:TagResource", "dynamodb:UntagResource", "dynamodb:GetResourcePolicy"], Resource = local.tables },
      { Sid = "Queues", Effect = "Allow", Action = ["sqs:CreateQueue", "sqs:GetQueueUrl", "sqs:GetQueueAttributes", "sqs:SetQueueAttributes", "sqs:DeleteQueue", "sqs:ListQueueTags", "sqs:TagQueue", "sqs:UntagQueue"], Resource = ["arn:aws:sqs:${var.region}:${var.account_id}:${var.prefix}-reservation-confirmed", "arn:aws:sqs:${var.region}:${var.account_id}:${var.prefix}-reservation-confirmed-dlq"] },
      { Sid = "Schedule", Effect = "Allow", Action = ["scheduler:CreateSchedule", "scheduler:GetSchedule", "scheduler:UpdateSchedule", "scheduler:DeleteSchedule", "scheduler:CreateScheduleGroup", "scheduler:GetScheduleGroup", "scheduler:DeleteScheduleGroup", "scheduler:ListTagsForResource", "scheduler:TagResource", "scheduler:UntagResource"], Resource = ["arn:aws:scheduler:${var.region}:${var.account_id}:schedule-group/${var.prefix}-issuance", "arn:aws:scheduler:${var.region}:${var.account_id}:schedule/${var.prefix}-issuance/${var.prefix}-publish"] },
      { Sid = "Logs", Effect = "Allow", Action = ["logs:CreateLogGroup", "logs:DeleteLogGroup", "logs:PutRetentionPolicy", "logs:DeleteRetentionPolicy"], Resource = [for f in local.functions : "arn:aws:logs:${var.region}:${var.account_id}:log-group:/aws/lambda/${split(":function:", f)[1]}:*"] },
      # Tagging APIs require exact log-group ARNs without the trailing :*.
      { Sid = "LogTags", Effect = "Allow", Action = ["logs:ListTagsForResource", "logs:TagResource", "logs:UntagResource"], Resource = [for f in local.functions : "arn:aws:logs:${var.region}:${var.account_id}:log-group:/aws/lambda/${split(":function:", f)[1]}"] },
      { Sid = "LogDiscovery", Effect = "Allow", Action = ["logs:DescribeLogGroups"], Resource = "*", Condition = { StringEquals = { "aws:RequestedRegion" = var.region } } },
      { Sid = "RestAPI", Effect = "Allow", Action = ["apigateway:GET", "apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE"], Resource = ["arn:aws:apigateway:${var.region}::/restapis", "arn:aws:apigateway:${var.region}::/restapis/*", "arn:aws:apigateway:${var.region}::/tags/*"] },
      { Sid = "CreatePoolAndDomainDiscovery", Effect = "Allow", Action = ["cognito-idp:CreateUserPool", "cognito-idp:DescribeUserPoolDomain"], Resource = "*", Condition = { StringEquals = { "aws:RequestedRegion" = var.region } } },
      { Sid = "OwnedPool", Effect = "Allow", Action = ["cognito-idp:DescribeUserPool", "cognito-idp:UpdateUserPool", "cognito-idp:DeleteUserPool", "cognito-idp:GetUserPoolMfaConfig", "cognito-idp:SetUserPoolMfaConfig", "cognito-idp:CreateUserPoolClient", "cognito-idp:DescribeUserPoolClient", "cognito-idp:UpdateUserPoolClient", "cognito-idp:DeleteUserPoolClient", "cognito-idp:CreateUserPoolDomain", "cognito-idp:UpdateUserPoolDomain", "cognito-idp:DeleteUserPoolDomain", "cognito-idp:CreateGroup", "cognito-idp:GetGroup", "cognito-idp:UpdateGroup", "cognito-idp:DeleteGroup", "cognito-idp:ListTagsForResource", "cognito-idp:TagResource", "cognito-idp:UntagResource"], Resource = "arn:aws:cognito-idp:${var.region}:${var.account_id}:userpool/*", Condition = { StringEquals = { "aws:ResourceTag/Project" = var.prefix } } },
      { Sid = "WebBucket", Effect = "Allow", Action = ["s3:CreateBucket", "s3:DeleteBucket", "s3:ListBucket", "s3:GetBucketLocation", "s3:GetBucketPolicy", "s3:PutBucketPolicy", "s3:DeleteBucketPolicy", "s3:GetBucketPublicAccessBlock", "s3:PutBucketPublicAccessBlock", "s3:GetBucketOwnershipControls", "s3:PutBucketOwnershipControls", "s3:DeleteBucketOwnershipControls", "s3:GetEncryptionConfiguration", "s3:PutEncryptionConfiguration", "s3:GetBucketVersioning", "s3:GetBucketTagging", "s3:PutBucketTagging", "s3:GetBucketAcl", "s3:GetBucketCORS", "s3:GetBucketWebsite", "s3:GetAccelerateConfiguration", "s3:GetBucketRequestPayment", "s3:GetBucketLogging", "s3:GetLifecycleConfiguration", "s3:GetReplicationConfiguration", "s3:GetBucketObjectLockConfiguration"], Resource = local.web },
      { Sid = "WebObjects", Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${local.web}/*" },
      { Sid = "DistributionsAndCallback", Effect = "Allow", Action = ["cloudfront:CreateDistribution", "cloudfront:CreateDistributionWithTags", "cloudfront:GetDistribution", "cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution", "cloudfront:DeleteDistribution", "cloudfront:CreateInvalidation", "cloudfront:GetInvalidation", "cloudfront:ListTagsForResource", "cloudfront:TagResource", "cloudfront:UntagResource", "cloudfront:CreateFunction", "cloudfront:DescribeFunction", "cloudfront:GetFunction", "cloudfront:UpdateFunction", "cloudfront:PublishFunction", "cloudfront:DeleteFunction"], Resource = ["arn:aws:cloudfront::${var.account_id}:distribution/*", "arn:aws:cloudfront::${var.account_id}:function/${var.prefix}-callback"] },
      { Sid = "GlobalPolicyAPIs", Effect = "Allow", Action = ["cloudfront:CreateOriginAccessControl", "cloudfront:GetOriginAccessControl", "cloudfront:UpdateOriginAccessControl", "cloudfront:DeleteOriginAccessControl", "cloudfront:CreateCachePolicy", "cloudfront:GetCachePolicy", "cloudfront:UpdateCachePolicy", "cloudfront:DeleteCachePolicy", "cloudfront:CreateResponseHeadersPolicy", "cloudfront:GetResponseHeadersPolicy", "cloudfront:UpdateResponseHeadersPolicy", "cloudfront:DeleteResponseHeadersPolicy"], Resource = "*" }
    ] : { for key, value in statement : key => value if key != "Sid" }]
  })
}
