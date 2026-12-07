import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const scratch = path.resolve(root, '.local', 'verification');
await mkdir(scratch, { recursive: true });
const temporary = await mkdtemp(path.join(scratch, 'lambda-'));
try {
  for (const service of [
    'catalogue',
    'reservation',
    'ticketing',
    'publisher',
    'attendee-registration',
  ]) {
    const owner = service === 'publisher' ? 'reservation' : service;
    const { version } = JSON.parse(
      await readFile(
        path.join(
          root,
          service === 'attendee-registration' ? 'support' : 'services',
          owner,
          'package.json',
        ),
        'utf8',
      ),
    );
    const directory = path.join(
      root,
      service === 'attendee-registration' ? 'support' : 'services',
      owner,
      service === 'publisher' ? 'dist/publisher' : 'dist/lambda',
    );
    const meta = JSON.parse(
      await readFile(path.join(directory, 'meta.json'), 'utf8'),
    );
    for (const input of Object.keys(meta.inputs)) {
      if (service === 'reservation')
        assert(
          !input.includes('client-sqs') && !input.includes('publisher'),
          'HTTP artifact includes publisher',
        );
      assert(
        !input.includes('apps/') &&
          !input.includes('services/') &&
          !input.includes('support/'),
        `Unexpected bundle input: ${input}`,
      );
      assert(
        input.startsWith('src/') || input.includes('node_modules/'),
        `Unexpected bundle input: ${input}`,
      );
    }
    for (const output of Object.values(meta.outputs)) {
      assert(
        output.imports.every(
          (entry) => entry.external && isBuiltin(entry.path),
        ),
        'Bundle needs an external package',
      );
    }
    const isolated = path.join(temporary, `${service}.cjs`);
    await copyFile(path.join(directory, 'handler.cjs'), isolated);
    assert(
      !/(?:localhost\.localstack\.cloud|eventsphere-local-|\/_aws\/execute-api)/.test(
        await readFile(isolated, 'utf8'),
      ),
      'Bundle retains a retired emulator fallback',
    );
    const { handler, createHandler } = require(isolated);
    if (service === 'attendee-registration') {
      const calls = [];
      const region = 'eu-west-1';
      const e = {
        version: '1',
        region,
        userPoolId: region + '_UnitPool',
        userName: 'synthetic-registration',
        triggerSource: 'PostConfirmation_ConfirmSignUp',
        callerContext: { clientId: 'unitpublicclient123' },
        request: {
          userAttributes: {
            sub: 'synthetic-subject',
            email: 'synthetic@fixture.invalid',
            email_verified: 'true',
          },
        },
        response: {},
      };
      const provision = createHandler({
        region,
        client: {
          async send(c) {
            calls.push(c.input);
            return {};
          },
        },
      });
      assert.equal(await provision(e), e);
      assert.deepEqual(calls, [
        {
          UserPoolId: e.userPoolId,
          Username: e.userName,
          GroupName: 'attendee',
        },
      ]);
      const reset = {
        ...e,
        triggerSource: 'PostConfirmation_ConfirmForgotPassword',
      };
      assert.equal(await provision(reset), reset);
      assert.equal(calls.length, 1);
      await assert.rejects(
        () => handler({ Records: [] }),
        /Account access setup failed/,
      );
      console.log(
        'PASS attendee-registration: isolated support artifact; injected SDK only, no network',
      );
      continue;
    }
    if (service === 'publisher') {
      await assert.rejects(() => handler({ Records: [] }), /empty/);
      console.log(
        'PASS publisher: isolated artifact, invalid input rejected without network',
      );
      continue;
    }
    for (const apiVersion of ['1.0', '2.0']) {
      for (const route of ['health', 'missing']) {
        const requestPath = `/api/v1/${service}/${route}`;
        const event =
          apiVersion === '2.0'
            ? {
                version: '2.0',
                routeKey: '$default',
                rawPath: requestPath,
                rawQueryString: '',
                headers: { host: 'localhost' },
                isBase64Encoded: false,
                requestContext: {
                  stage: '$default',
                  requestId: 'local-verification',
                  http: {
                    method: 'GET',
                    path: requestPath,
                    protocol: 'HTTP/1.1',
                    sourceIp: '127.0.0.1',
                    userAgent: 'local-verification',
                  },
                },
              }
            : {
                httpMethod: 'GET',
                path: requestPath,
                resource: '/{proxy+}',
                headers: { host: 'localhost' },
                queryStringParameters: null,
                requestContext: {
                  stage: 'local',
                  requestId: 'local-verification',
                  identity: { sourceIp: '127.0.0.1' },
                },
                isBase64Encoded: false,
                body: null,
              };
        const result = await handler(event, {
          callbackWaitsForEmptyEventLoop: true,
        });
        assert.equal(result.statusCode, route === 'health' ? 200 : 404);
        assert(result.headers['x-request-id']);
        const body = JSON.parse(result.body);
        if (route === 'health')
          assert.deepEqual(body, { service, status: 'ok', version });
        else {
          assert.equal(body.error.code, 'NOT_FOUND');
          assert.equal(body.error.requestId, result.headers['x-request-id']);
        }
        if (service === 'ticketing' && route === 'health') {
          const forged = {
            ...event,
            headers: { ...event.headers, 'content-type': 'application/json' },
            body: JSON.stringify({
              Records: [{ messageId: 'must-not-consume', body: '{}' }],
            }),
          };
          if (apiVersion === '2.0')
            forged.requestContext = {
              ...event.requestContext,
              http: { ...event.requestContext.http, method: 'POST' },
            };
          else forged.httpMethod = 'POST';
          const response = await handler(forged, {
            callbackWaitsForEmptyEventLoop: true,
          });
          assert.equal(
            response.statusCode,
            404,
            'HTTP Records body selected consumer',
          );
        }
      }
    }
    console.log(
      `PASS ${service}: isolated Lambda bundle, API Gateway v1/v2 health and 404`,
    );
  }
} finally {
  assert(path.resolve(temporary).startsWith(scratch + path.sep));
  await rm(temporary, { recursive: true, force: true });
}
