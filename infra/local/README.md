# Local EventSphere Terraform root

This isolated root owns 53 resources: Catalogue/Reservation baseline (28) plus
24 issuance resources and one Ticketing entry table. Three service HTTP Lambdas and a Reservation publisher
use Node 24/x86_64. Catalogue has its event table/index, Reservation owns capacity
and confirmation/pending GSI, Ticketing owns ticket sets and the immutable entry ledger. Stage C source also declares Reservation's attendee-by-created GSI for schema parity; the local history HTTP route remains absent and this preparation does not deploy a local update. One source SQS queue,
DLQ, mapping and Scheduler group/schedule/role complete the local flow.
See [issuance design and recovery](../../docs/ticket-issuance.md) for IAM and limits.

Use only the existing localstack-aws, gateway loopback 4566/external 4510-4559.
Preserve all other bindings, mounts, networks and persistence settings; leave
localstack-manual untouched. Do not restart/recreate containers. Separate AWS
state/resources are never accessed by this wrapper.

## Repository-root workflow

Use Node 26.13.1/npm 12.2.3, Terraform >=1.16.3 <2 and locked AWS provider 6.74.0.

```powershell
npm ci
npm run check
npm run package:lambda
npm run check:localstack
npm run local:infra -- init
npm run local:infra -- fmt
npm run local:infra -- validate
npm run local:infra -- plan
# Review exact actions before applying the saved local plan:
npm run local:infra -- apply
npm run local:infra -- seed
npm run local:infra -- seed:reservation
npm run local:infra -- smoke
npm run local:infra -- smoke:events
npm run local:infra -- smoke:reservation
npm run local:infra -- smoke:ticketing
npm run local:infra -- test:reservation
npm run local:infra -- test:ticketing
npm run local:infra -- test:entry
npm run local:infra -- test:management
npm run local:infra -- dev:web
# Another terminal while Vite runs:
npm run local:infra -- smoke:proxy
# Stop Vite with Ctrl+C, then:
npm run local:infra -- plan
```

Run infrastructure tests serially; they temporarily pause/restore owned schedule
or mapping only. Synthetic random IDs and exact cleanup evidence are in ignored
.local/terraform. Tests refuse foreign backlog; never purge queues or scan tables.
Catalogue mocks/trusted principals are confined to host tests, with real DynamoDB
transactions. Deployed smoke separately proves actual service-to-service HTTP.
Ticket tests use the actual publisher, queue, consumer, table and Scheduler.

Ordinary seeds preserve consumed counters/publication progress; they never write
Ticketing data or reset reservations. Native dev checks all three health services.
Gateway-backed dev:web discovers the current API/stage and enables only
Catalogue/Reservation diagnostics. Ticketing remains explicitly disabled there,
even though its deployed health can be checked separately. Local protected booking
and ticket lookup remain unavailable; no fake Cognito bypass is introduced.

## Guards, state and removal

The wrapper fixes local backend/default workspace, dummy credentials/us-east-1 and
all eight provider endpoints to 127.0.0.1:4566. It strips inherited credentials,
profiles, endpoints, application/Vite settings and Terraform overrides. SDK queue
URLs are validated separately from host versus Lambda endpoint aliases. The
closed 53-address/name set checks unowned conflicts, including tables, Lambdas,
roles/logs, queue names, mapping consumers and Scheduler group/schedule.

Plans bind all four artifact ZIPs, HCL and provider lock to a saved fingerprint and
plan hash. No arbitrary resource/function/payload passthrough exists. Normal plans
reject destructive changes except the established create-before-destroy REST
snapshot replacement on the same API; the trigger includes all three integrations.
Unexpected missing baseline resources require explicit recovery authority and a
reviewed plan; persistence-disabled emulator state is not a backup.

Preserve infra/local/terraform.tfstate, backup, provider lock/cache, controlled
.local/terraform config and artifacts while running. Final verification should
show 53 no-op actions when all currently declared resources are deployed. Phase 6 recovery preserved the original 28-resource state
before refreshing and reconstructing the absent baseline; seeds did not restore
prior edits. See current project status for actual results.

```powershell
npm run local:infra -- publisher:run
npm run local:infra -- publication:inspect res_<64-lowercase-hex>
# Deliberate valid exact-ID requeue only:
npm run local:infra -- publication:requeue res_<64-lowercase-hex>
```

Destruction is a separate explicit operation, never routine verification. After
reviewing the intended data loss, use destroy-plan then destroy. Absence checks
cover the API, four functions/roles/logs, Scheduler role/group/schedule, mapping,
queues and five tables; dependent inline policies/permissions vanish with parents.
DynamoDB/queue absence requires structured not-found responses, not arbitrary 400s.
No backup-restore, AWS enforcement, production-scale or staff-entry claim follows
from LocalStack success.

Phase 7B extends the existing Catalogue table with organiser-by-start using
organiserId/listingKey and grants same-service writes. Protected organiser
routes remain unavailable locally. Host tests use explicit synthetic principals
and HTTP fixture servers, pause/restore only the owned schedule and clean exact
random keys. No new local business service/table is required. See
[organiser management](../../docs/organiser-management.md).
