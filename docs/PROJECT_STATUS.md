# Project status

Updated **28 November 2026**. Scaffold version **0.1.0**. Ready for review;
phase acceptance remains with the user/review process.

## Implemented

- React/TypeScript/Vite browser diagnostic and three independently packaged
  Fastify/TypeScript services in private npm workspaces, intended for public Git.
- Node 26.13.1/npm 12.2.3 baseline, Node 26 typings/backend build target,
  one root lockfile and pinned esbuild lifecycle approval with strict policy.
- Health/version display independent of the frontend version; bounded/cancellable
  requests with HTTP, invalid JSON, unexpected schema, timeout and network states.
- OpenAPI health contracts, app factories, safe logs/request IDs, isolated Lambda
  adapters, HTTP smoke checks and focused diagnostic/tooling regressions.
- Read-only guarded LocalStack readiness command separate from offline checks.
- Source ZIP command verifies archived names/bytes; phase tree, private/local
  state, nested dependencies/builds and archives are excluded independently of Git.
- Lasting architecture, requirements, local/infra and packaging guidance. Historical
  initialisation material is preserved under ignored docs/phases/initialisation/.

## Verification actually completed

- `npm ci` on Node 26.13.1/npm 12.2.3 passed: 253 packages installed, zero reported
  vulnerabilities; no blanket script approval or dependency upgrade.
- `npm run check` passed: lint/format, four package type checks, three-path OpenAPI,
  3 foundation tests, 9 diagnostic tests, 6 tooling tests, four builds and 12
  isolated API Gateway v1/v2 adapter invocations. The sandbox's test-worker spawn
  restriction required an approved run with process access; checks were preserved.
- `npm run dev` started all four actual watchers/listeners. `npm run smoke:local`
  passed for all services; all three Vite proxy routes and frontend HTML/React
  module returned HTTP 200. The native watcher works in this Windows environment.
  Ctrl+C stopped the owned group; all four listening ports were confirmed closed.
- Read-only LocalStack: 2026.11.1/pro reports persistence disabled. STS identity,
  DynamoDB/SQS/Lambda list operations passed with empty lists. Cognito User Pools
  and API Gateway v2 returned HTTP 501; readiness exits 1 honestly. Docker socket
  mounted and only existing container inspected; external range 5100-5149 retained.
  Runtime metadata advertises Node 24/22/20/18/16, not Node 26. Actual Node 26
  Lambda invocation remains pending infrastructure work.
- Browser verification was **not executed**: empty browser inventory and in-app
  browser unavailable. Node request regressions/HTTP checks do not prove rendered
  layout, manual refresh or browser fetch execution. See local/README.md checklist.

## Limitations and next actions

Business journey, authentication/roles/ownership, persistence, concurrency,
async issuance, duplicate/re-entry safety, restore, metrics/alerts, three load
levels, IaC and real AWS evidence remain unimplemented. No application resources
were created in LocalStack or AWS. Resolve Node 26 runtime execution/support and
Cognito/API Gateway availability, confirm entitlement privately, and agree a
persistence/restart policy before separately authorised Terraform provisioning.
CI/CD, public API/stack topology, identity/persistence strategy and queue ownership
remain open. The source brief is absent; requirements use the supplied summary.
Intended submission **29 January 2027** remains subject to the official schedule.

The original tracked prompt/report index entries need user-only cleanup; local
copies are preserved byte-for-byte. See docs/SOURCE_PACKAGING.md for exact paths
and the scoped `git rm --cached` command. Nothing was staged or committed.
Phase material stays ignored under docs/phases/; exports stay under .local/.
