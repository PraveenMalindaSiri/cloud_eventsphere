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
  value = "http://127.0.0.1:4566/_aws/execute-api/${aws_api_gateway_rest_api.catalogue.id}/local/api/v1/catalogue/health"
}
output "table_name" {
  value = aws_dynamodb_table.catalogue_events.name
}
output "index_name" {
  value = "published-by-start"
}
output "gateway_base_url" {
  value = "http://127.0.0.1:4566/_aws/execute-api/${aws_api_gateway_rest_api.catalogue.id}/local"
}
output "reservation_lambda_name" { value = aws_lambda_function.reservation.function_name }
output "reservation_role_name" { value = aws_iam_role.reservation.name }
output "reservation_log_group_name" { value = aws_cloudwatch_log_group.reservation.name }
output "capacity_table_name" { value = aws_dynamodb_table.reservation_capacity.name }
output "reservation_table_name" { value = aws_dynamodb_table.reservations.name }
output "reservation_health_url" { value = "http://127.0.0.1:4566/_aws/execute-api/${aws_api_gateway_rest_api.catalogue.id}/local/api/v1/reservation/health" }
