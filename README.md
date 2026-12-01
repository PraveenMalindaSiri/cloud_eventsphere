# EventSphere Ticketing

Initial local foundation for the COMP60010 ECDWA2 distributed ticketing pilot.
Scaffold version **0.1.0**: React/TypeScript plus three independent
Fastify/TypeScript services. Health endpoints establish process liveness only.

## Run in PowerShell

Prerequisites: Node **26.13.1 or later within Node 26**, npm **12.2.3 or later within npm 12**, and Git.
`.nvmrc`/`.node-version` select the verified version; no global tool changes are
required. AWS credentials, Docker and LocalStack are unnecessary.

From this repository root:

```powershell
npm ci
npm run dev
```

Open **http://127.0.0.1:5173**. Ctrl+C in that terminal stops all four processes.
The root command uses concurrently; a failed/exited child stops the group.
For individual terminals, use `npm run dev:web`, `npm run dev:catalogue`,
`npm run dev:reservation`, or `npm run dev:ticketing`. Each starts only that package.

| Package     | Default URL / health route                      |
| ----------- | ----------------------------------------------- |
| Web         | http://127.0.0.1:5173                           |
| Catalogue   | http://127.0.0.1:3001/api/v1/catalogue/health   |
| Reservation | http://127.0.0.1:3002/api/v1/reservation/health |
| Ticketing   | http://127.0.0.1:3003/api/v1/ticketing/health   |

```powershell
# With the services running, in another terminal:
npm run smoke:local

# These checks do not require running servers:
npm run lint
npm run typecheck
npm run build
npm run check
```

`check` runs lint/format, TypeScript checks, OpenAPI validation, foundation,
diagnostic and tooling tests, production builds and isolated local Lambda-adapter invocation checks.
It does not run real HTTP smoke or browser checks automatically. There is no
business unit, end-to-end or performance suite yet. `npm run format` applies
formatting when editing. First creation used `npm install` to generate the single
root `package-lock.json`; retain it and use `npm ci` for clean installs.

npm 12 blocks unapproved dependency install scripts. The repository's
`.npmrc` makes unreviewed scripts an installation error; `allowScripts` approves
only `esbuild@0.28.2`. Review any new script deliberately rather than allowing all.
See [npm's lifecycle policy](https://docs.npmjs.com/cli/v12/using-npm/config/#strict-allow-scripts).

## Configuration and builds

Copy a package's `.env.example` to `.env` only when overrides are needed; defaults
work without copies. Backend HOST/PORT belong to that service's `.env`. When
changing a service's port, also change its proxy destination in `apps/web/.env`.
See [local instructions](local/README.md) for PowerShell examples.

Vite proxies the three `/api/v1/<service>` prefixes during development.
`VITE_API_BASE_URL` defaults to same origin. **All `VITE_*` values are public**
and embedded in browser assets; never include credentials or secrets. Production
API routing/CORS is future work. `vite preview` serves built static files only;
the development proxy is not a production routing arrangement.

`npm run build` produces `apps/web/dist/` and each service's `dist/`.
`npm run build --workspace @eventsphere/catalogue` (or reservation/ticketing)
builds one service. `dist/lambda/handler.cjs` bundles its runtime dependencies for
Node.js 24 syntax target, entry `handler.handler`; `meta.json` records inputs.
`dist/server.cjs` is the independent local listener. Run a built listener with
`npm start --workspace @eventsphere/catalogue`. Build transpilation is separate
from `npm run typecheck`. None of these commands contacts AWS. Local builds and
adapter invocations do not establish execution in LocalStack or AWS.

The health page accepts each service's own meaningful version and shows it next
to liveness; the frontend's scaffold version stays separate. This does not check
API compatibility or implement independent release automation.

## Local cloud readiness and source export

Terraform is the chosen IaC direction, with LocalStack first and real AWS later.
`npm run check:localstack` checks the existing local gateway and selected Docker
fields without creating resources. It is separate from offline `check`; see
[local setup and current limits](local/README.md) and [infra prerequisites](infra/README.md).

`npm run package:source` creates a new timestamped source ZIP under
`.local/exports/`, then reopens it and verifies every member and its bytes. It
requires only the project's installed Node dependencies, works without a commit,
and excludes all phase material, dependencies, builds and private/local state.
See [packaging policy](docs/SOURCE_PACKAGING.md) for inclusions and limitations.
Keep lasting docs tracked. All phase instructions/reports/evidence/references
belong under ignored `docs/phases/`; exports belong under ignored `.local/`.

## Scope and next work

Catalogue health is deployed locally through Terraform, REST API Gateway and
Node 24 Lambda. Authentication, business persistence, reservations, issuance,
entry validation and real AWS deployment remain unimplemented. The status page is a developer
diagnostic, not the attendee journey. See [status](docs/PROJECT_STATUS.md),
[architecture](docs/ARCHITECTURE.md), [requirements](docs/REQUIREMENTS_CHECKLIST.md),
[API contract](contracts/openapi.json).

One repository version marks the scaffold checkpoint. Later repository tags can
identify releases while each component records its deployed commit independently;
the shared lockfile does not imply a single deployment artifact. No remote or
commit was created by initialisation.

The intended submission is **29 January 2027**, subject to the official university
schedule; the original brief reportedly prints the wrong year. Verify the supplied
requirements summary against the source brief. Catalogue local deployment,
real smoke, no-change and destroy/recreate checks passed. See infra/local/README.md
for the repeatable workflow; further service/business work needs separate scope.
