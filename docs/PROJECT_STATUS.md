# Project status

Updated **1 December 2026**. Version 0.1.0. **Phase 3 implementation/local verification
complete; ready for review with manual browser checks outstanding.**

## Implemented and verified

- React event list/detail/Back, cursor-driven load more, refresh, cancellation and
  safe states; diagnostics remain secondary. No booking/login/management controls.
- Public Catalogue GET list/detail, validated DTOs/inputs/storage, stable GSI Query
  pagination, strong GetItem and identical missing/draft 404. Health stays DB-free.
- On-demand Catalogue-owned table/index, separate read-only Lambda policy, lazy
  bundled SDK v3 with explicit local config, total 3-second deadline/at most two attempts.
- Eight deterministic synthetic fixtures (6 published/2 draft). First seed inserted 8;
  second inserted 0/unchanged 8, no conflicts/failures. Conflicts never overwritten.
- Clean npm ci passed with zero audit vulnerabilities. One lockfile/strict pinned
  esbuild approval retained. SDK client/lib-dynamodb 3.1182.0 production dependencies;
  explicit root tsx test runner. Dev Node 26.13.1/npm 12.2.3, backend Node 24 unchanged.
- Final offline check: lint/format, four type checks, five OpenAPI paths, focused
  foundation/Catalogue/frontend/tooling tests, four builds, 12 adapter invocations.
  43 tests passed; detailed results remain in ignored completion evidence.
- Reviewed Terraform extended the existing stack in place: 2 add (table/read policy),
  1 Lambda update, 0 destroy. Existing API identity preserved, no provider upgrade.
- Actual deployed empty list before seed; six published events across four
  limit-2 pages (including valid final empty page), stable tie order/no duplicates,
  detail 200, invalid 400, identical draft/missing 404 and public-only DTOs.
- Direct real Lambda data read and independent native process read persisted data.
  Redacted runtime log confirms localhost.localstack.cloud:4566 in Lambda.
- Vite HTML/modules and same public checks through Vite→REST→Lambda→DynamoDB passed.
  Existing direct/gateway health/headers/404 smoke passed. Final 16-resource plan
  has only no-op actions; expanded stack/data/state remain.

## Retained local deployment

REST API wobmz1mup4, stage local. This ID is observational; scripts discover outputs
rather than hardcode it. Lambda/role eventsphere-local-catalogue, nodejs24.x/x86_64,
handler.handler, 256 MiB, 10-second timeout; log group
/aws/lambda/eventsphere-local-catalogue with 3-day retention. Inline policies:
catalogue-logs and catalogue-event-reads. Table eventsphere-local-catalogue-events,
index published-by-start. Only Catalogue is deployed.

State: infra/local/terraform.tfstate. Keep it while resources exist.
Use [the wrapper workflow](../infra/local/README.md) for output/seed/smoke/dev.
The original 14-resource stack had actual destroy/absence/recreation checks in
Phase 2; the expanded 16-resource stack was not destroyed. Teardown guards include
both policies and structured DynamoDB ResourceNotFoundException absence checks.

Emulator localstack-aws, loopback 4566/external 4510–4559, 2026.11.1/pro, persistence
disabled. Identity/image/start time, selected mounts/networks/bindings are compared
before/after and matched. No restart/recreation/configuration changes; localstack-manual untouched.

## Evidence limits and remaining requirements

No browser was available to automation. Rendered list/detail/Back, pagination/
refresh, responsive/keyboard layout and failure/retry interactions need the
[manual checklist](../local/README.md#manual-browser-checklist).
Bounded dependency failure/safe 503 evidence uses an injected offline client,
not a live outage. IAM denial, authentication/ownership, concurrent load, restart/
persistence recovery, backup restore and real AWS were not tested.

Organiser management, reservations/capacity races, tickets/entry, queues/consistency,
external/inter-service APIs, metrics/alerts, frontend hosting, CI/CD and real AWS
remain pending. GSI reads are eventually consistent and its status partition has
unproven production scaling. This slice is not assignment completion.

Source brief remains absent; intended submission 29 January 2027 requires official
verification. Handoffs/reports/logs stay ignored under docs/phases/; exports under
.local/exports/. No index changes, commits or pushes.
