# Reliable ticket issuance

Phase 6 implements the flow below and verifies it locally and in the approved
AWS Stage B pilot. Real Cognito ticket lookup, automatic scheduling, duplicate
recovery and operator UI checks passed. All 59 AWS resources were then destroyed
after exact teardown approval; retained state owns zero resources. See [current results](PROJECT_STATUS.md).

```mermaid
flowchart LR
  Attendee --> Reservation
  Reservation -->|atomic decrement plus confirmed PENDING row| ReservationTables[(Reservation tables)]
  Scheduler -->|once per minute| Publisher[Reservation publisher]
  Publisher -->|query sparse GSI, strongly reread| ReservationTables
  Publisher -->|stable ReservationConfirmed v1| SQS
  Publisher -->|conditional SENT after send| ReservationTables
  SQS -->|partial batch response| Ticketing
  Ticketing -->|conditional insert / strong reconciliation| Tickets[(Ticketing ticket sets)]
  SQS -->|five receives without success| DLQ
  Attendee -->|Cognito attendee own GET| Ticketing
```

The pending marker commits inside the existing two-item Reservation transaction.
No send-after-commit gap can lose work silently. Matching booking replay keeps the
original timestamp/ID and never resets SENT. Legacy records without markers remain
readable, but no scan/backfill or automatic legacy migration is provided. Report
real legacy bookings for separately reviewed exact-ID migration.

The independent [event contract](../contracts/events/README.md) specifies stable
identity, canonical facts and an 8 KiB limit. Ticketing imports no Reservation
implementation and neither runtime reads the other service's tables. One
reservation-keyed ticket item contains quantity individual opaque IDs, sequences,
owner/source facts, fingerprint and issue time. Conditional insertion plus strong
reads reconcile concurrent or ambiguous writes. Identical redelivery returns the
original tickets; conflicting facts fail without overwriting them. Delivery is
at least once, not exactly once. Different reservations need no ordering.

Phase 7A extends the owned ticket set with per-ticket issued/used state and a
separate atomic entry ledger. Legacy unused entries stay readable and redelivery
preserves used status/ledger. See [staff entry](ticket-entry.md).

## Bounds and permissions

Publisher queries at most five pending keys per invocation, strongly rereads and
validates each, sends only to its configured queue, then conditionally marks SENT.
A stale index candidate or competing publisher is safe. Send/mark uncertainty can
produce duplicates. Transport failures remain PENDING; invalid stored business
data becomes BLOCKED with INVALID_CONFIRMATION, retains its original fields and
leaves the sparse index. Logs contain safe IDs/outcomes rather than subjects or
message bodies. No leases or second outbox/processed-message table are needed.

SDK attempts are bounded, publisher operations have 1.5-second limits, whole work
has a 10-second deadline and both worker Lambdas have 15-second timeouts. The
one-minute schedule is flexible-window OFF, maximum event age 60 seconds and one
retry. Persisted PENDING state survives missed invocations. Five per minute is a
pilot backlog limit; repeatedly unavailable oldest rows can delay later work.
Production alternatives include measured partitioning/stream-based publication
and queue/backlog alarms; none are introduced here.

| Identity         | Runtime grants                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Catalogue        | Own metadata writes/reads, published/organiser index Query, own logs                                                      |
| Reservation HTTP | Get/Update capacity, Get/Put reservations; own logs                                                                       |
| Publisher        | Query pending GSI, Get/Update reservation records, SendMessage exact queue, own logs                                      |
| Ticketing        | Get/Put/Update own ticket sets; Get/Put own entry records, Receive/Delete/GetQueueAttributes exact source queue, own logs |
| Scheduler        | Invoke publisher only; trust restricted to source account and owned schedule **group** ARN                                |

