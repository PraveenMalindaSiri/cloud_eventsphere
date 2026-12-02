import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { localEndpoint, localRequest, region } from './localstack-client.mjs';
import { localContainer, assertContainerInfo } from './local-deploy-safety.mjs';

export async function checkLocalServices(
  endpoint,
  request = localRequest,
  report = console.log,
) {
  const json = (body) => {
    const value = JSON.parse(body);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Unexpected response shape');
    return value;
  };
  const list = (key) => (body) => {
    const value = json(body)[key];
    if (!Array.isArray(value)) throw new Error('Unexpected list response');
    return `${value.length} entries on first page; operation reachability only`;
  };
  const checks = [
    [
      'health',
      { path: '/_localstack/health' },
      (body) => {
        const value = json(body);
        if (
          !value.services ||
          typeof value.version !== 'string' ||
          typeof value.edition !== 'string' ||
          !['enabled', 'disabled'].includes(value.features?.persistence)
        )
          throw new Error('Unexpected health response');
        return `version ${value.version.replace(/[^\w.+-]/g, '').slice(0, 64)}, edition ${value.edition.replace(/[^\w-]/g, '').slice(0, 32)}, persistence ${value.features.persistence}`;
      },
    ],
    [
      'STS GetCallerIdentity',
      {
        service: 'sts',
        method: 'POST',
        contentType: 'application/x-www-form-urlencoded',
        body: 'Action=GetCallerIdentity&Version=2011-06-15',
      },
      (body) => {
        if (!body.includes('<GetCallerIdentityResult>'))
          throw new Error('Unexpected STS response');
        return 'callable with dummy credentials; identity omitted';
      },
    ],
    [
      'REST API GetRestApis',
      { service: 'apigateway', path: '/restapis?limit=10' },
      list('item'),
    ],
    [
      'Lambda ListFunctions',
      { service: 'lambda', path: '/2015-03-31/functions/?MaxItems=10' },
      list('Functions'),
    ],
    [
      'DynamoDB ListTables',
      {
        service: 'dynamodb',
        method: 'POST',
        target: 'DynamoDB_20120810.ListTables',
        body: '{"Limit":10}',
      },
      list('TableNames'),
    ],
    [
      'SQS ListQueues',
      {
        service: 'sqs',
        method: 'POST',
        target: 'AmazonSQS.ListQueues',
        contentType: 'application/x-amz-json-1.0',
        body: '{"QueueNamePrefix":"eventsphere-local-","MaxResults":10}',
      },
      (body) => {
        const value = json(body);
        if (value.QueueUrls !== undefined && !Array.isArray(value.QueueUrls))
          throw Error('Unexpected queue list');
        return `${(value.QueueUrls ?? []).length} entries; reachability only, not mapping execution`;
      },
    ],
    [
      'Scheduler ListScheduleGroups',
      { service: 'scheduler', path: '/schedule-groups?MaxResults=10' },
      list('ScheduleGroups'),
    ],
    [
      'IAM ListRoles',
      {
        service: 'iam',
        method: 'POST',
        contentType: 'application/x-www-form-urlencoded',
        body: 'Action=ListRoles&Version=2010-05-08&MaxItems=10',
      },
      (body) => {
        if (!body.includes('<ListRolesResult>'))
          throw new Error('Unexpected IAM response');
        return 'callable; role details omitted';
      },
    ],
    [
      'Logs DescribeLogGroups',
      {
        service: 'logs',
        method: 'POST',
        target: 'Logs_20140328.DescribeLogGroups',
        body: '{"logGroupNamePrefix":"/aws/lambda/eventsphere-local-","limit":5}',
      },
      list('logGroups'),
    ],
    [
      'Node 24 runtime metadata',
      { path: '/_aws/lambda/runtimes' },
      (body) => {
        const value = json(body);
        if (
          !Array.isArray(value.Runtimes) ||
          !value.Runtimes.includes('nodejs24.x')
        )
          throw new Error('Selected nodejs24.x runtime not advertised');
        return 'nodejs24.x advertised; real application execution is a separate deployed smoke check';
      },
    ],
  ];
  let passed = true;
  for (const [name, options, validate] of checks) {
    try {
      report(`PASS ${name}: ${validate(await request(endpoint, options))}`);
    } catch (error) {
      report(
        `FAIL ${name}: ${error instanceof SyntaxError ? 'Invalid JSON response' : error.message}`,
      );
      passed = false;
    }
  }
  report(
    'SKIP Cognito/authentication and API Gateway v2: outside the selected REST/Node 24 local scope. Earlier licence exclusions are historical; active entitlement is unverified. Skipped checks are not passes.',
  );
  report(
    'Read-only reachability only. Cognito/authentication and real AWS behaviour remain unverified; no resources created by this command.',
  );
  return passed;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const endpoint = localEndpoint(process.env.LOCALSTACK_ENDPOINT);
    console.log(
      `Read-only LocalStack probes: ${endpoint.origin}; region ${region}; dummy credentials, no profiles/metadata, proxies or redirects`,
    );
    if (!(await checkLocalServices(endpoint))) process.exitCode = 1;
    const template =
      '{"state":{{json .State.Status}},"image":{{json .Config.Image}},"mountDestinations":[{{range $i,$m := .Mounts}}{{if $i}},{{end}}{{json $m.Destination}}{{end}}],"bindings":{{json .NetworkSettings.Ports}}}';
    const docker = spawnSync(
      'docker',
      ['inspect', localContainer, '--format', template],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    );
    if (docker.error || docker.status !== 0)
      throw new Error(
        'Cannot inspect the selected LocalStack container; check existing Docker access without restarting/recreating it',
      );
    const info = JSON.parse(docker.stdout);
    assertContainerInfo(info);
    console.log(
      `PASS Docker prerequisite: ${info.state}, ${info.image}, mounts ${info.mountDestinations.join(', ')}; ${Object.keys(info.bindings).length} published ports; runtime execution checked separately`,
    );
  } catch (error) {
    console.error(`FAIL prerequisite: ${error.message}`);
    process.exitCode = 1;
  }
}
