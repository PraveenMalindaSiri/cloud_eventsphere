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
