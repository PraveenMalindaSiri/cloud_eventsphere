locals {
  name     = "eventsphere-local-catalogue"
  artifact = "${path.module}/../../services/catalogue/dist/lambda/function.zip"
}

resource "aws_cloudwatch_log_group" "catalogue" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = 3
}

resource "aws_iam_role" "catalogue" {
  name = local.name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "catalogue_logs" {
  name = "catalogue-logs"
  role = aws_iam_role.catalogue.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.catalogue.arn}:*"
    }]
  })
}

resource "aws_lambda_function" "catalogue" {
  function_name    = local.name
  role             = aws_iam_role.catalogue.arn
  handler          = "handler.handler"
  runtime          = "nodejs24.x"
  architectures    = ["x86_64"]
  memory_size      = 256
  timeout          = 10
  filename         = local.artifact
  source_code_hash = filebase64sha256(local.artifact)
  environment {
    variables = {
      DEPLOYMENT_ENV       = "local"
      CATALOGUE_TABLE_NAME = aws_dynamodb_table.catalogue_events.name
      DYNAMODB_ENDPOINT    = "http://localhost.localstack.cloud:4566"
    }
  }
  depends_on = [aws_iam_role_policy.catalogue_logs, aws_iam_role_policy.catalogue_reads, aws_cloudwatch_log_group.catalogue]
}

resource "aws_dynamodb_table" "catalogue_events" {
  name         = "eventsphere-local-catalogue-events"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "eventId"
  attribute {
    name = "eventId"
    type = "S"
  }
  attribute {
    name = "publicationStatus"
    type = "S"
  }
  attribute {
    name = "listingKey"
    type = "S"
  }
  global_secondary_index {
    name = "published-by-start"
    key_schema {
      attribute_name = "publicationStatus"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "listingKey"
      key_type       = "RANGE"
    }
    projection_type = "ALL"
  }
}

resource "aws_iam_role_policy" "catalogue_reads" {
  name = "catalogue-event-reads"
  role = aws_iam_role.catalogue.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["dynamodb:GetItem"], Resource = aws_dynamodb_table.catalogue_events.arn },
      { Effect = "Allow", Action = ["dynamodb:Query"], Resource = "${aws_dynamodb_table.catalogue_events.arn}/index/published-by-start" }
    ]
  })
}

resource "aws_api_gateway_rest_api" "catalogue" {
  name = local.name
  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_api_gateway_resource" "api" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_rest_api.catalogue.root_resource_id
  path_part   = "api"
}

resource "aws_api_gateway_resource" "v1" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.api.id
  path_part   = "v1"
}

resource "aws_api_gateway_resource" "catalogue" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.v1.id
  path_part   = "catalogue"
}

resource "aws_api_gateway_resource" "proxy" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.catalogue.id
  path_part   = "{proxy+}"
}

resource "aws_api_gateway_method" "proxy" {
  rest_api_id   = aws_api_gateway_rest_api.catalogue.id
  resource_id   = aws_api_gateway_resource.proxy.id
  http_method   = "ANY"
  authorization = "NONE"
  request_parameters = {
    "method.request.path.proxy" = true
  }
}

resource "aws_api_gateway_integration" "proxy" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.proxy.id
  http_method             = aws_api_gateway_method.proxy.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.catalogue.invoke_arn
}

resource "aws_lambda_permission" "gateway" {
  statement_id  = "CatalogueRestLocal"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.catalogue.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/local/*/api/v1/catalogue/*"
}

resource "aws_api_gateway_deployment" "catalogue" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  triggers = {
    routes = sha256(jsonencode({
      path          = aws_api_gateway_resource.proxy.path
      method        = aws_api_gateway_method.proxy.http_method
      authorization = aws_api_gateway_method.proxy.authorization
      parameters    = aws_api_gateway_method.proxy.request_parameters
      integration   = aws_api_gateway_integration.proxy.type
      invoke_method = aws_api_gateway_integration.proxy.integration_http_method
      uri           = aws_api_gateway_integration.proxy.uri
      reservation = {
        path          = aws_api_gateway_resource.reservation_proxy.path
        method        = aws_api_gateway_method.reservation.http_method
        authorization = aws_api_gateway_method.reservation.authorization
        type          = aws_api_gateway_integration.reservation.type
        invoke_method = aws_api_gateway_integration.reservation.integration_http_method
        uri           = aws_api_gateway_integration.reservation.uri
      }
    }))
  }
  depends_on = [aws_api_gateway_integration.proxy, aws_lambda_permission.gateway, aws_api_gateway_integration.reservation, aws_lambda_permission.reservation]
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "local" {
  rest_api_id   = aws_api_gateway_rest_api.catalogue.id
  deployment_id = aws_api_gateway_deployment.catalogue.id
  stage_name    = "local"
}

resource "aws_dynamodb_table" "reservation_capacity" {
  name         = "eventsphere-local-reservation-capacity"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "eventId"
  attribute {
    name = "eventId"
    type = "S"
  }
}
resource "aws_dynamodb_table" "reservations" {
  name         = "eventsphere-local-reservations"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "reservationId"
  attribute {
    name = "reservationId"
    type = "S"
  }
}
resource "aws_cloudwatch_log_group" "reservation" {
  name              = "/aws/lambda/eventsphere-local-reservation"
  retention_in_days = 3
}
resource "aws_iam_role" "reservation" {
  name               = "eventsphere-local-reservation"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_iam_role_policy" "reservation_logs" {
  name   = "reservation-logs"
  role   = aws_iam_role.reservation.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.reservation.arn}:*" }] })
}
resource "aws_iam_role_policy" "reservation_reads" {
  name   = "reservation-capacity-reads"
  role   = aws_iam_role.reservation.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["dynamodb:GetItem"], Resource = aws_dynamodb_table.reservation_capacity.arn }] })
}
resource "aws_lambda_function" "reservation" {
  function_name    = "eventsphere-local-reservation"
  role             = aws_iam_role.reservation.arn
  handler          = "handler.handler"
  runtime          = "nodejs24.x"
  architectures    = ["x86_64"]
  memory_size      = 256
  timeout          = 10
  filename         = "${path.module}/../../services/reservation/dist/lambda/function.zip"
  source_code_hash = filebase64sha256("${path.module}/../../services/reservation/dist/lambda/function.zip")
  environment {
    variables = {
      DEPLOYMENT_ENV             = "local"
      RESERVATION_CAPACITY_TABLE = aws_dynamodb_table.reservation_capacity.name
      RESERVATION_TABLE_NAME     = aws_dynamodb_table.reservations.name
      DYNAMODB_ENDPOINT          = "http://localhost.localstack.cloud:4566"
      CATALOGUE_GATEWAY_BASE_URL = "http://localhost.localstack.cloud:4566/_aws/execute-api/${aws_api_gateway_rest_api.catalogue.id}/local"
    }
  }
  depends_on = [aws_iam_role_policy.reservation_logs, aws_iam_role_policy.reservation_reads]
}
resource "aws_api_gateway_resource" "reservation" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.v1.id
  path_part   = "reservation"
}
resource "aws_api_gateway_resource" "reservation_proxy" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.reservation.id
  path_part   = "{proxy+}"
}
resource "aws_api_gateway_method" "reservation" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.reservation_proxy.id
  http_method        = "GET"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "reservation" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.reservation_proxy.id
  http_method             = aws_api_gateway_method.reservation.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.reservation.invoke_arn
}
resource "aws_lambda_permission" "reservation" {
  statement_id  = "ReservationRestLocal"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.reservation.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/local/GET/api/v1/reservation/*"
}
