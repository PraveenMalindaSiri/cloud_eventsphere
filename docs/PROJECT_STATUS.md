# Project status

Updated **1 December 2026**. Scaffold 0.1.0. **Phase 2 implementation and
verification completed; ready for review.** Acceptance remains with the user.

## Implemented and verified

- Node 26.13.1/npm 12.2.3 development retained. All backend artifacts target
  Node 24 and resolve service-local Node 24 API typings; root tooling uses Node 26.
- Clean install passed after a targeted cross-spawn 7.0.6 -> 7.1.2 fix for the
  reported Windows advisory. Strict pinned esbuild script policy/one lockfile retained.
- Offline check: lint/format, four type checks, health OpenAPI, 27 tests, four
  builds and 12 isolated adapter invocations. Actual deployed checks are separate.
- Deterministic handler.cjs-only Catalogue ZIP, guarded local Terraform root,
  provider lock (AWS 6.74.0), and reusable deployed smoke/absence checks.
- Real Catalogue Fastify bundle executed directly on nodejs24.x/x86_64 and through
  API Gateway REST. Health returned 200/catalogue/ok/0.1.0 with no-store and UUID;
  unknown child returned the application's safe 404 with matching request ID.
- Unchanged repackaging kept the artifact hash; unchanged plan had 14 no-op actions.
- Reviewed destroy removed exactly 14 owned resources. Separate API checks verified
  REST API, Lambda, IAM role/inline policy and managed log group absent.
- Recreated all 14 resources, repeated direct/gateway smoke successfully, and
  confirmed a final no-change plan. The recreated stack and state remain available.

## Current local deployment

Health: http://127.0.0.1:4566/_aws/execute-api/wobmz1mup4/local/api/v1/catalogue/health

REST API wobmz1mup4, stage local. Lambda eventsphere-local-catalogue:
nodejs24.x/x86_64, handler.handler, 256 MiB, 10-second timeout. Its scoped role/
inline log policy and three-day log group are Terraform-managed. Only Catalogue
is deployed; Reservation/Ticketing remain independent buildable packages.

State: infra/local/terraform.tfstate. Keep it while resources exist. Use the
reviewed plan/apply/smoke and destroy-plan/destroy commands in infra/local/README.md.

The authorised emulator is localstack-aws, gateway 4566/external 4510-4559.
Health 2026.11.1/pro, persistence disabled. Identity, image, start time, selected
mounts/network names and bindings matched across the cycle. No emulator restart,
recreation, upgrade or configuration change; exited localstack-manual untouched.

## Remaining project requirements

REST is chosen for local/planned AWS. Cognito/authentication and API Gateway v2
are skipped locally, not counted as passes; previous licence findings concern
an earlier instance. Real AWS sign-in/token/gateway authorisation remains future
work. No replacement login or protected business-method bypass was added.

Business journey/roles/ownership, persistence, capacity races, tickets/entry,
queues/consistency, backup restore, metrics/performance, frontend hosting, CI/CD
and real AWS evidence remain pending. This health deployment/recreation proves
one infrastructure path, not assignment completion or disaster recovery.
No emulator restart/persistence recovery or browser visual tests were performed.

Source brief absent; intended submission 29 January 2027 remains subject to the
official schedule. Phase reports/evidence and exports stay ignored. No real AWS
access, unrelated-resource changes, Git index changes, commits or pushes by this task.
