import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  localEndpoint,
  localRequest,
  serviceErrorCode,
} from './localstack-client.mjs';
import { endpoint, assertLocalOutputs } from './local-deploy-safety.mjs';

const gateway = localEndpoint(endpoint);
const request = (options) => localRequest(gateway, options);
const json = async (options) => JSON.parse(await request(options));
const headersLower = (headers) =>
  Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function smokeDeployed(output) {
  const outputs = assertLocalOutputs(output);
  const deadline = Date.now() + 120000;
  let config;
  do {
    config = await json({
      service: 'lambda',
      path: `/2015-03-31/functions/${outputs.lambda_name}/configuration`,
    });
    if (config.State === 'Active') break;
    assert.equal(
      config.State,
      'Pending',
      'Lambda is not pending/active; inspect its configuration',
    );
    assert(Date.now() < deadline, 'Lambda readiness exceeded 120 seconds');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } while (config.State !== 'Active');
  assert.equal(config.Runtime, 'nodejs24.x');
  assert.deepEqual(config.Architectures, ['x86_64']);
  const { version } = JSON.parse(
    await readFile(
      new URL('../services/catalogue/package.json', import.meta.url),
      'utf8',
    ),
  );
  const expected = { service: 'catalogue', status: 'ok', version };
  const event = {
    httpMethod: 'GET',
    path: '/api/v1/catalogue/health',
    resource: '/api/v1/catalogue/{proxy+}',
    pathParameters: { proxy: 'health' },
    headers: { host: 'localhost' },
    requestContext: {
      stage: 'local',
      requestId: 'local-deployed-smoke',
      identity: { sourceIp: '127.0.0.1' },
    },
    body: null,
    isBase64Encoded: false,
  };
  const invocation = await request({
    service: 'lambda',
    method: 'POST',
    path: `/2015-03-31/functions/${outputs.lambda_name}/invocations`,
    body: JSON.stringify(event),
    contentType: 'application/json',
    rawResponse: true,
    timeoutMs: 30000,
  });
  assert.equal(
    invocation.headers['x-amz-function-error'],
    undefined,
    'Lambda invocation returned FunctionError',
  );
  const application = JSON.parse(invocation.body);
  assert.equal(application.statusCode, 200);
  assert.deepEqual(JSON.parse(application.body), expected);
  const directHeaders = headersLower(application.headers);
  assert(uuid.test(directHeaders['x-request-id']));
  assert.equal(directHeaders['cache-control'], 'no-store');
  const health = await request({
    path: new URL(outputs.health_url).pathname,
    rawResponse: true,
    timeoutMs: 30000,
  });
  assert.equal(health.status, 200);
  assert.deepEqual(JSON.parse(health.body), expected);
  assert(uuid.test(health.headers['x-request-id']));
  assert.equal(health.headers['cache-control'], 'no-store');
  const missing = await request({
    path: new URL(outputs.health_url).pathname.replace(/health$/, 'missing'),
    rawResponse: true,
    allowNotFound: true,
    timeoutMs: 30000,
  });
  assert.equal(missing.status, 404);
  const error = JSON.parse(missing.body).error;
  assert.equal(error.code, 'NOT_FOUND');
  assert.equal(error.message, 'Route not found');
  assert(uuid.test(error.requestId));
  assert.equal(error.requestId, missing.headers['x-request-id']);
  const result = {
    runtime: config.Runtime,
    architecture: config.Architectures[0],
    codeSha256: config.CodeSha256,
    directLambda: 'PASS',
    gatewayHealth: {
      status: health.status,
      body: expected,
      requestId: health.headers['x-request-id'],
      cacheControl: health.headers['cache-control'],
    },
    gatewayMissing: {
      status: missing.status,
      code: error.code,
      requestId: error.requestId,
    },
  };
  console.log(JSON.stringify(result, null, 2));
  return result;
}

