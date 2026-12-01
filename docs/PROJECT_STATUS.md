# Project status

Updated **1 December 2026**. Scaffold 0.1.0. Phase 2 is **partial, not complete**.

Verified this phase:

- Node 26.13.1/npm 12.2.3 development retained. All backend targets and installed/
  resolved service-local API types now use Node 24; root tooling types stay Node 26.
- Targeted clean install passed. cross-spawn 7.0.6 -> 7.1.2 resolved a newly
  reported critical Windows advisory; final install reported zero vulnerabilities.
- Full offline check passed: lint/format, four type checks, OpenAPI, 3 foundation,
  9 diagnostic and 15 tooling tests, four builds and 12 isolated adapter invocations.
  These local Node 26 checks do not prove execution in LocalStack.
- Deterministic Catalogue-only ZIP and local Terraform/smoke commands implemented.
  Terraform 1.16.3 init/format/validate passed; AWS provider 6.74.0 locked.
- Reviewed plan: 14 creates, no changes/deletes. Initial apply succeeded.
- Active localstack-aws: 2026.11.1/pro, persistence disabled; required REST,
  Lambda, IAM, Logs, STS, Node 24 metadata and container prerequisites passed.

The user explicitly selected localstack-aws with 4566/4510-4559 and preserved
its current configuration; exited localstack-manual remains untouched.

The partial running stack has Lambda eventsphere-local-catalogue configured
nodejs24.x/x86_64, 256 MiB/10 seconds, scoped IAM/logging and regional REST API
adbeyjs2b3 with local stage. Initial Terraform output URL:

http://127.0.0.1:4566/_aws/execute-api/adbeyjs2b3/local/api/v1/catalogue/health

State remains at infra/local/terraform.tfstate. Do not delete it while resources
exist. The next deployed smoke command was not executed: automatic approval
review failed because its service hit a usage limit, not because the action was
determined unsafe. Real Lambda/gateway 200/404 verification, no-change plans,
destroy absence checks and recreation remain not run. See infra/local/README.md
for continuation and destroy commands. No completed phase/acceptance claim.

REST is chosen for local/planned AWS; Cognito/authentication remain future real
AWS tests. Cognito and API Gateway v2 are skipped locally, not counted as passes.
Prior licence findings are historical to the earlier instance. Business roles,
data, reservations/tickets/entry, consistency, restore, performance/metrics,
frontend hosting, CI/CD and real AWS evidence remain pending. Other services are
not deployed. Source brief absent; intended submission 29 January 2027 remains
subject to the official schedule.

No emulator restart/recreation/upgrade, persistence change, unrelated resource
modification, real AWS access, index change, commit or push occurred. Phase files
and exports stay ignored; old historical prompt/report entries are no longer
tracked. Visual browser and restart/backup recovery checks remain unverified.
