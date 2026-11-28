import { spawnSync } from 'node:child_process';
import { localEndpoint, localRequest, region } from './localstack-client.mjs';

let endpoint;
try {
  endpoint = localEndpoint(process.env.LOCALSTACK_ENDPOINT);
} catch (error) {
  console.error(`FAIL scope: ${error.message}`);
  process.exit(1);
}
console.log(
  `Read-only LocalStack probes: ${endpoint.origin}; region ${region}; process-only dummy credentials; no AWS profiles or metadata; no redirects/retries`,
);

async function probe(name, options, validate) {
  try {
    const body = await localRequest(endpoint, options);
    const result = validate(body);
    console.log(`PASS ${name}: ${result}`);
  } catch (error) {
    console.error(
      `FAIL ${name}: ${error instanceof SyntaxError ? 'Invalid JSON response' : error.message}. Check local availability/API access; this does not establish a licence entitlement.`,
    );
    process.exitCode = 1;
  }
}
const json = (body) => {
  const result = JSON.parse(body);
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new Error('Unexpected response shape');
  return result;
};
const list =
  (key, optional = false) =>
  (body) => {
    const value = json(body)[key];
    if (!Array.isArray(value) && !(optional && value === undefined))
      throw new Error('Unexpected list response');
    return `${value?.length ?? 0} entries on first page (operation reachability only)`;
  };
await probe('health', { path: '/_localstack/health' }, (body) => {
  const health = json(body);
  if (
    !health.services ||
    typeof health.services !== 'object' ||
    typeof health.version !== 'string' ||
    typeof health.edition !== 'string'
  )
    throw new Error('Unexpected health response');
  const persistence = health.features?.persistence;
  if (!['enabled', 'disabled'].includes(persistence))
    throw new Error('Persistence state was not reported as enabled/disabled');
  return `version ${health.version.replace(/[^\w.+-]/g, '').slice(0, 64)}, edition ${health.edition.replace(/[^\w-]/g, '').slice(0, 32)}, persistence ${persistence}; static service entries are not functional proof`;
});
await probe(
  'STS GetCallerIdentity',
  {
    method: 'POST',
    service: 'sts',
    contentType: 'application/x-www-form-urlencoded',
    body: 'Action=GetCallerIdentity&Version=2011-06-15',
  },
  (body) => {
    if (!body.includes('<GetCallerIdentityResult>'))
      throw new Error('Unexpected STS response');
    return 'callable with dummy credentials (identity values omitted)';
  },
);
await probe(
  'DynamoDB ListTables',
  {
    method: 'POST',
    service: 'dynamodb',
    target: 'DynamoDB_20120810.ListTables',
    body: '{"Limit":10}',
  },
  list('TableNames'),
);
await probe(
  'SQS ListQueues',
  {
    method: 'POST',
    service: 'sqs',
    target: 'AmazonSQS.ListQueues',
    body: '{"MaxResults":10}',
  },
  list('QueueUrls', true),
);
await probe(
  'Lambda ListFunctions',
  { service: 'lambda', path: '/2015-03-31/functions/?MaxItems=10' },
  list('Functions'),
);
await probe(
  'Cognito ListUserPools',
  {
    method: 'POST',
    service: 'cognito-idp',
    target: 'AWSCognitoIdentityProviderService.ListUserPools',
    body: '{"MaxResults":10}',
  },
  list('UserPools'),
);
await probe(
  'API Gateway v2 GetApis',
  { service: 'apigateway', path: '/v2/apis?maxResults=10' },
  list('items'),
);
await probe(
  'Lambda runtime metadata',
  { path: '/_aws/lambda/runtimes' },
  (body) => {
    const metadata = json(body);
    // Only report the runtime of interest, never dump arbitrary metadata.
    if (
      !Array.isArray(metadata.Runtimes) ||
      !metadata.Runtimes.every((runtime) => typeof runtime === 'string')
    )
      throw new Error('Unexpected runtime metadata response');
    const advertised = metadata.Runtimes.includes('nodejs26.x');
    return `nodejs26.x ${advertised ? 'advertised' : 'not advertised'}; actual Node 26 Lambda invocation PENDING (requires later infrastructure)`;
  },
);

// Docker emits selected fields only. Never inspect/dump the environment or tokens.
const template =
  '{"state":{{json .State.Status}},"image":{{json .Config.Image}},"mountDestinations":[{{range $i,$m := .Mounts}}{{if $i}},{{end}}{{json $m.Destination}}{{end}}],"bindings":{{json .NetworkSettings.Ports}},"persistence":[{{range .Config.Env}}{{if eq . "PERSISTENCE=1"}}"enabled"{{else if eq . "PERSISTENCE=0"}}"disabled"{{end}}{{end}}]}';
const docker = spawnSync(
  'docker',
  ['inspect', 'localstack-manual', '--format', template],
  { encoding: 'utf8', timeout: 5000, windowsHide: true },
);
try {
  if (docker.error || docker.status !== 0)
    throw new Error(
      'Cannot inspect localstack-manual; check Docker access/permissions without recreating the container',
    );
  const info = JSON.parse(docker.stdout);
  console.log(`Docker selected fields: ${JSON.stringify(info)}`);
  if (
    info.state !== 'running' ||
    !info.mountDestinations.includes('/var/run/docker.sock')
  )
    throw new Error(
      'Running container with Docker socket mount required for Lambda readiness',
    );
  if (info.persistence.length === 0)
    console.log(
      'Docker PERSISTENCE override absent; use reported health persistence state. Confirm restart policy before provisioning.',
    );
  console.log(
    'PASS Docker prerequisite: socket mounted; executor functionality still pending an actual Lambda invocation',
  );
} catch (error) {
  console.error(`FAIL Docker prerequisite: ${error.message}`);
  process.exitCode = 1;
}
console.log(
  'No application resources created. Persistence/restart policy, entitlement duration and functional cloud behaviour remain unresolved.',
);
