locals {
  name     = "${var.prefix}-catalogue"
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
  function_name                  = local.name
  role                           = aws_iam_role.catalogue.arn
  handler                        = "handler.handler"
  runtime                        = "nodejs24.x"
  architectures                  = ["x86_64"]
  memory_size                    = 256
  reserved_concurrent_executions = var.reserved_concurrency
  timeout                        = 10
  filename                       = local.artifact
  source_code_hash               = filebase64sha256(local.artifact)
  environment {
    variables = {
      DEPLOYMENT_ENV               = "aws"
      DEPLOYMENT_REGION            = var.region
      DEPLOYMENT_PREFIX            = var.prefix
      CATALOGUE_TABLE_NAME         = aws_dynamodb_table.catalogue_events.name
      RESERVATION_GATEWAY_BASE_URL = "https://${aws_api_gateway_rest_api.catalogue.id}.execute-api.${var.region}.amazonaws.com/pilot"
      COGNITO_POOL_ID              = aws_cognito_user_pool.pilot.id
      COGNITO_CLIENT_ID            = aws_cognito_user_pool_client.spa.id
    }
  }
  depends_on = [aws_iam_role_policy.catalogue_logs, aws_iam_role_policy.catalogue_reads, aws_cloudwatch_log_group.catalogue]
}

