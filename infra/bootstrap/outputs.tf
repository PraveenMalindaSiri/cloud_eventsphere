output "support_bucket" { value = aws_s3_bucket.session.id }
output "deployment_role_arn" { value = aws_iam_role.delivery.arn }
output "owned_oidc_provider_arn" { value = var.existing_oidc_provider_arn == null ? aws_iam_openid_connect_provider.github[0].arn : null }
