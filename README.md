# EventSphere Ticketing

Phase 8A Stage C completed hosted acceptance and its separately approved exact teardown. All three frontend objects and 91 owned resources were removed; retained AWS state owns zero resources/outputs with lineage/history preserved. The former https://d102daxz5lza6q.cloudfront.net URL and acceptance reports are historical. Dedicated pages and booking-history source remain intact; see [current status](docs/PROJECT_STATUS.md) and [booking history](docs/booking-history.md). LocalStack support/state is preserved. A future AWS deployment needs a fresh exact plan/approval. Phase 8B and general cleanup are not started.

React/TypeScript event browsing with independent Node 24 Catalogue, Reservation
and Ticketing services, exclusive DynamoDB tables and queued automatic ticket
issuance. Six synthetic published fixtures are browsable; two draft fixtures stay
private. AWS mode adds Cognito-protected attendee booking/own lookup,
[staff entry and repeat prevention](docs/ticket-entry.md),
[organiser-owned drafts/publication/capacity](docs/organiser-management.md), and
[attendee-only email registration](docs/attendee-registration.md). Local protected
routes remain unavailable; guarded host fixtures exercise their domain logic.
See [issuance and recovery](docs/ticket-issuance.md) for the asynchronous flow.

Historical Phase 8A Stage B deployed and accepted its reviewed 91-resource AWS stack with private
S3/CloudFront HTTPS hosting and same-origin APIs. Its separately approved teardown
then removed all 91 resources and the three exact frontend objects. Retained AWS
state owned zero resources at that earlier checkpoint; that former hosted URL is
historical. Stage C subsequently used a fresh exact plan and fresh owned outputs
for its subsequently accepted and separately removed deployment. Acceptance/removal evidence remains. See
[hosting operations](docs/frontend-hosting.md).

Historical combined Phase 7C AWS acceptance passed, including registration, organiser
pagination, ownership, capacity, issuance, entry and weather. The separately
approved teardown removed all 81 owned resources; retained AWS state/history
recorded zero resources at that earlier stopping point. See
[current status](docs/PROJECT_STATUS.md) and [AWS operations](docs/aws-pilot.md).
The UI cleanup keeps account actions in the header and improves responsive forms
without changing session, request or retry behaviour.

## Local catalogue demo

Use Node **26.13.1**/npm **12.2.3** (supported Node >=26.13.1 <27, npm >=12.2.3 <13),
Terraform >=1.16.3 <2 and the existing `localstack-aws`. Preserve its configuration,
loopback 4566 and external range 4510–4559; leave exited `localstack-manual`
untouched. Do not restart or recreate either.

From the repository root:

```powershell
npm ci
npm run check
npm run package:lambda
npm run check:localstack
npm run local:infra -- init
npm run local:infra -- fmt
npm run local:infra -- validate
npm run local:infra -- plan
# Review the printed actions before applying the saved plan:
npm run local:infra -- apply
npm run local:infra -- seed
npm run local:infra -- seed:reservation
npm run local:infra -- smoke
npm run local:infra -- smoke:events
npm run local:infra -- smoke:reservation
npm run local:infra -- test:reservation
npm run local:infra -- test:ticketing
npm run local:infra -- test:entry
npm run local:infra -- test:management
npm run local:infra -- smoke:ticketing
npm run local:infra -- dev:web
```

Open **http://127.0.0.1:5173**. The wrapper discovers the gateway/stage base from
validated Terraform outputs. In another terminal run
`npm run local:infra -- smoke:proxy` to verify Vite → REST → Lambda → DynamoDB.
Ctrl+C stops the owned web process. Seed inserts absent fixtures, leaves matching
records unchanged and reports conflicts without overwriting. A final
`npm run local:infra -- plan` should show no changes. Retain stack/data/state for
review; see [the infrastructure workflow](infra/local/README.md).

## Native development and checks

