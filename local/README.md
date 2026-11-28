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

Observed 28 November 2026: emulator 2026.11.1/pro; STS/DynamoDB/SQS/Lambda
read operations passed; Cognito and API Gateway v2 returned HTTP 501. Node 26
was not advertised by runtime metadata. The Docker socket is mounted; actual
Node 26 Lambda execution remains pending. Persistence is not explicitly enabled
and defaults to disabled. Keep loopback ports 4566 and 5100-5149. Do not
recreate/restart the emulator, change persistence or touch unrelated containers.
See [infrastructure prerequisites](../infra/README.md) before provisioning.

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