resource "aws_dynamodb_table" "catalogue_events" {
  name         = "${var.prefix}-catalogue-events"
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
  attribute {
    name = "organiserId"
    type = "S"
  }
  global_secondary_index {
    name = "organiser-by-start"
    key_schema {
      attribute_name = "organiserId"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "listingKey"
      key_type       = "RANGE"
    }
    projection_type = "ALL"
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
      { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], Resource = aws_dynamodb_table.catalogue_events.arn },
      { Effect = "Allow", Action = ["dynamodb:Query"], Resource = ["${aws_dynamodb_table.catalogue_events.arn}/index/published-by-start", "${aws_dynamodb_table.catalogue_events.arn}/index/organiser-by-start"] }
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
  http_method   = "GET"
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
  statement_id  = "CatalogueRestPilot"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.catalogue.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/GET/api/v1/catalogue/*"
}

resource "aws_api_gateway_deployment" "catalogue" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  triggers = {
    routes = sha256(jsonencode({
      path                = aws_api_gateway_resource.proxy.path
      method              = aws_api_gateway_method.proxy.http_method
      authorization       = aws_api_gateway_method.proxy.authorization
      parameters          = aws_api_gateway_method.proxy.request_parameters
      integration         = aws_api_gateway_integration.proxy.type
      invoke_method       = aws_api_gateway_integration.proxy.integration_http_method
      uri                 = aws_api_gateway_integration.proxy.uri
      catalogue_create    = { method = aws_api_gateway_method.catalogue_create.http_method, uri = aws_api_gateway_integration.catalogue_create.uri }
      catalogue_edit      = { method = aws_api_gateway_method.catalogue_edit.http_method, uri = aws_api_gateway_integration.catalogue_edit.uri }
      reservation_confirm = { method = aws_api_gateway_method.reservation_confirm.http_method, uri = aws_api_gateway_integration.reservation_confirm.uri }
      capacity_edit       = { method = aws_api_gateway_method.capacity_edit.http_method, uri = aws_api_gateway_integration.capacity_edit.uri }
      ticketing_entry     = { method = aws_api_gateway_method.ticketing_entry.http_method, uri = aws_api_gateway_integration.ticketing_entry.uri }
      ticketing           = { path = aws_api_gateway_resource.ticketing_proxy.path, method = aws_api_gateway_method.ticketing.http_method, uri = aws_api_gateway_integration.ticketing.uri }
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
  depends_on = [aws_api_gateway_integration.catalogue_create, aws_lambda_permission.catalogue_create, aws_api_gateway_integration.ticketing_entry, aws_lambda_permission.ticketing_entry, aws_api_gateway_integration.proxy, aws_lambda_permission.gateway, aws_api_gateway_integration.reservation, aws_lambda_permission.reservation, aws_api_gateway_integration.ticketing, aws_lambda_permission.ticketing]
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "pilot" {
  rest_api_id   = aws_api_gateway_rest_api.catalogue.id
  deployment_id = aws_api_gateway_deployment.catalogue.id
  stage_name    = "pilot"
}

resource "aws_dynamodb_table" "reservation_capacity" {
  name         = "${var.prefix}-reservation-capacity"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "eventId"
  attribute {
    name = "eventId"
    type = "S"
  }
}
resource "aws_dynamodb_table" "reservations" {
  name         = "${var.prefix}-reservations"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "reservationId"
  attribute {
    name = "reservationId"
    type = "S"
  }
  attribute {
    name = "attendeeSubject"
    type = "S"
  }
  attribute {
    name = "createdAt"
    type = "S"
  }
  global_secondary_index {
    name = "attendee-by-created"
    key_schema {
      attribute_name = "attendeeSubject"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "createdAt"
      key_type       = "RANGE"
    }
    projection_type    = "INCLUDE"
    non_key_attributes = ["eventId", "quantity", "status"]
  }

  attribute {
    name = "publicationState"
    type = "S"
  }
  attribute {
    name = "pendingKey"
    type = "S"
  }
  global_secondary_index {
    name = "pending-publication"
    key_schema {
      attribute_name = "publicationState"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "pendingKey"
      key_type       = "RANGE"
    }
    projection_type = "KEYS_ONLY"
  }
}
resource "aws_cloudwatch_log_group" "reservation" {
  name              = "/aws/lambda/${var.prefix}-reservation"
  retention_in_days = 3
}
resource "aws_iam_role" "reservation" {
  name               = "${var.prefix}-reservation"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_iam_role_policy" "reservation_logs" {
  name   = "reservation-logs"
  role   = aws_iam_role.reservation.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.reservation.arn}:*" }] })
}
resource "aws_iam_role_policy" "reservation_booking" {
  name = "reservation-booking"
  role = aws_iam_role.reservation.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], Resource = aws_dynamodb_table.reservation_capacity.arn },
    { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem"], Resource = aws_dynamodb_table.reservations.arn },
    { Effect = "Allow", Action = ["dynamodb:Query"], Resource = "${aws_dynamodb_table.reservations.arn}/index/attendee-by-created" }
  ] })
}
resource "aws_lambda_function" "reservation" {
  function_name                  = "${var.prefix}-reservation"
  role                           = aws_iam_role.reservation.arn
  handler                        = "handler.handler"
  runtime                        = "nodejs24.x"
  architectures                  = ["x86_64"]
  memory_size                    = 256
  reserved_concurrent_executions = var.reserved_concurrency
  timeout                        = 15
  filename                       = "${path.module}/../../services/reservation/dist/lambda/function.zip"
  source_code_hash               = filebase64sha256("${path.module}/../../services/reservation/dist/lambda/function.zip")
  environment {
    variables = {
      DEPLOYMENT_ENV             = "aws"
      DEPLOYMENT_REGION          = var.region
      DEPLOYMENT_PREFIX          = var.prefix
      RESERVATION_CAPACITY_TABLE = aws_dynamodb_table.reservation_capacity.name
      RESERVATION_TABLE_NAME     = aws_dynamodb_table.reservations.name
      COGNITO_POOL_ID            = aws_cognito_user_pool.pilot.id
      COGNITO_CLIENT_ID          = aws_cognito_user_pool_client.spa.id
      CATALOGUE_GATEWAY_BASE_URL = "https://${aws_api_gateway_rest_api.catalogue.id}.execute-api.${var.region}.amazonaws.com/pilot"
    }
  }
  depends_on = [aws_iam_role_policy.reservation_logs, aws_iam_role_policy.reservation_booking]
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
  statement_id  = "ReservationRestPilot"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.reservation.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/GET/api/v1/reservation/*"
}

resource "aws_api_gateway_method_settings" "pilot" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  stage_name  = aws_api_gateway_stage.pilot.stage_name
  method_path = "*/*"
  settings {
    throttling_rate_limit  = 5
    throttling_burst_limit = 10
    metrics_enabled        = false
    data_trace_enabled     = false
    logging_level          = "OFF"
  }
}
resource "aws_cognito_user_pool" "pilot" {
  name                = "${var.prefix}-users"
  user_pool_tier      = "LITE"
  mfa_configuration   = "OFF"
  deletion_protection = "INACTIVE"
  admin_create_user_config { allow_admin_create_user_only = false }
  auto_verified_attributes = ["email"]
  email_configuration { email_sending_account = "COGNITO_DEFAULT" }
  verification_message_template { default_email_option = "CONFIRM_WITH_CODE" }
  schema {
    name                = "email"
    attribute_data_type = "String"
    mutable             = true
    required            = true
    string_attribute_constraints {
      min_length = "0"
      max_length = "2048"
    }
  }
  schema {
    name                = "account_type"
    attribute_data_type = "String"
    mutable             = false
    required            = false
    string_attribute_constraints {
      min_length = "1"
      max_length = "16"
    }
  }
  lambda_config { post_confirmation = aws_lambda_function.registration.arn }
  account_recovery_setting {
    recovery_mechanism {
      name     = "admin_only"
      priority = 1
    }
  }
  password_policy {
    minimum_length                   = 14
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 1
  }
}
resource "aws_cognito_user_pool_client" "spa" {
  name                                 = "${var.prefix}-spa"
  user_pool_id                         = aws_cognito_user_pool.pilot.id
  generate_secret                      = false
  read_attributes                      = ["sub", "email", "email_verified"]
  write_attributes                     = ["email", "custom:account_type"]
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "profile"]
  callback_urls                        = ["http://localhost:5173/auth/callback", "${local.frontend_origin}/auth/callback"]
  logout_urls                          = ["http://localhost:5173/", "${local.frontend_origin}/"]
  supported_identity_providers         = ["COGNITO"]
  explicit_auth_flows                  = ["ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors        = "ENABLED"
  enable_token_revocation              = true
  access_token_validity                = 10
  id_token_validity                    = 10
  refresh_token_validity               = 1
  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
}
resource "aws_cognito_user_pool_domain" "pilot" {
  domain                = var.prefix
  user_pool_id          = aws_cognito_user_pool.pilot.id
  managed_login_version = 1
}
resource "aws_cognito_user_group" "attendee" {
  name         = "attendee"
  user_pool_id = aws_cognito_user_pool.pilot.id
}
resource "aws_cognito_user_group" "organiser" {
  name         = "organiser"
  user_pool_id = aws_cognito_user_pool.pilot.id
}
resource "aws_cognito_user_group" "venue_staff" {
  name         = "venue-staff"
  user_pool_id = aws_cognito_user_pool.pilot.id
}