`npm run dev` starts Vite (5173), Catalogue (3001), Reservation (3002) and Ticketing
(3003). Ctrl+C stops the group. Individual `npm run dev:<package>` commands are
available. `npm run smoke:local` checks running service health. Native health and
offline checks need no Docker. Catalogue event reads additionally require the
explicit local database configuration in its `.env.example`; absent configuration
returns safe 503 while health stays live. After building, the alternative
`npm run local:infra -- dev:catalogue` starts a separate native listener with
validated outputs. Do not run both Catalogue listeners on the same port.

`npm run check` runs lint/format, five workspace type checks, OpenAPI validation,
foundation/Catalogue/Reservation/frontend/tooling tests, five workspace builds and isolated Lambda
adapter verification. Docker/deployed HTTP/browser checks are separate.
`npm run format` applies formatting. Use `npm ci` with the single root lockfile
and private workspaces. `.npmrc` rejects unapproved lifecycle scripts; only
`esbuild@0.28.2` is approved. Review any added approvals deliberately.

## Configuration and artifacts

Copy package `.env.example` templates to ignored `.env` only as needed.
Catalogue requires `DEPLOYMENT_ENV=local`, `CATALOGUE_TABLE_NAME` and `DYNAMODB_ENDPOINT`: host processes
use loopback 4566; Terraform sets verified LocalStack DNS inside Lambda. Dummy
credentials/fixed region stay in backend local tooling. All `VITE_*` values are
public; never put secrets or database configuration there. Vite's development
proxy is separate from the approved CloudFront same-origin hosting workflow.

`npm run build` creates web/service `dist/`. Each service builds independently
with `npm run build --workspace @eventsphere/catalogue` (or reservation/ticketing).
Backend syntax/API typings target Node 24; development tooling/frontend use Node 26. `dist/server.cjs` is the native listener, `dist/lambda/handler.cjs` the independent
bundle (`handler.handler`). `package:lambda` creates five independent deterministic
handler-only ZIPs: Catalogue, Reservation, publisher, Ticketing and attendee registration.
Catalogue SDK v3 production dependencies are bundled into its own artifact.
Health is process liveness, independent of database reads.

`npm run check:localstack` is a separate read-only local probe. No local workflow
calls real AWS. See [local setup](local/README.md),
[Catalogue](services/catalogue/README.md), [Reservation](services/reservation/README.md),
[web](apps/web/README.md),
[architecture](docs/ARCHITECTURE.md), [status](docs/PROJECT_STATUS.md),
[requirements](docs/REQUIREMENTS_CHECKLIST.md) and [OpenAPI](contracts/openapi.json).

## Review and remaining scope

`npm run package:source` creates and verifies a new ZIP under ignored
`.local/exports/`, including fixtures/tests/scripts/templates/locks and excluding
dependencies, builds, state, private configuration and all `docs/phases/`.
See [packaging policy](docs/SOURCE_PACKAGING.md). Enduring docs stay in source;
phase handoffs, reports, evidence and references remain ignored.

Browsing, atomic reservations, queued individual tickets, organiser management,
staff entry and external weather enrichment are implemented and have combined
pilot evidence. Phase 8A adds private S3/CloudFront frontend hosting;
cancellation/compensation, performance, representative backup restore and CI/CD
remain open.
See current project status for actual results and limits. Future deployment needs
fresh explicit authorisation and a reviewed plan; historical IDs/approvals are not reusable.
No 500-user or representative backup-restore claim is made. The source assignment
brief is absent; intended submission **29 January 2027** needs official verification.

Historical local reconstruction used committed synthetic fixtures, not previous
user edits or a tested backup restore. The latest recorded LocalStack inspection
found no deployed project resources; retained state does not establish liveness.
No reconstruction is implied by the commands above or this cleanup.

The optional [current weather enrichment](docs/external-weather.md) uses a server-owned synthetic demo location and Open-Meteo attribution. `npm run test:weather` is offline; `npm run check:weather` makes one bounded real provider request. Combined Phase 7 AWS acceptance passed after the exact reviewed plans; the separately approved teardown completed and owned AWS resources are verified absent. See docs/PROJECT_STATUS.md for current evidence and limits.