export async function verifyDestroyed(output) {
  const outputs = assertLocalOutputs(output);
  // The read surface has its own role/policies and independently owned tables.
  for (const [label, options] of [
    [
      'Reservation Lambda',
      {
        service: 'lambda',
        path: `/2015-03-31/functions/${outputs.reservation_lambda_name}`,
      },
    ],
    [
      'Reservation role',
      {
        service: 'iam',
        method: 'POST',
        body: `Action=GetRole&Version=2010-05-08&RoleName=${outputs.reservation_role_name}`,
        contentType: 'application/x-www-form-urlencoded',
      },
    ],
    ...['reservation-logs', 'reservation-capacity-reads'].map((name) => [
      name,
      {
        service: 'iam',
        method: 'POST',
        body: `Action=GetRolePolicy&Version=2010-05-08&RoleName=${outputs.reservation_role_name}&PolicyName=${name}`,
        contentType: 'application/x-www-form-urlencoded',
      },
    ]),
  ]) {
    const result = await request({
      ...options,
      rawResponse: true,
      allowNotFound: true,
    });
    assert.equal(result.status, 404, `${label} remains`);
  }
  const reservationLogs = await json({
    service: 'logs',
    method: 'POST',
    target: 'Logs_20140328.DescribeLogGroups',
    body: JSON.stringify({
      logGroupNamePrefix: outputs.reservation_log_group_name,
      limit: 5,
    }),
  });
  assert(
    Array.isArray(reservationLogs.logGroups) &&
      !reservationLogs.logGroups.some(
        (g) => g.logGroupName === outputs.reservation_log_group_name,
      ),
  );
  for (const name of [
    outputs.capacity_table_name,
    outputs.reservation_table_name,
  ]) {
    const result = await request({
      service: 'dynamodb',
      method: 'POST',
      target: 'DynamoDB_20120810.DescribeTable',
      body: JSON.stringify({ TableName: name }),
      rawResponse: true,
      allowResourceNotFound: true,
    });
    assert.equal(serviceErrorCode(result.body), 'ResourceNotFoundException');
  }

  for (const [name, options] of [
    [
      'REST API',
      { service: 'apigateway', path: `/restapis/${outputs.api_id}` },
    ],
    [
      'Lambda',
      {
        service: 'lambda',
        path: `/2015-03-31/functions/${outputs.lambda_name}`,
      },
    ],
    [
      'IAM role',
      {
        service: 'iam',
        method: 'POST',
        body: `Action=GetRole&Version=2010-05-08&RoleName=${outputs.role_name}`,
        contentType: 'application/x-www-form-urlencoded',
      },
    ],
    [
      'IAM inline policy',
      {
        service: 'iam',
        method: 'POST',
        body: `Action=GetRolePolicy&Version=2010-05-08&RoleName=${outputs.role_name}&PolicyName=catalogue-logs`,
        contentType: 'application/x-www-form-urlencoded',
      },
    ],
    [
      'IAM event-read policy',
      {
        service: 'iam',
        method: 'POST',
        body: `Action=GetRolePolicy&Version=2010-05-08&RoleName=${outputs.role_name}&PolicyName=catalogue-event-reads`,
        contentType: 'application/x-www-form-urlencoded',
      },
    ],
  ]) {
    const response = await request({
      ...options,
      rawResponse: true,
      allowNotFound: true,
    });
    assert.equal(response.status, 404, `${name} still exists`);
    console.log(`PASS absent: ${name}`);
  }
  const logs = await json({
    service: 'logs',
    method: 'POST',
    target: 'Logs_20140328.DescribeLogGroups',
    body: JSON.stringify({
      logGroupNamePrefix: outputs.log_group_name,
      limit: 5,
    }),
  });
  assert(Array.isArray(logs.logGroups));
  assert(
    !logs.logGroups.some(
      (group) => group.logGroupName === outputs.log_group_name,
    ),
    'Log group still exists',
  );
  console.log('PASS absent: managed log group');
  const table = await request({
    service: 'dynamodb',
    method: 'POST',
    target: 'DynamoDB_20120810.DescribeTable',
    body: JSON.stringify({ TableName: outputs.table_name }),
    rawResponse: true,
    allowResourceNotFound: true,
  });
  assert.equal(
    serviceErrorCode(table.body),
    'ResourceNotFoundException',
    'Owned table still exists or absence was not established',
  );
  console.log(
    'PASS absent: Catalogue DynamoDB table (structured ResourceNotFoundException)',
  );
}
