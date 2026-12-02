import assert from 'node:assert/strict';
export const issuanceAddresses = [
  'aws_dynamodb_table.ticket_sets',
  'aws_dynamodb_table.ticket_entries',
  'aws_sqs_queue.dead_letters',
  'aws_sqs_queue.confirmed',
  'aws_sqs_queue_redrive_allow_policy.owned',
  'aws_cloudwatch_log_group.ticketing',
  'aws_iam_role.ticketing',
  'aws_iam_role_policy.ticketing_logs',
  'aws_iam_role_policy.ticketing_access',
  'aws_lambda_function.ticketing',
  'aws_lambda_event_source_mapping.tickets',
  'aws_api_gateway_resource.ticketing',
  'aws_api_gateway_resource.ticketing_proxy',
  'aws_api_gateway_method.ticketing',
  'aws_api_gateway_integration.ticketing',
  'aws_lambda_permission.ticketing',
  'aws_cloudwatch_log_group.publisher',
  'aws_iam_role.publisher',
  'aws_iam_role_policy.publisher_logs',
  'aws_iam_role_policy.publisher_access',
  'aws_lambda_function.publisher',
  'aws_scheduler_schedule_group.issuance',
  'aws_iam_role.scheduler',
  'aws_iam_role_policy.scheduler_invoke',
  'aws_scheduler_schedule.publisher',
];
export function issuanceName(type, name, prefix) {
  const service = {
    ticketing: 'ticketing',
    publisher: 'reservation-publisher',
    scheduler: 'scheduler',
  }[name];
  if (['aws_lambda_function', 'aws_iam_role'].includes(type) && service)
    return [
      type === 'aws_lambda_function' ? 'function_name' : 'name',
      prefix + '-' + service,
    ];
  if (type === 'aws_cloudwatch_log_group' && service)
    return ['name', '/aws/lambda/' + prefix + '-' + service];
  if (type === 'aws_dynamodb_table' && name === 'ticket_entries')
    return ['name', prefix + '-ticket-entries'];
  if (type === 'aws_dynamodb_table' && name === 'ticket_sets')
    return ['name', prefix + '-ticket-sets'];
  if (type === 'aws_sqs_queue')
    return [
      'name',
      prefix +
        '-reservation-confirmed' +
        (name === 'dead_letters' ? '-dlq' : ''),
    ];
  if (type === 'aws_scheduler_schedule_group')
    return ['name', prefix + '-issuance'];
  if (type === 'aws_scheduler_schedule') return ['name', prefix + '-publish'];
  const policy = {
    ticketing_logs: 'ticketing-logs',
    ticketing_access: 'ticketing-store-queue',
    publisher_logs: 'publisher-logs',
    publisher_access: 'reservation-publication',
    scheduler_invoke: 'publisher-invoke',
  }[name];
  if (type === 'aws_iam_role_policy' && policy) return ['name', policy];
}
export function queueUrl(value, prefix, region, account, local, dlq = false) {
  const u = new URL(value),
    name = prefix + '-reservation-confirmed' + (dlq ? '-dlq' : '');
  assert(
    !u.username && !u.password && !u.hash && !u.search,
    'Unsafe queue URL',
  );
  assert.equal(u.pathname, `/${account}/${name}`, 'Unexpected queue path');
  if (local) {
    assert.equal(u.protocol, 'http:');
    assert.equal(u.port, '4566');
    assert(
      [
        '127.0.0.1',
        'localhost.localstack.cloud',
        `sqs.${region}.localhost.localstack.cloud`,
      ].includes(u.hostname),
      'Queue leaves local emulator',
    );
    return `http://127.0.0.1:4566/${account}/${name}`;
  }
  assert.equal(u.origin, `https://sqs.${region}.amazonaws.com`);
  return u.href;
}
export function assertIssuanceOutputs(
  out,
  { prefix, region, account, local = false },
) {
  for (const [key, suffix] of Object.entries({
    ticketing_lambda_name: 'ticketing',
    ticketing_role_name: 'ticketing',
    publisher_lambda_name: 'reservation-publisher',
    publisher_role_name: 'reservation-publisher',
    ticket_table_name: 'ticket-sets',
    entry_table_name: 'ticket-entries',
    scheduler_role_name: 'scheduler',
    schedule_name: 'publish',
    schedule_group_name: 'issuance',
  }))
    assert.equal(out[key], prefix + '-' + suffix, 'Unexpected issuance output');
  for (const service of ['ticketing', 'publisher'])
    assert.equal(
      out[service + '_log_group_name'],
      '/aws/lambda/' + out[service + '_lambda_name'],
    );
  assert.equal(
    out.source_queue_arn,
    `arn:aws:sqs:${region}:${account}:${prefix}-reservation-confirmed`,
  );
  assert.equal(out.dlq_arn, out.source_queue_arn + '-dlq');
  queueUrl(out.source_queue_url, prefix, region, account, local);
  queueUrl(out.dlq_url, prefix, region, account, local, true);
  assert(
    /^[a-f0-9-]{36}$/.test(out.ticket_mapping_id),
    'Unexpected event mapping ID',
  );
  return out;
}
