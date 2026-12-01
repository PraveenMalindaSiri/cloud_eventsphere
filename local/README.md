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

## LocalStack and Terraform

The authorised active instance is localstack-aws, gateway loopback 4566 and
external range 4510-4559. Preserve its current bindings, networks and volumes;
leave exited localstack-manual untouched. Do not start/restart/recreate either
container or change persistence for this task. Active health reports
2026.11.1/pro and persistence disabled. Prior licence findings from the old
instance do not establish this instance's entitlement.

npm run check:localstack remains read-only and separate from offline checks.
It checks health, STS, REST API Gateway, Lambda, IAM, Logs, Node 24 metadata,
and the selected container/socket/bindings. Required failures return nonzero.
Cognito/authentication and API Gateway v2 are explicitly skipped for this scope,
not counted as passes. Authentication and real AWS behaviour remain unverified.

Requests use allowlisted loopback hosts on 4566, dummy test/test and fixed
us-east-1, no credential/profile/metadata chain, literal loopback sockets, no
external proxy agent or redirects, bounded response sizes/deadlines. No global
configuration changes or real AWS credentials are needed. Never put activation
credentials in source, Vite variables, evidence or chat.

The Catalogue-only REST/Node 24 Terraform stack passed direct Lambda and gateway
health/404 checks, no-change plans, reviewed scoped destruction with API absence
checks, recreation and repeated smoke. Its 14 recreated resources remain running.
Use [the local root workflow](../infra/local/README.md) for clean-clone setup,
plan/apply/smoke and scoped destruction. State is retained at
infra/local/terraform.tfstate; do not discard it while resources exist.

Development Node 26/npm 12 is unchanged. All backend bundles target Node 24
with service-local API typings; only Catalogue is provisioned. Cognito remains
planned for real AWS testing. No replacement login or protected-method bypass.
No persistence/restart recovery or assignment backup/restore demonstration.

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
