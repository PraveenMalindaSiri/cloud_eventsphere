# Project status

Updated **2 December 2026**. **Phase 5 Stage A prepared; AWS plan blocked by
missing private operator configuration. Stage B not started.**

## Stage A preparation

Implemented separate `infra/aws` (35 declared resources, its own locked provider
6.74.0/state), guarded target/profile/STS/plan commands, explicit local/AWS SDK and
HTTPS Catalogue configuration, backend Cognito access-token/group verification,
AWS-only confirmation/own lookup and code-flow PKCE/session/booking UI. Existing
transaction/idempotency logic and local GET-only protection remain unchanged.
See [AWS pilot operations](aws-pilot.md) for exact local files and approval steps.

AWS account/region/prefix and credentials were not supplied. A plan command
stopped on missing `.local/aws/target.json` before STS. No authenticated AWS plan,
apply, seed, synthetic-user creation, browser login/booking or teardown occurred.
No resources were created. The 35-resource inventory is static, not a provider
plan. Live Cognito/IAM/HTTPS proxy and rendered UI checks remain Stage B work.

`npm ci` passed with zero audit vulnerabilities. Full `npm run check` passed:
79 tests (14 pilot tests plus all 65 existing regressions), eight OpenAPI paths,
lint/format, four type checks/builds and 12 isolated Lambda adapter invocations.
Generated signing keys/JWKS stay in memory; no live Cognito requests occur in
offline checks. Tests cover exact AWS/local configuration, token rejection,
attendee/owner HTTP checks, replay/conflict, PKCE/callback de-duplication and stable
uncertain requests. The HTTP/domain test uses a labelled test store, not real AWS.

Terraform AWS init/format/validate passed with the existing provider version;
local HCL format passed without applying. Both independent Lambda ZIPs were
packaged/verified. Vite served HTML and new modules (200), denied an ignored
harmless private-file marker (403), then was stopped and the marker removed.
This establishes module serving/private-file denial, not rendered browser login.
The source ZIP includes both roots/locks, auth implementation/tests and safe
templates; private configuration, phases, state/plans and deployment ZIPs are excluded.

## Current LocalStack observation

Before Stage A edits, the active container identity/start differed again from the
Phase 4 instance. All 14 exact fixture reads returned ResourceNotFoundException
(owned tables absent) despite retained 28-resource local state. This task did not
reconstruct/seed/apply anything locally. The state and backup were preserved;
the historical Phase 4 verification below does not establish current availability.
Source now sets `DEPLOYMENT_ENV=local` explicitly for a future authorised local
deployment; no local runtime or container configuration was modified. Final
read-only comparison matched container identity/image/start/mounts/networks/bindings,
local state/backup/provider-lock hashes and all 14 exact read outcomes.
Read-only `check:localstack` passed: version 2026.11.2, Pro, persistence disabled,
REST/Lambda/DynamoDB/Logs listings empty, service access and Node 24 runtime metadata
available. No deployed execution/business smoke is claimed for this empty instance;
the task did not probe Cognito entitlement or attempt local recovery.

## Historical Phase 4 recovery and retained state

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

At Phase 4 completion the 28-resource stack, 14 main fixture rows and local state
were retained. Both eventsphere-local-catalogue and eventsphere-local-reservation used
nodejs24.x/x86_64,256 MiB/10 seconds, independent handler-only bundles/roles, scoped
policies and three-day log groups. Ticketing remains undeployed.
Runtime IAM: Catalogue GetItem(table)/Query(index); Reservation GetItem(capacity)
only; separate logging. No deployed reservation-table/write permissions.

## Historical Phase 4 verification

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

Local mode exposes only public advisory availability and liveness. AWS source
prepares protected confirmation/own lookup using a verified attendee principal;
offline signed-JWT/HTTP tests are not live Cognito authentication proof. No fake
identity/header trust or Lambda test dispatch exists.

Cognito/authenticated booking/UI and write IAM need live Stage B verification; tickets/entry, queues/external API,
distributed compensation, metrics/load/500-user scale, backup restore, TLS/frontend
AWS frontend hosting, CI/CD and real AWS deployment remain pending. Live IAM denial was not exercised.

No browser surface was available; detail availability/Back/retry/responsive/keyboard
interaction checks remain the manual checklist in local/README.md. HTTP/module
tests do not prove rendered behaviour. Earlier event browsing was user-reported.

Source brief remains absent; intended 29 January 2027 submission needs official
verification. Handoffs/reports/logs/state/exports stay ignored. No staging,
commits, pushes, emulator restart/recreation or configuration changes by this task.
