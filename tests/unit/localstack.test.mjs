import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { checkLocalServices } from '../../scripts/check-localstack.mjs';
import { verifyDestroyed } from '../../scripts/smoke-deployed.mjs';
import {
  localEndpoint,
  localRequest,
} from '../../scripts/localstack-client.mjs';

test('LocalStack scope accepts only explicit loopback gateway endpoints', () => {
  for (const host of [
    'localhost',
    '127.0.0.1',
    '[::1]',
    'localhost.localstack.cloud',
  ])
    assert.equal(localEndpoint(`http://${host}:4566`).port, '4566');
  for (const value of [
    'https://sts.amazonaws.com',
    'http://example.com:4566',
    'http://127.0.0.1:80',
    'http://localhost:4566/path',
    'http://test:secret@localhost:4566',
    'http://localhost:4566?next=aws',
    'http://localhost:4566#fragment',
    'http://localhost.localstack.cloud.evil:4566',
  ])
    assert.throws(() => localEndpoint(value), /Endpoint must/);
});

test('local requests revalidate endpoint before opening any socket', () => {
  assert.throws(
    () => localRequest(new URL('https://sts.amazonaws.com')),
    /Endpoint must/,
  );
  assert.throws(
    () => localRequest(localEndpoint(), { path: 'https://aws.amazon.com' }),
    /Invalid local request path/,
  );
});

function mockTransport(t, statusCode = 200, body = '{}') {
  const calls = [];
  t.mock.method(http, 'request', (options, onResponse) => {
    calls.push(options);
    const req = new EventEmitter();
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = statusCode;
      res.headers = { location: 'https://sts.amazonaws.com' };
      onResponse(res);
      queueMicrotask(() => {
        res.emit('data', Buffer.from(body));
        res.emit('end');
        req.emit('close');
      });
    };
    req.destroy = (error) => {
      req.emit('error', error);
      req.emit('close');
    };
    return req;
  });
  return calls;
}

test('local probes pin the socket, bypass global proxy agents and sign only dummy credentials', async (t) => {
  const calls = mockTransport(t);
  await localRequest(localEndpoint(), { service: 'sts' });
  assert.equal(calls[0].hostname, '127.0.0.1');
  assert.equal(calls[0].port, 4566);
  assert.equal(calls[0].agent, false);
  assert.match(
    calls[0].headers.authorization,
    /Credential=test\/\d{8}\/us-east-1\/sts\/aws4_request/,
  );
  assert.equal(calls[0].headers['x-amz-security-token'], undefined);
});

test('redirect responses fail without issuing a follow-up request', async (t) => {
  const calls = mockTransport(t, 302);
  await assert.rejects(
    localRequest(localEndpoint()),
    /HTTP 302; redirect refused/,
  );
  assert.equal(calls.length, 1);
});

test('explicit LocalStack licence exclusions explain the failing API without exposing raw messages', async (t) => {
  mockTransport(
    t,
    501,
    JSON.stringify({
      __type: 'InternalFailure',
      message:
        'Sorry, the cognito-idp service is not included within your LocalStack license, private trailing detail',
    }),
  );
  await assert.rejects(localRequest(localEndpoint()), {
    message:
      'HTTP 501 (InternalFailure): LocalStack reports cognito-idp is not included in the active licence',
  });
});

test('unrecognised server error bodies remain hidden', async (t) => {
  mockTransport(
    t,
    501,
    JSON.stringify({
      __type: 'InternalFailure',
      message: 'private credential details',
    }),
  );
  await assert.rejects(localRequest(localEndpoint()), { message: 'HTTP 501' });
});

test('deployed response inspection supports application 404 without allowing redirects', async (t) => {
  const mocked = mockTransport(t, 404, '{"error":"missing"}');
  const response = await localRequest(localEndpoint(), {
    rawResponse: true,
    allowNotFound: true,
  });
  assert.equal(response.status, 404);
  assert.equal(response.body, '{"error":"missing"}');
  assert.equal(mocked.length, 1);
});

test('readiness checks the selected REST scope and reports excluded services as skipped', async () => {
  const calls = [];
  const messages = [];
  const fake = async (_endpoint, options) => {
    calls.push(options);
    if (options.path === '/_localstack/health')
      return JSON.stringify({
        services: {},
        version: 'local',
        edition: 'pro',
        features: { persistence: 'disabled' },
      });
    if (options.path === '/_aws/lambda/runtimes')
      return '{"Runtimes":["nodejs24.x"]}';
    if (options.service === 'sts')
      return '<GetCallerIdentityResult></GetCallerIdentityResult>';
    if (options.service === 'iam') return '<ListRolesResult></ListRolesResult>';
    if (options.service === 'apigateway') return '{"item":[]}';
    if (options.service === 'lambda') return '{"Functions":[]}';
    if (options.service === 'dynamodb') return '{"TableNames":[]}';
    if (options.service === 'sqs') return '{"QueueUrls":[]}';
    if (options.service === 'scheduler') return '{"ScheduleGroups":[]}';
    if (options.service === 'logs') return '{"logGroups":[]}';
    throw new Error('Unexpected probe');
  };
  assert.equal(
    await checkLocalServices(localEndpoint(), fake, (message) =>
      messages.push(message),
    ),
    true,
  );
  assert(calls.some((options) => options.path === '/restapis?limit=10'));
  assert(calls.some((options) => options.target === 'AmazonSQS.ListQueues'));
  assert(calls.some((options) => options.service === 'scheduler'));
  assert(
    !calls.some(
      (options) =>
        options.service === 'cognito-idp' || options.path?.startsWith('/v2/'),
    ),
  );
  assert(messages.some((message) => message.startsWith('SKIP Cognito')));
  assert.equal(
    await checkLocalServices(
      localEndpoint(),
      async (endpoint, options) => {
        if (options.service === 'apigateway')
          throw new Error('Local REST unavailable');
        return fake(endpoint, options);
      },
      () => {},
    ),
    false,
  );
});