Deployment/seed/repair permissions stay with the operator. Scheduler's trust uses
the group ARN as required by [AWS confused-deputy guidance](https://docs.aws.amazon.com/scheduler/latest/UserGuide/cross-service-confused-deputy-prevention.html).
The standard source queue retains four days, DLQ fourteen days, SSE-SQS, redrive
count five and DLQ allowance restricted to the one source. Mapping uses batch five,
window zero, ReportBatchItemFailures and maximum concurrency two, with no provisioned
pollers. Visibility is 90 seconds for a 15-second consumer, following
[Lambda SQS configuration guidance](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html).
All five functions use unreserved concurrency (-1), sharing the account pool;
this is not a per-function cap. Scheduled empty invokes and empty queue polling
can consume usage; there is no zero-idle or maximum-bill promise.

## Recovery commands

AWS commands require a fresh approved deployment, current authorisation and validated outputs. The wrapper accepts no
arbitrary function, table, queue, payload or event.

```powershell
npm run aws:infra -- publisher:run
npm run aws:infra -- publication:inspect res_<64-lowercase-hex>
# Explicitly requeue one valid SENT/BLOCKED confirmation only when intended:
npm run aws:infra -- publication:requeue res_<64-lowercase-hex>
# Only against the approved owned AWS deployment.
```

Inspect prints only state/diagnostic and validity. Requeue strongly validates the
stored row and conditionally changes only publication metadata. It never repairs
business facts or restores capacity. Invalid BLOCKED rows require separate review
of that exact ID and authoritative original confirmation facts before any repair;
do not invent an owner, quantity, time or fingerprint. Then inspect/requeue the
validated row explicitly. A valid SENT requeue is for deliberate recovery and may
redeliver the same event; identical existing tickets retain their IDs.

For a DLQ item, inspect only its recorded safe message/reservation/event identifiers
and reason in bounded owned logs. Review exact committed source facts and fix the
consumer/cause before any separately authorised exact-message redrive. Do not purge,
blindly redrive a shared queue, manufacture a booking event or increase capacity
because tickets are delayed. This phase provides no arbitrary DLQ replay command.

## API, UI and diagnostics

AWS-only GET `/api/v1/ticketing/reservations/{reservationId}/tickets` independently
verifies the configured Cognito pool/client access token and attendee group.
Missing/invalid/ID tokens are 401, non-attendees 403, missing/foreign sets 404 and
controlled dependency failure 503. Public DTOs exclude owner/fingerprint/publication
fields; responses use no-store and generated request IDs. Health is public and
network-free. HTTP request bodies containing Records never select the SQS path.
All protected routes require verified principals; no runtime mode supplies a fake identity.

After confirmation or own reservation lookup, Check tickets retains the reservation
ID and supports manual retries. A 404 says unavailable/possibly processing or
inaccessible; it cannot distinguish these causes. Success displays individual IDs
and a Tickets ready in-app notification. Booking idempotency keys are unchanged.
Individual QR, staff camera/manual entry and private S3/CloudFront hosting are implemented; PDF and external ticket notifications are not.

`VITE_HEALTH_SERVICES` explicitly selects comma-separated service IDs. AWS web selects all three; offline preview renders no live diagnostics. Disabled checks make no requests;
enabled service errors remain visible. Only the explicit health-service selection remains.

## Reproducible checks and limitations

`npm run check` stays Docker/AWS-free and includes contract, real signed-JWT,
idempotency/partial-batch, browser client and export checks. `package:lambda` creates
five handler-only artifacts; isolated verification checks all five and excludes
publisher/SQS code from the Reservation HTTP artifact.

The former emulator queue/database runner is retired. Offline injected-store/SDK/partial-batch cases remain; actual publisher/Scheduler/SQS/mapping/database dispatch and bounded recovery require a fresh authorised AWS acceptance session. See [integration coverage](../tests/integration/README.md), [AWS operations](aws-pilot.md) and [current status](PROJECT_STATUS.md). Stage D acceptance/approved removal is historical, not validation of newly changed bundles.
