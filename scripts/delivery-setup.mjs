// Runs before dependency installation; uses only Node built-ins and local modules.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { targetConfig, awsEnvironment, assertAccount } from './aws-safety.mjs';
import {
  sessionSettings,
  trustedCiRun,
  sessionId,
  assertRunnerRole,
} from './session-safety.mjs';
import { loadRecord } from './session-store.mjs';

export async function githubRead(settings, route, token, binary = false) {
  assert(
    token && route.startsWith(`/repos/${settings.repository}/`),
    'Read-only GitHub access required',
  );
  const response = await fetch('https://api.github.com' + route, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(60000),
  });
  assert(response.ok, `GitHub read failed (HTTP ${response.status})`);
  return binary
    ? new Uint8Array(await response.arrayBuffer())
    : response.json();
}
export async function resolveCi(
  settings,
  reference,
  token,
  request = githubRead,
) {
  assert(
    /^[1-9]\d{0,19}:[1-9]\d{0,3}$/.test(reference),
    'Select CI run-id:attempt',
  );
  const [id, attempt] = reference.split(':');
  const run = await request(
    settings,
    `/repos/${settings.repository}/actions/runs/${id}/attempts/${attempt}`,
    token,
  );
  trustedCiRun(run, settings, reference);
  return run;
}
export function runnerSetup(parent) {
  assert(
    parent.GITHUB_ACTIONS === 'true' &&
      parent.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
      parent.GITHUB_REF === 'refs/heads/main',
    'Dispatch from main only',
  );
  const target = targetConfig(JSON.parse(parent.EVENTSPHERE_TARGET));
  const settings = sessionSettings(
    JSON.parse(parent.EVENTSPHERE_SESSION),
    target,
  );
  assert(
    parent.GITHUB_REPOSITORY === settings.repository &&
      parent.GITHUB_REPOSITORY_ID === settings.repositoryId &&
      parent.GITHUB_REPOSITORY_OWNER_ID === settings.ownerId,
    'GitHub identity mismatch',
  );
  return { target, settings };
}
async function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const { target, settings } = runnerSetup(process.env);
  await mkdir(path.join(root, '.local/aws'), { recursive: true });
  if (process.argv[2] === 'configure') {
    for (const [name, value] of Object.entries({ target, session: settings }))
      await writeFile(
        path.join(root, `.local/aws/${name}.json`),
        JSON.stringify(value) + '\n',
        { mode: 0o600 },
      );
    await writeFile(
      process.env.GITHUB_OUTPUT,
      `region=${target.region}\nrole=${settings.deploymentRoleArn}\naccount=${target.accountId}\n`,
      { flag: 'a' },
    );
    return;
  }
  assert.equal(process.argv[2], 'resolve', 'Unknown setup command');
  const operation = process.env.SESSION_OPERATION;
  assert(
    ['plan', 'apply', 'destroy-plan', 'destroy'].includes(operation),
    'Unknown operation',
  );
  let revision;
  if (operation === 'plan')
    revision = (
      await resolveCi(
        settings,
        process.env.SESSION_REFERENCE,
        process.env.GH_TOKEN,
      )
    ).head_sha;
  else {
    await writeFile(path.join(root, '.local/aws/runner-empty-config'), '');
    const env = awsEnvironment(process.env, root, target, 'github', settings);
    const aws = async (args) => {
      const output = execFileSync(
        'aws',
        [
          '--region',
          target.region,
          '--no-cli-pager',
          '--output',
          'json',
          ...args,
        ],
        {
          cwd: root,
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 60000,
        },
      );
      return JSON.parse(output.toString() || '{}');
    };
    const identity = await aws(['sts', 'get-caller-identity']);
    assertAccount(identity, target);
    assertRunnerRole(identity, target, settings);
    const record = await loadRecord(
      root,
      sessionId(process.env.SESSION_REFERENCE),
      target,
      settings,
      aws,
    );
    revision = record.revision;
  }
  assert(/^[a-f0-9]{40}$/.test(revision));
  await writeFile(process.env.GITHUB_OUTPUT, `revision=${revision}\n`, {
    flag: 'a',
  });
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    // Never print execFile errors (arguments/stderr) or private setup values.
    console.error(
      `Delivery setup failed (${error.code === 'ERR_ASSERTION' ? 'validation' : 'read/command'}); check target, repository, CI reference and private setup. No plan applied.`,
    );
    process.exitCode = 1;
  });