test('DynamoDB absence requires structured ResourceNotFoundException, not just HTTP 400', async (t) => {
  const mock = mockTransport(
    t,
    400,
    '{"__type":"ResourceNotFoundException","message":"private details"}',
  );
  const missing = await localRequest(localEndpoint(), {
    service: 'dynamodb',
    allowResourceNotFound: true,
    rawResponse: true,
  });
  assert.equal(missing.status, 400);
  mock.length = 0;
  t.mock.restoreAll();
  mockTransport(
    t,
    400,
    '{"__type":"ValidationException","message":"private details"}',
  );
  await assert.rejects(
    localRequest(localEndpoint(), {
      service: 'dynamodb',
      allowResourceNotFound: true,
    }),
    { message: 'HTTP 400' },
  );
});

test('expanded teardown verifies both services, all policies and all three tables without broad deletion', async (t) => {
  const bodies = [],
    paths = [];
  t.mock.method(http, 'request', (options, callback) => {
    paths.push(options.path);
    const request = new EventEmitter();
    request.end = (body) => {
      bodies.push(body ?? '');
      const response = new EventEmitter();
      response.headers = {};
      const target = options.headers['x-amz-target'];
      response.statusCode = target?.endsWith('DescribeLogGroups')
        ? 200
        : target?.endsWith('DescribeTable')
          ? 400
          : 404;
      const result =
        response.statusCode === 200
          ? { logGroups: [] }
          : response.statusCode === 400
            ? { __type: 'ResourceNotFoundException' }
            : {};
      callback(response);
      queueMicrotask(() => {
        response.emit('data', Buffer.from(JSON.stringify(result)));
        response.emit('end');
        request.emit('close');
      });
    };
    request.destroy = (error) => {
      request.emit('error', error);
      request.emit('close');
    };
    return request;
  });
  await verifyDestroyed({
    ticketing_lambda_name: 'eventsphere-local-ticketing',
    ticketing_role_name: 'eventsphere-local-ticketing',
    ticketing_log_group_name: '/aws/lambda/eventsphere-local-ticketing',
    publisher_lambda_name: 'eventsphere-local-reservation-publisher',
    publisher_role_name: 'eventsphere-local-reservation-publisher',
    publisher_log_group_name:
      '/aws/lambda/eventsphere-local-reservation-publisher',
    ticket_table_name: 'eventsphere-local-ticket-sets',
    entry_table_name: 'eventsphere-local-ticket-entries',
    scheduler_role_name: 'eventsphere-local-scheduler',
    schedule_name: 'eventsphere-local-publish',
    schedule_group_name: 'eventsphere-local-issuance',
    source_queue_arn:
      'arn:aws:sqs:us-east-1:000000000000:eventsphere-local-reservation-confirmed',
    dlq_arn:
      'arn:aws:sqs:us-east-1:000000000000:eventsphere-local-reservation-confirmed-dlq',
    source_queue_url:
      'http://127.0.0.1:4566/000000000000/eventsphere-local-reservation-confirmed',
    dlq_url:
      'http://127.0.0.1:4566/000000000000/eventsphere-local-reservation-confirmed-dlq',
    ticket_mapping_id: '00000000-0000-4000-8000-000000000001',

    api_id: 'owned123',
    lambda_name: 'eventsphere-local-catalogue',
    lambda_runtime: 'nodejs24.x',
    role_name: 'eventsphere-local-catalogue',
    log_group_name: '/aws/lambda/eventsphere-local-catalogue',
    table_name: 'eventsphere-local-catalogue-events',
    index_name: 'published-by-start',
    owner_index_name: 'organiser-by-start',
    gateway_base_url: 'http://127.0.0.1:4566/_aws/execute-api/owned123/local',
    health_url:
      'http://127.0.0.1:4566/_aws/execute-api/owned123/local/api/v1/catalogue/health',
    reservation_lambda_name: 'eventsphere-local-reservation',
    reservation_role_name: 'eventsphere-local-reservation',
    reservation_log_group_name: '/aws/lambda/eventsphere-local-reservation',
    capacity_table_name: 'eventsphere-local-reservation-capacity',
    reservation_table_name: 'eventsphere-local-reservations',
    reservation_health_url:
      'http://127.0.0.1:4566/_aws/execute-api/owned123/local/api/v1/reservation/health',
  });
  for (const name of [
    'catalogue-logs',
    'catalogue-event-reads',
    'reservation-logs',
    'reservation-capacity-reads',
  ])
    assert(
      bodies.some((body) => body.includes('PolicyName=' + name)),
      name,
    );
  for (const name of [
    'eventsphere-local-catalogue-events',
    'eventsphere-local-reservation-capacity',
    'eventsphere-local-reservations',
  ])
    assert(
      bodies.some((body) => body.includes('"TableName":"' + name + '"')),
      name,
    );
  assert(paths.some((path) => path.endsWith('/eventsphere-local-reservation')));
});
