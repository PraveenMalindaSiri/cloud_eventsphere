# EventSphere Ticketing

React/TypeScript event browsing through local API Gateway REST, a real Node 24
Catalogue Lambda and Catalogue-owned DynamoDB. Six synthetic published events
can be listed and opened; two draft fixtures stay private. Reservation exposes public advisory availability and a private atomic confirmation
core. Ticketing now issues durable individual tickets from queued confirmation events;
see [issuance and recovery](docs/ticket-issuance.md). Phase 6 Stage A is locally
verified and AWS plan-only; real AWS ticket/UI checks await approval. The isolated AWS pilot
was deployed and tested with Catalogue/Reservation, Cognito access-token
protection and attendee booking UI served locally, then removed by approved
teardown. See [AWS pilot operations](docs/aws-pilot.md) and current
status for live verification and teardown state.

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
npm run local:infra -- seed:reservation
npm run local:infra -- smoke
npm run local:infra -- smoke:events
npm run local:infra -- smoke:reservation
npm run local:infra -- test:reservation
npm run local:infra -- test:ticketing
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

`npm run check` runs lint/format, four type checks, OpenAPI validation,
foundation/Catalogue/Reservation/frontend/tooling tests, four builds and isolated Lambda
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
proxy is separate from future production routing/CORS and frontend hosting.

`npm run build` creates web/service `dist/`. Each service builds independently
with `npm run build --workspace @eventsphere/catalogue` (or reservation/ticketing).
Backend syntax/API typings target Node 24; development tooling/frontend use Node 26. `dist/server.cjs` is the native listener, `dist/lambda/handler.cjs` the independent
bundle (`handler.handler`). `package:lambda` creates independent deterministic handler-only ZIPs for Catalogue
and Reservation.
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

Browsing/advisory availability and the atomic confirmation core are implemented.
AWS-mode Cognito protection, attendee booking/own lookup and their UI/Terraform
were deployed and verified, then removed after exact teardown approval. The
preserved AWS state now owns zero resources; a future run requires a fresh
reviewed/approved plan, fixtures and user setup. The tested functions used shared
account unreserved concurrency; frontend hosting remains localhost. Organiser management, tickets/entry, external APIs, distributed recovery,
performance, frontend hosting and CI/CD remain future work. See current project status for actual deployment/integration evidence;
visual browser checks use the manual checklist. No 500-user, IAM-denial,
emulator-restart or backup-restore claim is made. Source assignment brief absent;
intended submission **29 January 2027** is subject to official schedule verification.

Phase 4 recovery and its limits are recorded in project status. The Stage A
inspection now finds the local owned tables already absent again, with retained
state unchanged. This phase does not recover/reseed them. Historical reconstruction
created only owned resources/committed fixtures, not previous data edits.
