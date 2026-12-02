# Project status

Updated **2 December 2026**. **Phase 5 deployed, tested and torn down after exact
user approval. No pilot AWS resources remain running.** All 35 reviewed resources
were destroyed; the preserved AWS Terraform state owns zero resources.

## Approved teardown and current state

The exact private target, saved destroy-plan hash and current artifact/HCL/target
fingerprint matched the user-approved 35-deletion plan. STS matched before the
guarded destroy. Terraform reported **35 destroyed, 0 added, 0 changed**.

The owned API, two Lambdas, three tables, Cognito pool/domain, two application
roles and log groups were verified absent. Their child API resources, Cognito
client/groups/synthetic users and application data were removed with the approved
parents. Terraform owns **zero resources**; state, backup, lineage and a private
populated before-teardown snapshot remain preserved. This was resource teardown,
not state deletion or a backup/restore demonstration.

LocalStack identity/configuration, local state/backup/provider lock, source
infrastructure and Lambda artifacts are unchanged. The same existing admin
principal still passes STS with the unchanged project credential/config files.
No admin identity, access key or unrelated AWS resource was modified. The
teardown approval was consumed; no deployment approval remains active.

To run the AWS pilot again, generate and review a fresh plan and obtain approval
before applying, then reseed/recreate synthetic users. Prior binary plans are
retained records, not reusable approvals. Frontend AWS mode needs that new
deployment; no task-owned local frontend listener is running.

## Historical AWS pilot deployment and verification

The exact private target, approved saved-plan hash and current artifact/HCL
fingerprint matched before approval-file creation and guarded apply. Terraform
applied **35 additions, 0 changes, 0 destroys**. The separate AWS root/state owned
two Node 24/x86_64, 256 MiB Lambdas, regional REST gateway, three exclusive tables,
scoped IAM/logging, Cognito LITE/classic public client/domain and three groups.
Both functions were Active and used **unreserved concurrency (-1)**, sharing the
account pool without per-function reservations/caps. No frontend cloud hosting
or Ticketing infrastructure was added. Personal operator configuration stays private.

Eight Catalogue fixtures and six inventory rows were inserted. Four synthetic
users were admin-created with invitations suppressed and passwords supplied only
through the ignored private input. Reseeding reported Catalogue 8 unchanged and
inventory 6 unchanged, preserving the consumed counters; no data reset/restore.

- Real gateway and Vite proxy health/browsing/future availability passed. Six
  published events, draft privacy, bad-ID validation and sold-out zero were checked.
- Operator-assisted real Hosted UI sessions and browser requests passed: attendee
  A confirmation/replay/own lookup 200, changed request/key conflict 409, caller
  identity injection 400, missing/invalid/ID tokens 401. Another attendee received
  404; organiser and venue-staff received 403 for booking and lookup.
- Exact strong DynamoDB reads confirmed the one-place helper booking, capacity
  **4 -> 3**, and absence of the failed insufficient-capacity reservation. Replay
  caused no second decrement; the insufficient request caused no partial write.
  These were real AWS transactions, not a test-store result. Other manual UI
  bookings were preserved during testing and removed only by the approved teardown;
  this was not a load or race campaign.
- Owned CloudWatch samples had generated request IDs/routes/statuses and Node 24
  startup records, without detected bearer/JWT/credential/code-shaped values.
  This is a bounded sample, not a guarantee about all future logs.
- Full offline check passed **79 tests**, lint/format, four type checks/builds,
  eight OpenAPI paths and 12 isolated v1/v2 adapter invocations. A guarded
  post-deployment plan had **35 no-op actions**. Local read-only readiness passed.

Live browser automation was unavailable. Operator-assisted browser result files
contain only statuses/public IDs; no passwords or tokens were collected. Operator-confirmed
main-app Reserve/Retrieve/logout outcomes, exact deployment/teardown plan hashes
and clean source exports are in ignored phase completion evidence. State and
evidence remain retained; synthetic cloud users/data were removed only after
explicit approval of the exact teardown plan.

## Historical Stage A preparation

Stage A prepared the isolated root, explicit local/AWS configuration, exact-pool/
client access-token verification, AWS-only protected endpoints and PKCE/session/
stable-attempt UI. Its initial private-input blocker was resolved by the operator;
read-only planning and quota/domain review followed. The account quota could not
reserve 5 for each function, so the user approved -1, a fresh plan and then that
exact saved plan's deployment. Local mode still has no protected booking routes,
identity fallback or sibling data access; the atomic domain algorithm is unchanged.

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

Local mode exposes only public advisory availability and liveness. AWS implements protected confirmation/own lookup using verified attendee identity;
offline tests and actual live evidence are distinguished above. No fake
identity/header trust or Lambda test dispatch exists.

Tickets/entry, queues/external API, organiser management, distributed compensation,
metrics/load/500-user scale, representative backup restore, AWS frontend hosting
and CI/CD remain pending. Live IAM denial was not deliberately induced.

Earlier local visual interactions were manual; this AWS phase uses the operator's
browser. See phase completion for exact reported UI outcomes. A general responsive,
keyboard and accessibility audit remains outside this bounded pilot verification.

Source brief remains absent; intended 29 January 2027 submission needs official
verification. Handoffs/reports/logs/state/exports stay ignored. No staging,
commits, pushes, emulator restart/recreation or configuration changes by this task.
