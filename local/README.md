# Native local development

Use Node 26.13.1/npm 12.2.3. At the repository root run `npm ci`, then `npm run dev`.
Open http://127.0.0.1:5173; in another terminal run `npm run smoke:local`.
Ctrl+C stops the concurrently-owned development group. Individual root
`dev:<package>` commands start only that package and stop with Ctrl+C.
Ports 3001/3002/3003/5173 must be free; do not stop someone else's processes.

Optional backend override (example for Catalogue):

```powershell
Copy-Item services/catalogue/.env.example services/catalogue/.env
# Edit HOST/PORT in that file, then start the package again.
npm run dev:catalogue
```

Each backend loads only its own `.env` via the Node environment-file flag.
Default host is loopback. For a future deliberate container setup HOST can be
0.0.0.0; that exposes the port beyond loopback and is unnecessary for native use.
Copy `apps/web/.env.example` to `apps/web/.env` and update
`CATALOGUE_PROXY_TARGET` (and the corresponding other targets) when ports change.
Restart Vite after configuration changes. Never include secrets in `VITE_*`.

Smoke checks require running services, use four-second timeouts and exit nonzero
on HTTP, identity, invalid version, status, network or parse failure. Different
valid service versions are accepted and displayed. They never start or
stop processes. Optional base URL overrides are `CATALOGUE_URL`, `RESERVATION_URL`
and `TICKETING_URL`:

```powershell
$env:CATALOGUE_URL = 'http://127.0.0.1:4001'
npm run smoke:local
Remove-Item Env:CATALOGUE_URL
```

`npm run verify:lambda` requires builds and invokes isolated bundles with synthetic
API Gateway v1/v2 events. This exercises the adapter locally without AWS.

## Read-only LocalStack readiness

Docker/LocalStack are optional for native health development. With the existing
`localstack-manual` container running, use `npm run check:localstack`. Do not
start a second instance. The command is separate from offline `npm run check`.
It inspects selected fields of that container only and calls health/runtime
metadata, STS GetCallerIdentity, DynamoDB ListTables, SQS ListQueues, Lambda
ListFunctions, Cognito ListUserPools and API Gateway v2 GetApis. Results prove
only operation reachability; empty first pages are normal. Any failed probe
returns exit 1, including optional feature gaps, so readiness is not overstated.

The default gateway is `http://localhost.localstack.cloud:4566`. An optional
process environment override `LOCALSTACK_ENDPOINT` accepts only HTTP hosts
`localhost`, `127.0.0.1`, `[::1]` or `localhost.localstack.cloud` on port 4566
without path/query/credentials. Sockets are pinned to literal loopback, so DNS,
proxy configuration and redirects cannot route probes to real AWS. Each request
has a five-second deadline, a 1 MiB response limit and no retries. The small
native HTTP/SigV4 client always signs with dummy `test`/`test` in `us-east-1`;
it does not use AWS SDK/CLI provider chains, profiles, session or metadata
credentials, or change global configuration. No `aws configure` is needed.
Do not put the LocalStack activation token in files, logs or chat.

Verified 28 November 2026: emulator 2026.11.1/pro; STS/DynamoDB/SQS/Lambda
read operations passed. Both native probes and the isolated standard AWS CLI
receive `InternalFailure`: the active LocalStack licence excludes `cognito-idp`
and `apigatewayv2`. This is an explicit emulator response, not an inference from
HTTP 501 or an image name. Confirm the required entitlements privately before
relying on these services; no licence/plan changes were attempted.

The emulator rejects `nodejs26.x` at CreateFunction with
`InvalidParameterValueException`. An authorised disposable `nodejs24.x` function
executed and returned its fixed marker and `process.version = v24.22.3`, with
HTTP 200 and no FunctionError. Its function/log group were removed and absence
verified; no IAM role was required/created. Recommend **nodejs24.x** for the first
local deployment; development Node 26.13.1/npm 12.2.3 remain unchanged. The real
Fastify artifact/API integration must be tested in the Terraform task. The
readiness command remains read-only and never runs this execution probe.

Health reports persistence disabled. Keep loopback ports 4566 and 5100-5149.
Do not recreate/restart the emulator, change persistence or touch unrelated containers.
See [infrastructure prerequisites](../infra/README.md) before provisioning.

## Proposed reproducible emulator startup (not applied)

Continue using `localstack-manual` for the next authorised task. For a later
authorised replacement, use one project-local Compose definition with the verified
existing image digest
`localstack/localstack-pro@sha256:731df9eb676c93f8f03e3dc14bb0f1b96ba6e77e0b0f5c46f730189686a80f56`
(locally inspected linux/amd64 image; emulator 2026.11.1). Do not invent a version
tag from the moving `latest` tag or silently upgrade.

Preserve `127.0.0.1:4566:4566`, `127.0.0.1:5100-5149:5100-5149`,
`EXTERNAL_SERVICE_PORTS_START=5100`, `EXTERNAL_SERVICE_PORTS_END=5150` (exclusive),
Docker socket `/var/run/docker.sock`, and one dedicated `/var/lib/localstack`
volume. Recommend `PERSISTENCE=1` for ordinary development convenience once
replacement is authorised; supply authentication privately at startup, never in
source/public Vite variables. Use a stable Compose project/container/network
identity and explicit start/stop commands, with no competing emulator on these ports.

A replacement requires explicit authorisation, confirming no required live state
is lost, freeing the old instance's ports, selecting an isolated project volume
and private authentication, and rerunning readiness plus real-service execution.
For a fresh environment, use an empty dedicated volume and recreate resources
from the future local Terraform definitions with separate local state and
synthetic seeds. Do not migrate the current volume implicitly. This is a proposal:
no Compose file was activated, persistence changed, volumes migrated, or restart
recovery tested. Snapshot convenience does not prove assignment backup/restore.

## Manual diagnostic browser checklist

If browser automation is unavailable, run the dev group, open port 5173 and
check all three actual versions, frontend scaffold version and last-checked time.
Click Refresh health and verify the timestamp updates. In an isolated diagnostic
fixture, return a different valid version (available), malformed JSON (invalid
response), wrong identity (unexpected response), HTTP 503 (response error), slow
response (timeout) and disconnect (could not reach). Refresh/unmount while work
is pending and confirm stale results are not applied. The automated Node
regressions exercise these request outcomes; they do not prove rendered layout
or actual browser interactions. Do not stop processes you do not own.
