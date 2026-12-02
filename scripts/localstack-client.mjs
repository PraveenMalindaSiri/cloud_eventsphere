// This client has no credential-provider chain and cannot contact AWS.
import { createHash, createHmac } from 'node:crypto';
import http from 'node:http';

export function localEndpoint(
  value = 'http://localhost.localstack.cloud:4566',
) {
  const endpoint = new URL(value);
  if (
    endpoint.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]', 'localhost.localstack.cloud'].includes(
      endpoint.hostname,
    ) ||
    endpoint.port !== '4566' ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error(
      'Endpoint must be an allowlisted HTTP loopback host on port 4566 without path, credentials or query',
    );
  }
  return endpoint;
}

const hash = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
export const region = 'us-east-1';

export function serviceErrorCode(body) {
  try {
    const value = JSON.parse(body);
    const raw = value?.__type ?? value?.code ?? value?.Code;
    const code =
      typeof raw === 'string'
        ? raw
            .split('#')
            .at(-1)
            .replace(/^AWS\.SimpleQueueService\./, '')
        : undefined;
    return code && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

export function localRequest(
  endpoint,
  {
    method = 'GET',
    path = '/',
    service,
    target,
    body = '',
    contentType = 'application/x-amz-json-1.1',
    rawResponse = false,
    allowNotFound = false,
    allowBadRequest = false,
    allowResourceNotFound = false,
    timeoutMs = 5000,
  } = {},
) {
  // Validate again so callers cannot bypass the scope guard.
  endpoint = localEndpoint(endpoint.href);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw new Error('Local request timeout must be bounded to 1-30000 ms');
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('://'))
    throw new Error('Invalid local request path');
  const headers = { host: endpoint.host };
  if (body) headers['content-type'] = contentType;
  if (target) headers['x-amz-target'] = target;
  if (service) {
    const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    headers['x-amz-date'] = date;
    const names = Object.keys(headers).sort();
    const signed = names.join(';');
    const [pathname, query = ''] = path.split('?');
    const canonical = [
      method,
      pathname,
      query,
      names.map((name) => `${name}:${headers[name]}\n`).join(''),
      signed,
      hash(body),
    ].join('\n');
    const scope = `${date.slice(0, 8)}/${region}/${service}/aws4_request`;
    const key = hmac(
      hmac(hmac(hmac('AWS4test', date.slice(0, 8)), region), service),
      'aws4_request',
    );
    const signature = createHmac('sha256', key)
      .update(`AWS4-HMAC-SHA256\n${date}\n${scope}\n${hash(canonical)}`)
      .digest('hex');
    headers.authorization = `AWS4-HMAC-SHA256 Credential=test/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
  }
  return new Promise((resolve, reject) => {
    // Literal socket address pins even the local DNS alias to loopback. No proxy,
    // redirects, profile/config reads, metadata credentials or retries are used.
    const req = http.request(
      {
        hostname: endpoint.hostname === '[::1]' ? '::1' : '127.0.0.1',
        port: 4566,
        method,
        path,
        headers,
        // Bypass the global agent, including Node's opt-in environment proxy.
        agent: false,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 1024 * 1024)
            req.destroy(new Error('Local response exceeded 1 MiB limit'));
          else chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          const responseBody = Buffer.concat(chunks).toString('utf8');
          const missingTable =
            allowResourceNotFound &&
            service === 'dynamodb' &&
            [400, 404].includes(res.statusCode) &&
            serviceErrorCode(responseBody) === 'ResourceNotFoundException';
          if (
            (res.statusCode < 200 || res.statusCode >= 300) &&
            !(allowNotFound && res.statusCode === 404) &&
            !(allowBadRequest && res.statusCode === 400) &&
            !missingTable
          ) {
            let detail = '';
            // Recognise this explicit emulator error without exposing arbitrary
            // response messages, request bodies or credentials in diagnostics.
            try {
              const error = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              const excluded =
                typeof error?.message === 'string' &&
                /^Sorry, the (cognito-idp|apigatewayv2) service is not included within your LocalStack license[,.]/.exec(
                  error.message,
                );
              if (
                res.statusCode === 501 &&
                error?.__type === 'InternalFailure' &&
                excluded
              )
                detail = ` (InternalFailure): LocalStack reports ${excluded[1]} is not included in the active licence`;
            } catch {
              /* Unknown/invalid error bodies remain hidden. */
            }
            reject(
              new Error(
                `HTTP ${res.statusCode}${detail}${res.statusCode >= 300 && res.statusCode < 400 ? '; redirect refused' : ''}`,
              ),
            );
          } else {
            const body = responseBody;
            resolve(
              rawResponse
                ? { status: res.statusCode, headers: res.headers, body }
                : body,
            );
          }
        });
      },
    );
    const timer = setTimeout(
      () =>
        req.destroy(
          new Error(
            `Local request timed out after ${timeoutMs / 1000} seconds`,
          ),
        ),
      timeoutMs,
    );
    req.on('close', () => clearTimeout(timer));
    req.on('error', (error) =>
      reject(
        new Error(
          ['ECONNREFUSED', 'EACCES', 'EPERM'].includes(error.code)
            ? `Loopback connection failed (${error.code}); check the existing LocalStack gateway and permissions`
            : error.message ===
                `Local request timed out after ${timeoutMs / 1000} seconds`
              ? error.message
              : 'Local request failed',
        ),
      ),
    );
    req.end(body);
  });
}
