# Project status

Updated **1 December 2026**. **Phase 4 local implementation and verification
complete, ready for review.** Rendered availability interactions remain manual.

## Recovery and retained deployment

Initial inspection found a different running localstack-aws container and empty
REST/Lambda/DynamoDB/log listings despite retained 16-resource Catalogue state.
The old table returned ResourceNotFoundException. The user explicitly approved
reconciliation and reconstruction of only that owned baseline plus Reservation.
Original state and backup were preserved unchanged as ignored phase evidence.

Applied the refreshed/reviewed **28 additions, 0 changes, 0 destroys**.
The previous gateway was already absent; a new API **ni0oo3l3l9**, stage local,
was created. No snapshot replacement was needed in this recovery. Eight committed
Catalogue fixtures were reconstructed, not prior data edits. This is not a tested
backup restore. Six Reservation inventory rows were inserted; second seeds left
Catalogue 8/Reservation 6 unchanged, without conflicts.

The 28-resource stack, 14 main fixture rows and infra/local/terraform.tfstate are
retained. Both eventsphere-local-catalogue and eventsphere-local-reservation use
nodejs24.x/x86_64,256 MiB/10 seconds, independent handler-only bundles/roles, scoped
policies and three-day log groups. Ticketing remains undeployed.
Runtime IAM: Catalogue GetItem(table)/Query(index); Reservation GetItem(capacity)
only; separate logging. No deployed reservation-table/write permissions.

## Actual verification

- Clean npm ci passed; zero audit vulnerabilities. Reservation SDK client and
  document client 3.1182.0 match Catalogue. One lockfile/strict pinned esbuild
  approval retained; dev Node 26.13.1/npm 12.2.3, backend Node 24.
- Offline checks cover six OpenAPI paths, 65 tests, four type checks/builds and
  12 isolated adapter invocations. Permanent guarded DB integration is separate.
- Reconstructed Catalogue regression: six published events across four limit-2
  pages, detail/privacy, invalid 400, missing/draft 404, direct Lambda and health.
- Real deployed Reservation REST/direct Lambda: public capacity for all six events,
  valid zero, invalid UUID 400, missing/draft equivalent 404, no private fields.
  It consumed the actual Catalogue gateway and read its own DynamoDB table.
- Real DynamoDB domain integration: three final-place races each produced one
  confirmation/remaining 0; four identical concurrent requests and sequential
  replay produced one record/decrement (5→3); different payload conflicted;
  two attendees sharing key text produced two records (2→0). Consumed reseed
  kept 1/3; insufficient quantity left no record or partial decrement.
  Catalogue was a labelled injected test double in these DB tests.
- All 6 temporary inventory IDs and 11 reservation keys verified absent. Independent
  reads confirmed all 14 main Catalogue/inventory rows unchanged after tests.
- Both real service paths passed Vite proxy smoke. Served HTML/modules and actual
  bundled frontend clients passed, including zero capacity and scoped health
  states available/available/disabled with zero Ticketing requests.
- Native Reservation independently read real Catalogue HTTP/inventory on loopback

3302. Port 3002 returned EACCES even without a listener; no system change was made.

- Lambda runtime logs confirmed both Reservation dependency hosts use
  localhost.localstack.cloud:4566. Selected active-container identity/image/start/
  mounts/network/bindings matched before/after. localstack-manual untouched.
- Final Terraform plan has 28 no-op actions; current completion report records
  package checksums/check logs and review ZIP. Task listeners were stopped.

## Boundaries and remaining requirements

Only public advisory availability is deployed. Private confirmation/own lookup
requires a trusted attendee principal and is tested through domain/local DB paths;
no public booking route, fake identity/header trust or Lambda test dispatch.
Test principals are not HTTP authentication proof.

Cognito/authenticated booking/UI and write IAM, tickets/entry, queues/external API,
distributed compensation, metrics/load/500-user scale, backup restore, TLS/frontend
AWS hosting, CI/CD and real AWS remain pending. IAM denial was not exercised.

No browser surface was available; detail availability/Back/retry/responsive/keyboard
interaction checks remain the manual checklist in local/README.md. HTTP/module
tests do not prove rendered behaviour. Earlier event browsing was user-reported.

Source brief remains absent; intended 29 January 2027 submission needs official
verification. Handoffs/reports/logs/state/exports stay ignored. No staging,
commits, pushes, emulator restart/recreation or configuration changes by this task.