locals {
  issuance_prefix    = var.prefix
  issuance_region    = var.region
  issuance_account   = var.account_id
  issuance_queue_url = "https://sqs.${var.region}.amazonaws.com/${var.account_id}/${var.prefix}-reservation-confirmed"
}
resource "aws_dynamodb_table" "ticket_sets" {
  name         = "${local.issuance_prefix}-ticket-sets"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "reservationId"
  attribute {
    name = "reservationId"
    type = "S"
  }
}
resource "aws_sqs_queue" "dead_letters" {
  name                      = "${local.issuance_prefix}-reservation-confirmed-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
}
resource "aws_sqs_queue" "confirmed" {
  name                       = "${local.issuance_prefix}-reservation-confirmed"
  message_retention_seconds  = 345600
  visibility_timeout_seconds = 90
  sqs_managed_sse_enabled    = true
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.dead_letters.arn, maxReceiveCount = 5 })
}
resource "aws_sqs_queue_redrive_allow_policy" "owned" {
  queue_url            = aws_sqs_queue.dead_letters.id
  redrive_allow_policy = jsonencode({ redrivePermission = "byQueue", sourceQueueArns = [aws_sqs_queue.confirmed.arn] })
}
resource "aws_cloudwatch_log_group" "ticketing" {
  name              = "/aws/lambda/${local.issuance_prefix}-ticketing"
  retention_in_days = 3
}
resource "aws_iam_role" "ticketing" {
  name               = "${local.issuance_prefix}-ticketing"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_iam_role_policy" "ticketing_logs" {
  name   = "ticketing-logs"
  role   = aws_iam_role.ticketing.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.ticketing.arn}:*" }] })
}
resource "aws_iam_role_policy" "ticketing_access" {
  name   = "ticketing-store-queue"
  role   = aws_iam_role.ticketing.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], Resource = aws_dynamodb_table.ticket_sets.arn }, { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem"], Resource = aws_dynamodb_table.ticket_entries.arn }, { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.confirmed.arn }] })
}
resource "aws_lambda_function" "ticketing" {
  function_name                  = "${local.issuance_prefix}-ticketing"
  role                           = aws_iam_role.ticketing.arn
  handler                        = "handler.handler"
  runtime                        = "nodejs24.x"
  architectures                  = ["x86_64"]
  memory_size                    = 256
  timeout                        = 15
  reserved_concurrent_executions = -1
  filename                       = "${path.module}/../../services/ticketing/dist/lambda/function.zip"
  source_code_hash               = filebase64sha256("${path.module}/../../services/ticketing/dist/lambda/function.zip")
  environment { variables = merge({ DEPLOYMENT_ENV = "aws", DEPLOYMENT_REGION = local.issuance_region, DEPLOYMENT_PREFIX = local.issuance_prefix, DEPLOYMENT_ACCOUNT_ID = local.issuance_account, TICKETING_TABLE_NAME = aws_dynamodb_table.ticket_sets.name, TICKETING_ENTRY_TABLE_NAME = aws_dynamodb_table.ticket_entries.name, RESERVATION_QUEUE_ARN = aws_sqs_queue.confirmed.arn }, { COGNITO_POOL_ID = aws_cognito_user_pool.pilot.id, COGNITO_CLIENT_ID = aws_cognito_user_pool_client.spa.id }) }
  depends_on = [aws_iam_role_policy.ticketing_logs, aws_iam_role_policy.ticketing_access]
}
resource "aws_lambda_event_source_mapping" "tickets" {
  event_source_arn                   = aws_sqs_queue.confirmed.arn
  function_name                      = aws_lambda_function.ticketing.arn
  batch_size                         = 5
  maximum_batching_window_in_seconds = 0
  function_response_types            = ["ReportBatchItemFailures"]
  scaling_config { maximum_concurrency = 2 }
}
resource "aws_api_gateway_resource" "ticketing" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.v1.id
  path_part   = "ticketing"
}
resource "aws_api_gateway_resource" "ticketing_proxy" {
  rest_api_id = aws_api_gateway_rest_api.catalogue.id
  parent_id   = aws_api_gateway_resource.ticketing.id
  path_part   = "{proxy+}"
}
resource "aws_api_gateway_method" "ticketing" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.ticketing_proxy.id
  http_method        = "GET"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "ticketing" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.ticketing_proxy.id
  http_method             = aws_api_gateway_method.ticketing.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.ticketing.invoke_arn
}
resource "aws_lambda_permission" "ticketing" {
  statement_id  = "TicketingRest"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.ticketing.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/GET/api/v1/ticketing/*"
}
resource "aws_cloudwatch_log_group" "publisher" {
  name              = "/aws/lambda/${local.issuance_prefix}-reservation-publisher"
  retention_in_days = 3
}
resource "aws_iam_role" "publisher" {
  name               = "${local.issuance_prefix}-reservation-publisher"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_iam_role_policy" "publisher_logs" {
  name   = "publisher-logs"
  role   = aws_iam_role.publisher.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.publisher.arn}:*" }] })
}
resource "aws_iam_role_policy" "publisher_access" {
  name   = "reservation-publication"
  role   = aws_iam_role.publisher.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:UpdateItem"], Resource = aws_dynamodb_table.reservations.arn }, { Effect = "Allow", Action = ["dynamodb:Query"], Resource = "${aws_dynamodb_table.reservations.arn}/index/pending-publication" }, { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.confirmed.arn }] })
}
resource "aws_lambda_function" "publisher" {
  function_name                  = "${local.issuance_prefix}-reservation-publisher"
  role                           = aws_iam_role.publisher.arn
  handler                        = "handler.handler"
  runtime                        = "nodejs24.x"
  architectures                  = ["x86_64"]
  memory_size                    = 256
  timeout                        = 15
  reserved_concurrent_executions = -1
  filename                       = "${path.module}/../../services/reservation/dist/publisher/function.zip"
  source_code_hash               = filebase64sha256("${path.module}/../../services/reservation/dist/publisher/function.zip")
  environment { variables = merge({ DEPLOYMENT_ENV = "aws", DEPLOYMENT_REGION = local.issuance_region, DEPLOYMENT_PREFIX = local.issuance_prefix, DEPLOYMENT_ACCOUNT_ID = local.issuance_account, RESERVATION_CAPACITY_TABLE = aws_dynamodb_table.reservation_capacity.name, RESERVATION_TABLE_NAME = aws_dynamodb_table.reservations.name, RESERVATION_QUEUE_ARN = aws_sqs_queue.confirmed.arn, RESERVATION_QUEUE_URL = local.issuance_queue_url }, {}) }
  depends_on = [aws_iam_role_policy.publisher_logs, aws_iam_role_policy.publisher_access]
}
resource "aws_scheduler_schedule_group" "issuance" {
  name = "${local.issuance_prefix}-issuance"
}
resource "aws_iam_role" "scheduler" {
  name               = "${local.issuance_prefix}-scheduler"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "scheduler.amazonaws.com" }, Condition = { StringEquals = { "aws:SourceAccount" = local.issuance_account, "aws:SourceArn" = aws_scheduler_schedule_group.issuance.arn } } }] })
}
resource "aws_iam_role_policy" "scheduler_invoke" {
  name   = "publisher-invoke"
  role   = aws_iam_role.scheduler.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["lambda:InvokeFunction"], Resource = aws_lambda_function.publisher.arn }] })
}
resource "aws_scheduler_schedule" "publisher" {
  name                = "${local.issuance_prefix}-publish"
  group_name          = aws_scheduler_schedule_group.issuance.name
  schedule_expression = "rate(1 minute)"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = aws_lambda_function.publisher.arn
    role_arn = aws_iam_role.scheduler.arn
    input    = "{}"
    retry_policy {
      maximum_event_age_in_seconds = 60
      maximum_retry_attempts       = 1
    }
  }
  depends_on = [aws_iam_role_policy.scheduler_invoke]
}

resource "aws_dynamodb_table" "ticket_entries" {
  name         = "${local.issuance_prefix}-ticket-entries"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "ticketId"
  attribute {
    name = "ticketId"
    type = "S"
  }
}

resource "aws_api_gateway_method" "ticketing_entry" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.ticketing_proxy.id
  http_method        = "POST"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "ticketing_entry" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.ticketing_proxy.id
  http_method             = aws_api_gateway_method.ticketing_entry.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.ticketing.invoke_arn
}
resource "aws_lambda_permission" "ticketing_entry" {
  statement_id  = "ticketing_entry_proxy_v1"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.ticketing.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/POST/api/v1/ticketing/*"
  lifecycle { create_before_destroy = true }
}

resource "aws_api_gateway_method" "catalogue_create" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.proxy.id
  http_method        = "POST"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "catalogue_create" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.proxy.id
  http_method             = aws_api_gateway_method.catalogue_create.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.catalogue.invoke_arn
}
# Match the API resource /catalogue/{proxy+}; Fastify enforces exact paths/roles.
resource "aws_lambda_permission" "catalogue_create" {
  statement_id  = "catalogue_create_proxy_v1"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.catalogue.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/POST/api/v1/catalogue/*"
  lifecycle { create_before_destroy = true }
}

resource "aws_api_gateway_method" "catalogue_edit" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.proxy.id
  http_method        = "PUT"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "catalogue_edit" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.proxy.id
  http_method             = aws_api_gateway_method.catalogue_edit.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.catalogue.invoke_arn
}
resource "aws_lambda_permission" "catalogue_edit" {
  statement_id  = "catalogue_edit_proxy_v1"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.catalogue.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/PUT/api/v1/catalogue/*"
  lifecycle { create_before_destroy = true }
}

resource "aws_api_gateway_method" "reservation_confirm" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.reservation_proxy.id
  http_method        = "POST"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "reservation_confirm" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.reservation_proxy.id
  http_method             = aws_api_gateway_method.reservation_confirm.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.reservation.invoke_arn
}
resource "aws_lambda_permission" "reservation_confirm" {
  statement_id  = "reservation_confirm_proxy_v1"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.reservation.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/POST/api/v1/reservation/*"
  lifecycle { create_before_destroy = true }
}

resource "aws_api_gateway_method" "capacity_edit" {
  rest_api_id        = aws_api_gateway_rest_api.catalogue.id
  resource_id        = aws_api_gateway_resource.reservation_proxy.id
  http_method        = "PUT"
  authorization      = "NONE"
  request_parameters = { "method.request.path.proxy" = true }
}
resource "aws_api_gateway_integration" "capacity_edit" {
  rest_api_id             = aws_api_gateway_rest_api.catalogue.id
  resource_id             = aws_api_gateway_resource.reservation_proxy.id
  http_method             = aws_api_gateway_method.capacity_edit.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.reservation.invoke_arn
}
resource "aws_lambda_permission" "capacity_edit" {
  statement_id  = "capacity_edit_proxy_v1"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.reservation.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.catalogue.execution_arn}/pilot/PUT/api/v1/reservation/*"
  lifecycle { create_before_destroy = true }
}

# The function depends only on its role/log policy, never the pool or its policy.
# Pool-scoped permissions are separate resources to keep the trigger graph acyclic.
resource "aws_cloudwatch_log_group" "registration" {
  name              = "/aws/lambda/${var.prefix}-attendee-registration"
  retention_in_days = 3
}
resource "aws_iam_role" "registration" {
  name               = "${var.prefix}-attendee-registration"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_iam_role_policy" "registration_logs" {
  name   = "registration-logs"
  role   = aws_iam_role.registration.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.registration.arn}:*" }] })
}
resource "aws_iam_role_policy" "registration_attendee" {
  name   = "registration-attendee"
  role   = aws_iam_role.registration.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["cognito-idp:AdminAddUserToGroup"], Resource = aws_cognito_user_pool.pilot.arn }] })
}
resource "aws_lambda_function" "registration" {
  function_name                  = "${var.prefix}-attendee-registration"
  role                           = aws_iam_role.registration.arn
  handler                        = "handler.handler"
  runtime                        = "nodejs24.x"
  architectures                  = ["x86_64"]
  reserved_concurrent_executions = -1
  memory_size                    = 128
  timeout                        = 4
  filename                       = "${path.module}/../../support/attendee-registration/dist/lambda/function.zip"
  source_code_hash               = filebase64sha256("${path.module}/../../support/attendee-registration/dist/lambda/function.zip")
  environment { variables = { DEPLOYMENT_ENV = "aws", DEPLOYMENT_REGION = var.region, DEPLOYMENT_PREFIX = var.prefix } }
  depends_on = [aws_iam_role_policy.registration_logs]
}
resource "aws_lambda_permission" "registration" {
  statement_id   = "CognitoPostConfirmation"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.registration.function_name
  principal      = "cognito-idp.amazonaws.com"
  source_arn     = aws_cognito_user_pool.pilot.arn
  source_account = var.account_id
}
