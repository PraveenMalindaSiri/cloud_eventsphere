# Project status

Updated **27 November 2026**. Scaffold version **0.1.0**.

## Implemented

- Private npm-workspace monorepo: React/TypeScript/Vite web package and three
  separately packaged Fastify/TypeScript backend services.
- Local liveness endpoints, common error envelopes, request UUIDs, safe default
  logging, loopback listeners and signal shutdown handling.
- Diagnostic page with bounded health requests, honest failure states and manual
  refresh; Vite proxies all three local routes.
- Separate local-listener and self-contained Lambda builds per service.
- Root commands, reproducible lockfile, lint/format/types, OpenAPI validation,
  technical foundation tests and HTTP/adapter smoke tools.
- Architecture, infrastructure direction, requirements and test-area notes.

## Verification actually completed

- `npm ci`: passed; final install reports zero known vulnerabilities.
- `npm run check`: passed after final dependency update. Includes lint/format,
  four package type checks/builds, valid three-path OpenAPI, three foundation tests
  and 12 local API Gateway v1/v2 adapter invocations in isolated bundles.
- `npm run dev`: all four processes started; direct HTTP smoke passed for all
  services. Frontend HTML, transformed React module and three Vite proxy requests
  passed via HTTP. Ctrl+C stopped the group and all four ports closed.
- Independent service build commands passed. Built listeners passed smoke;
  stopping only Ticketing made smoke return 1 while the other two passed.
- Git status/ignore review: no commits or staged files; dependencies, artifacts,
  cache and private environments excluded. The original prompt is preserved.

Browser/visual verification was **not performed**: browser inventory was empty
and opening the in-app browser returned unavailable. HTTP checks do not establish
rendered layout, refresh-button behaviour or browser fetch execution.
See [the completion report](INITIALISATION_REPORT.md) for evidence and limits.

## Pending and open decisions

Business workflows, authentication/roles/ownership, persistence, concurrency,
asynchronous issuance, duplicates, entry validation, resilience/restore,
observability, business test coverage, three load levels, IaC and AWS evidence
remain unimplemented. LocalStack/SAM is not configured or tested. CI/CD remains
open between GitHub Actions and CodeBuild/CodePipeline. Public API/stack topology
and queue ownership remain open.

Next: obtain the missing assignment brief/backup, confirm the rubric and intended
**29 January 2027** submission date, then define and implement the first Catalogue
event/publication slice with explicit ownership and API acceptance checks.
No AWS account inspection, deployment or teardown occurred.
