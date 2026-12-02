import assert from 'node:assert/strict';
import {
  localEndpoint,
  localRequest,
  serviceErrorCode,
} from './localstack-client.mjs';
const endpoint = localEndpoint('http://127.0.0.1:4566');
const prefix = 'eventsphere-local';
async function missing(options) {
  const r = await localRequest(endpoint, {
    ...options,
    rawResponse: true,
    allowNotFound: true,
    allowBadRequest: true,
  });
  assert(
    r.status === 404 ||
      (r.status === 400 &&
        [
          'QueueDoesNotExist',
          'NonExistentQueue',
          'ResourceNotFoundException',
        ].includes(serviceErrorCode(r.body))),
    'Owned name exists or absence could not be established',
  );
}
const queueOptions = (name) => ({
  service: 'sqs',
  method: 'POST',
  target: 'AmazonSQS.GetQueueUrl',
  contentType: 'application/x-amz-json-1.0',
  body: JSON.stringify({ QueueName: name }),
});
export async function rejectLocalIssuanceConflicts(plan) {
  const owned = new Set(
    (plan.prior_state?.values?.root_module?.resources ?? []).map(
      (r) => r.address,
    ),
  );
  for (const service of ['ticketing', 'publisher', 'scheduler']) {
    const name =
      prefix +
      '-' +
      (service === 'publisher' ? 'reservation-publisher' : service);
    if (service !== 'scheduler' && !owned.has('aws_lambda_function.' + service))
      await missing({
        service: 'lambda',
        path: '/2015-03-31/functions/' + name,
      });
    if (!owned.has('aws_iam_role.' + service))
      await missing({
        service: 'iam',
        method: 'POST',
        contentType: 'application/x-www-form-urlencoded',
        body: 'Action=GetRole&Version=2010-05-08&RoleName=' + name,
      });
    if (
      service !== 'scheduler' &&
      !owned.has('aws_cloudwatch_log_group.' + service)
    ) {
      const r = JSON.parse(
        await localRequest(endpoint, {
          service: 'logs',
          method: 'POST',
          target: 'Logs_20140328.DescribeLogGroups',
          body: JSON.stringify({
            logGroupNamePrefix: '/aws/lambda/' + name,
            limit: 5,
          }),
        }),
      );
      assert(
        !r.nextToken &&
          !r.logGroups.some((g) => g.logGroupName === '/aws/lambda/' + name),
        'Unowned issuance log group',
      );
    }
  }
  if (!owned.has('aws_dynamodb_table.ticket_entries'))
    await missing({
      service: 'dynamodb',
      method: 'POST',
      target: 'DynamoDB_20120810.DescribeTable',
      body: JSON.stringify({ TableName: prefix + '-ticket-entries' }),
    });
  if (!owned.has('aws_dynamodb_table.ticket_sets'))
    await missing({
      service: 'dynamodb',
      method: 'POST',
      target: 'DynamoDB_20120810.DescribeTable',
      body: JSON.stringify({ TableName: prefix + '-ticket-sets' }),
    });
  for (const [resource, suffix] of [
    ['confirmed', ''],
    ['dead_letters', '-dlq'],
  ])
    if (!owned.has('aws_sqs_queue.' + resource))
      await missing(queueOptions(prefix + '-reservation-confirmed' + suffix));
  if (!owned.has('aws_scheduler_schedule_group.issuance'))
    await missing({
      service: 'scheduler',
      path: '/schedule-groups/' + prefix + '-issuance',
    });
  if (!owned.has('aws_scheduler_schedule.publisher'))
    await missing({
      service: 'scheduler',
      path:
        '/schedules/' + prefix + '-publish?groupName=' + prefix + '-issuance',
    });
  const arn =
    'arn:aws:sqs:us-east-1:000000000000:' + prefix + '-reservation-confirmed';
  const mappings = JSON.parse(
    await localRequest(endpoint, {
      service: 'lambda',
      path:
        '/2015-03-31/event-source-mappings/?EventSourceArn=' +
        encodeURIComponent(arn) +
        '&MaxItems=10',
    }),
  );
  const prior = (plan.prior_state?.values?.root_module?.resources ?? []).find(
    (r) => r.address === 'aws_lambda_event_source_mapping.tickets',
  )?.values?.uuid;
  assert(
    !mappings.NextMarker &&
      mappings.EventSourceMappings.every((m) => m.UUID === prior),
    'Foreign mapping consumes owned queue ARN',
  );
}
export async function runLocalPublisher(out) {
  const r = await localRequest(endpoint, {
    service: 'lambda',
    method: 'POST',
    path: '/2015-03-31/functions/' + out.publisher_lambda_name + '/invocations',
    body: '{}',
    rawResponse: true,
  });
  assert(
    !r.headers['x-amz-function-error'],
    'Publisher failed; inspect owned safe logs',
  );
  const result = JSON.parse(r.body);
  assert(
    ['sent', 'retry', 'blocked', 'skipped'].every(
      (k) => Number.isInteger(result[k]) && result[k] >= 0 && result[k] <= 5,
    ),
    'Unexpected publisher response',
  );
  return result;
}
export async function verifyLocalIssuanceGone(out) {
  for (const name of [out.ticketing_lambda_name, out.publisher_lambda_name])
    await missing({ service: 'lambda', path: '/2015-03-31/functions/' + name });
  for (const name of [
    out.ticketing_role_name,
    out.publisher_role_name,
    out.scheduler_role_name,
  ])
    await missing({
      service: 'iam',
      method: 'POST',
      contentType: 'application/x-www-form-urlencoded',
      body: 'Action=GetRole&Version=2010-05-08&RoleName=' + name,
    });
  await missing({
    service: 'dynamodb',
    method: 'POST',
    target: 'DynamoDB_20120810.DescribeTable',
    body: JSON.stringify({ TableName: out.ticket_table_name }),
  });
  await missing({
    service: 'dynamodb',
    method: 'POST',
    target: 'DynamoDB_20120810.DescribeTable',
    body: JSON.stringify({ TableName: out.entry_table_name }),
  });
  for (const suffix of ['', '-dlq'])
    await missing(queueOptions(prefix + '-reservation-confirmed' + suffix));
  await missing({
    service: 'lambda',
    path: '/2015-03-31/event-source-mappings/' + out.ticket_mapping_id,
  });
  await missing({
    service: 'scheduler',
    path:
      '/schedules/' +
      out.schedule_name +
      '?groupName=' +
      out.schedule_group_name,
  });
  await missing({
    service: 'scheduler',
    path: '/schedule-groups/' + out.schedule_group_name,
  });
  for (const name of [
    out.ticketing_log_group_name,
    out.publisher_log_group_name,
  ]) {
    const r = JSON.parse(
      await localRequest(endpoint, {
        service: 'logs',
        method: 'POST',
        target: 'Logs_20140328.DescribeLogGroups',
        body: JSON.stringify({ logGroupNamePrefix: name, limit: 5 }),
      }),
    );
    assert(
      !r.nextToken && !r.logGroups.some((g) => g.logGroupName === name),
      'Issuance log group remains',
    );
  }
}
