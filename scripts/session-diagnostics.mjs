// Shared bounded private diagnostics. Importing performs no I/O or cloud calls.
import assert from 'node:assert/strict';
import { sha256 } from './frontend-safety.mjs';
import { sessionId } from './session-safety.mjs';
import { writeInside, putPrivate } from './session-store.mjs';

export function redactTerraformStderr(value, parent, target, settings) {
  // eslint-disable-next-line no-control-regex -- Deliberately strip terminal escapes.
  let text = String(value ?? '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  const secrets = Object.entries(parent)
    .filter(([key]) =>
      /TOKEN|SECRET|PASSWORD|CREDENTIAL|ACCESS_KEY|COOKIE|AUTHORIZATION/i.test(
        key,
      ),
    )
    .map(([, value]) => value)
    .concat(target?.accountId, settings?.lineage)
    .filter((value) => typeof value === 'string' && value.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const secret of secrets)
    for (const representation of [
      secret,
      encodeURIComponent(secret),
      JSON.stringify(secret).slice(1, -1),
    ])
      text = text.split(representation).join('[REDACTED]');
  // State/plan JSON is never a diagnostic payload, even if echoed on stderr.
  if (
    /"(?:resources|outputs|lineage|serial|planned_values|resource_changes|prior_state|access_key|secret_key)"\s*:/.test(
      text,
    )
  )
    return '[REDACTED_STRUCTURED_CONTENT]';
  text = text
    .replace(/-----BEGIN [\s\S]*?-----END [^-]+-----/g, '[REDACTED_KEY]')
    .replace(/https?:\/\/[^\s<>"']+/gi, '[REDACTED_URL]')
    .replace(
      /(?:AKIA|ASIA)[A-Z0-9]{16}|(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+|eyJ[A-Za-z0-9_.-]+/g,
      '[REDACTED_TOKEN]',
    )
    .replace(
      /(?:authorization|password|secret|token|credential)\s*[:=]\s*[^\r\n,]+/gi,
      '[REDACTED_FIELD]',
    )
    .replace(/[A-Za-z0-9+/=_-]{40,}/g, '[REDACTED_VALUE]')
    // eslint-disable-next-line no-control-regex -- Discard non-printing stderr bytes.
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
  const bounded = Buffer.from(text);
  return new TextDecoder().decode(bounded.subarray(0, 16384), { stream: true });
}

const phases = new Set([
  'command',
  'child-command',
  'controller',
  'authentication',
  'plan',
  'plan-json',
  'plan-review',
  'plan-fingerprint',
  'plan-state-check',
  'plan-metadata',
]);
const names = new Set([
  'Error',
  'AssertionError',
  'TypeError',
  'SyntaxError',
  'RangeError',
]);
const codes = new Set([
  'ERR_ASSERTION',
  'ENOENT',
  'EACCES',
  'EPERM',
  'ENOSPC',
  'EIO',
  'EISDIR',
  'ENOTDIR',
  'EEXIST',
  'ETIMEDOUT',
  'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
]);
export function commandDiagnostic(
  command,
  error,
  parent,
  target,
  settings,
  phase = 'command',
) {
  return {
    version: 1,
    command: ['terraform', 'state-pull', 'aws-deploy'].includes(command)
      ? command
      : 'controller',
    phase: phases.has(phase) ? phase : 'controller',
    exitStatus: Number.isInteger(error.code) ? error.code : null,
    signal: ['SIGTERM', 'SIGKILL', 'SIGABRT'].includes(error.signal)
      ? error.signal
      : null,
    errorCode: codes.has(error.code) ? error.code : null,
    // Never include stdout, arguments, environment or execFile's exception message.
    stderr: redactTerraformStderr(error.stderr, parent, target, settings),
  };
}
export function processingDiagnostic(error, phase, parent, target, settings) {
  const diagnostic = commandDiagnostic(
    'controller',
    error,
    parent,
    target,
    settings,
    phase,
  );
  // Parsing errors can quote plan/state values; assertion messages can append objects.
  diagnostic.message =
    error.name === 'SyntaxError'
      ? 'Invalid JSON during controller processing'
      : redactTerraformStderr(
          String(error.message ?? '').split(/\r?\n/)[0],
          parent,
          target,
          settings,
        ).slice(0, 2048);
  diagnostic.errorName = names.has(error.name) ? error.name : 'Error';
  diagnostic.location =
    String(error.stack ?? '').match(
      /(?:aws-deploy|aws-safety|frontend-safety|issuance-safety)\.mjs:\d{1,7}:\d{1,7}/,
    )?.[0] ?? null;
  return diagnostic;
}
export async function retainDiagnostic(context, diagnostic) {
  let local,
    localSaved = false;
  try {
    const { root, target, settings, mode, parent, aws, verifiedIdentity } =
      context;
    const bytes = Buffer.from(JSON.stringify(diagnostic, null, 2) + '\n');
    const hash = sha256(bytes);
    local = `.local/aws-session/diagnostics/${hash}.json`;
    await writeInside(root, local, bytes);
    localSaved = true;
    if (mode === 'github') {
      assert(
        verifiedIdentity === true,
        'Verify runner identity before diagnostic upload',
      );
      const id = sessionId(
        `run-${parent.GITHUB_RUN_ID}-${parent.GITHUB_RUN_ATTEMPT}`,
      );
      const key = `sessions/${id}/diagnostics/${hash}.json`;
      await putPrivate(aws, target, settings, root, key, bytes);
      console.error(`Session diagnostic: ${key}`);
    } else console.error(`Session diagnostic: ${local}`);
    return local;
  } catch {
    console.error(
      localSaved
        ? `Session diagnostic storage failed; local reference: ${local}`
        : 'Session diagnostic storage failed; no private reference available',
    );
  }
}
