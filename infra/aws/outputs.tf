output "api_id" {
  value = aws_api_gateway_rest_api.catalogue.id
}
output "lambda_name" {
  value = aws_lambda_function.catalogue.function_name
}
output "lambda_runtime" {
  value = aws_lambda_function.catalogue.runtime
}
output "role_name" {
  value = aws_iam_role.catalogue.name
}
output "log_group_name" {
  value = aws_cloudwatch_log_group.catalogue.name
}
output "health_url" {
  value = "https://${aws_api_gateway_rest_api.catalogue.id}.execute-api.${var.region}.amazonaws.com/pilot/api/v1/catalogue/health"
}
output "table_name" {
  value = aws_dynamodb_table.catalogue_events.name
}
output "index_name" {
  value = "published-by-start"
}
output "gateway_base_url" {
  value = "https://${aws_api_gateway_rest_api.catalogue.id}.execute-api.${var.region}.amazonaws.com/pilot"
}
output "reservation_lambda_name" { value = aws_lambda_function.reservation.function_name }
output "reservation_role_name" { value = aws_iam_role.reservation.name }
output "reservation_log_group_name" { value = aws_cloudwatch_log_group.reservation.name }
output "capacity_table_name" { value = aws_dynamodb_table.reservation_capacity.name }
output "reservation_table_name" { value = aws_dynamodb_table.reservations.name }
output "reservation_health_url" { value = "https://${aws_api_gateway_rest_api.catalogue.id}.execute-api.${var.region}.amazonaws.com/pilot/api/v1/reservation/health" }

output "account_id" { value = var.account_id }
output "region" { value = var.region }
output "prefix" { value = var.prefix }
output "pool_id" { value = aws_cognito_user_pool.pilot.id }
output "client_id" { value = aws_cognito_user_pool_client.spa.id }
output "cognito_domain" { value = "https://${aws_cognito_user_pool_domain.pilot.domain}.auth.${var.region}.amazoncognito.com" }

output "ticketing_lambda_name" { value = aws_lambda_function.ticketing.function_name }
output "ticketing_role_name" { value = aws_iam_role.ticketing.name }
output "ticketing_log_group_name" { value = aws_cloudwatch_log_group.ticketing.name }
output "ticket_table_name" { value = aws_dynamodb_table.ticket_sets.name }
output "publisher_lambda_name" { value = aws_lambda_function.publisher.function_name }
output "publisher_role_name" { value = aws_iam_role.publisher.name }
output "publisher_log_group_name" { value = aws_cloudwatch_log_group.publisher.name }
output "source_queue_arn" { value = aws_sqs_queue.confirmed.arn }
output "source_queue_url" { value = aws_sqs_queue.confirmed.url }
output "dlq_arn" { value = aws_sqs_queue.dead_letters.arn }
output "dlq_url" { value = aws_sqs_queue.dead_letters.url }
output "ticket_mapping_id" { value = aws_lambda_event_source_mapping.tickets.uuid }
output "schedule_name" { value = aws_scheduler_schedule.publisher.name }
output "schedule_group_name" { value = aws_scheduler_schedule_group.issuance.name }
output "scheduler_role_name" { value = aws_iam_role.scheduler.name }

output "entry_table_name" { value = aws_dynamodb_table.ticket_entries.name }

output "owner_index_name" { value = "organiser-by-start" }
output "attendee_index_name" { value = "attendee-by-created" }

output "registration_lambda_name" { value = aws_lambda_function.registration.function_name }
output "registration_role_name" { value = aws_iam_role.registration.name }
output "registration_log_group_name" { value = aws_cloudwatch_log_group.registration.name }

output "frontend_bucket" { value = aws_s3_bucket.frontend.bucket }
output "frontend_bucket_arn" { value = aws_s3_bucket.frontend.arn }
output "frontend_distribution_id" { value = aws_cloudfront_distribution.frontend.id }
output "frontend_distribution_arn" { value = aws_cloudfront_distribution.frontend.arn }
output "frontend_domain" { value = aws_cloudfront_distribution.frontend.domain_name }
output "frontend_origin" { value = local.frontend_origin }
output "frontend_oac_id" { value = aws_cloudfront_origin_access_control.frontend.id }
output "frontend_cache_policy_id" { value = aws_cloudfront_cache_policy.frontend.id }
output "frontend_headers_policy_id" { value = aws_cloudfront_response_headers_policy.frontend.id }
output "frontend_callback_name" { value = aws_cloudfront_function.callback.name }
