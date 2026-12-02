# Local development

Use Node 26.13.1/npm 12.2.3 and `npm ci` at the repository root. Backend builds/
API typings target Node 24; tooling/frontend use Node 26.
Native database configuration now explicitly requires `DEPLOYMENT_ENV=local`
(included in service examples/wrappers). Health stays configuration-independent.
For the separate, approval-gated AWS pilot use [the AWS guide](../docs/aws-pilot.md).

## Primary persistent catalogue demo

Follow [the Terraform workflow](../infra/local/README.md) to build, review/apply
and seed the existing local stack, then:

```powershell
npm run local:infra -- dev:web
# Another terminal:
npm run local:infra -- smoke:proxy
```

Open http://127.0.0.1:5173. This path is React → Vite same-origin proxy → deployed
REST gateway → Catalogue Lambda → DynamoDB. The wrapper validates outputs and sets
private CATALOGUE_PROXY_TARGET and RESERVATION_PROXY_TARGET to the dynamic gateway/stage base. No hardcoded
REST ID. Prefix is added once; application paths stay /api/v1/catalogue/....
Ctrl+C stops only the owned web process. Static preview is not a production proxy.
This wrapper sets `VITE_CATALOGUE_ONLY_HEALTH=true` only for its web child.
Together with VITE_RESERVATION_HEALTH=true, diagnostics check the two deployed
services. Ticketing shows **Not enabled** and sends no port 3003 requests. Without
the additional flag, the original Catalogue-only mode is preserved. Enabled
service failures still appear.

For a separate native reader of the same data after a build:

```powershell
npm run local:infra -- dev:catalogue
# Or Reservation, independently on 3002:
npm run local:infra -- dev:reservation
```

This uses validated table output, explicit loopback DYNAMODB_ENDPOINT, dummy
credentials/fixed region and ports 3001/3002 respectively. Lambda uses verified LocalStack DNS
instead of executor loopback. No real AWS discovery/fallback.

## Native group and liveness

`npm run dev` starts web and all three native services; Ctrl+C stops the group.
Diagnostics check all three by default (`VITE_CATALOGUE_ONLY_HEALTH` absent/false).
The optional flag can be set in private web configuration for Catalogue-only
diagnostics; VITE_RESERVATION_HEALTH=true also enables Reservation in that scoped
mode. Neither flag changes routing or starts services.
`npm run smoke:local` in another terminal checks real health. Individual
`npm run dev:<package>` commands start one package. Ports 3001/3002/3003/5173 must
be free; do not stop unrelated listeners. Health works without Docker/database.
For event reads, copy `services/catalogue/.env.example` to ignored `.env` with
CATALOGUE_TABLE_NAME=eventsphere-local-catalogue-events and
DYNAMODB_ENDPOINT=http://127.0.0.1:4566. Missing/invalid config returns safe event
503, never fabricated data. Other service health remains independent.

Each backend loads its own environment file; HOST/PORT are local overrides.
Default host is loopback. Update the corresponding private web proxy target when
ports change and restart Vite. All VITE_* variables are public; never put secrets
or database settings there. Optional smoke base overrides: CATALOGUE_URL,
RESERVATION_URL and TICKETING_URL; requests time out after four seconds and
never start/stop services. Different meaningful versions are accepted.

## LocalStack boundaries

Use existing `localstack-aws`, gateway loopback 4566 and external 4510–4559.
Preserve current bindings, mounts, networks and configuration; leave exited
`localstack-manual` untouched. No restart/recreation/persistence changes.
Active readiness reported 2026.11.1/pro, persistence disabled.
`npm run check:localstack` is a separate read-only probe of health, STS, REST,
Lambda/Node 24 metadata, IAM, Logs and DynamoDB access plus selected Docker fields.
Cognito/API Gateway v2 are explicitly skipped, not passed. Prior-instance licence
findings do not establish current entitlement.

Host infrastructure calls use fixed loopback endpoints, dummy test/test,
us-east-1, isolated child configuration, no metadata/profile credential chain,
proxy agent or redirects. Bounded HTTP checks do not imply business/security
requirements pass. Never dump environments, raw SDK errors or activation tokens.
Only the owned Catalogue/Reservation stack is provisioned. Keep its ignored state/data for review.

## Manual browser checklist

Browser automation was unavailable: no rendered UI or click checks were completed.
Actual HTML/TypeScript modules and API requests through the deployed Vite proxy
passed. With the seeded stack and dev:web running, manually:

1. Confirm the first three published cards show title/venue/readable date, drafts
   stay absent, keyboard focus is visible and the narrow-screen layout is readable.
2. Open a detail, check its full description, then Back; confirm list state remains.
3. Load more until finished; confirm all six published events in stable order,
   no duplicates; Refresh resets the page/cursor.
4. In an owned isolated frontend test setup, return empty/invalid/503/missing
   responses or use browser request blocking. Check readable Empty/Retry/Back
   states, then restore requests and Retry. Do not alter/drop the live table,
   stop LocalStack or modify Lambda configuration for this check.
5. Change selection/refresh while a request is pending; confirm stale data is not
   applied. Expand diagnostics and refresh health. In gateway-backed dev:web,
   Catalogue/Reservation health should load; Ticketing must show Not enabled and
   send no health request. Open details and check advisory availability or sold
   out, then independently retry a blocked Reservation request while description
   remains visible.
   Normal npm run dev checks all three; enabled failures must remain visible.

Offline tests cover validation, cancellation, deduplication, safe service failures
and deadline handling, not rendered layout/accessibility or real browser actions.
No performance campaign, IAM denial, auth, restart recovery or backup restore was run.

Reservation native configuration additionally needs the owned capacity/reservations
table names, loopback DYNAMODB_ENDPOINT and the validated Catalogue gateway base
(see its .env.example/service guide). dev:reservation discovers these from outputs.
Run local:infra -- seed:reservation twice without resetting consumption, then
smoke:reservation and the guarded test:reservation database integration command.
The latter uses random test IDs and an injected Catalogue dependency; the deployed
read smoke exercises the real Catalogue HTTP boundary. Never treat synthetic test
principals as authentication or expose the private confirmation operation over HTTP.
