# Architecture

## Implemented slice

Private npm workspaces in one repository: React/TypeScript/Vite web and independent
Fastify/TypeScript Catalogue, Reservation and Ticketing. Each service owns its app,
dependencies and Node 24-targeted bundle. No shared business platform/internal
imports. Factories open no sockets/cloud clients; entrypoints provide lazy real
dependencies. Development tooling/frontend use Node 26.13.1/npm 12.2.3.

```mermaid
flowchart LR
  Browser[React list and detail] --> Vite[Vite same-origin development proxy]
  Vite --> REST[Local API Gateway REST]
  REST --> Lambda[Catalogue Node 24 Lambda]
  Lambda --> Table[Catalogue DynamoDB table and published index]
  Native[Independent native Catalogue] --> Table
  Seed[Conditional synthetic seed command] --> Table
  Vite --> AvailabilityRoute[Same REST gateway / Reservation GET]
  AvailabilityRoute --> ReservationLambda[Reservation Node 24 Lambda]
  ReservationLambda -->|Catalogue HTTP| REST
  ReservationLambda --> Inventory[Reservation capacity table]
  DomainTest[Guarded trusted-principal domain tests] --> Core[Atomic confirmation core]
  Core --> Inventory
  Core --> Records[Reservation records table]
```

The current public flow lists published event DTOs, paginates and opens details.
Health/version diagnostics are secondary and independent of database liveness.
Ticketing remains native health-only. Reservation now implements public advisory
availability and a private atomic domain core; see current project status for
actual deployment/recovery evidence.

## Catalogue ownership and access

| Service     | Exclusive responsibility                                                              |
| ----------- | ------------------------------------------------------------------------------------- |
| Catalogue   | Event metadata, organiser identifiers and publication state; public reads implemented |
| Reservation | Authoritative capacity/reservations; atomic private domain core implemented           |
| Ticketing   | Future ticket issuance/entry records                                                  |

No sibling service imports Catalogue repositories or accesses its table. No
capacity field or management/authentication shortcut is provided.

On-demand eventsphere-local-catalogue-events uses UUID eventId key. Stored rows
also contain title/description/venue/startsAt, publicationStatus, synthetic
organiserId, createdAt/updatedAt and listingKey. Dates are canonical UTC. GSI
published-by-start uses publicationStatus partition and startsAt#eventId sort.
Query selects published chronologically with stable ties; strongly consistent
GetItem checks publication state. No Scan/full-table load/filter. Public DTOs
have only eventId/title/description/venue/startsAt. Draft and missing IDs share 404.

GSI eventual consistency means new publication/updates can lag; this index is a
small-pilot choice. A single status partition can become hot and is not evidence
of a 500-user production design. Future scale/search changes need measurements.
The bounded opaque cursor carries only a validated published-index continuation
key, not arbitrary expressions/table options. LastEvaluatedKey is preserved even
when the following page is empty. No signing secret is needed for public reads.

The lazy reusable SDK client has explicit local endpoint/dummy credentials/region,
no discovery or fake fallback, maximum two attempts and a 3-second total read deadline.
Host uses loopback 4566; Lambda uses verified localhost.localstack.cloud:4566.
Safe 503 covers configuration/dependency/malformed-storage failures, separate
from genuine internal 500. Generated UUID/no-store conventions remain. Logs exclude
raw URLs, bodies, SDK errors, environment and credentials.

## Deployment and evidence limits

Terraform infra/local retains the original REST/Lambda resources and adds table/
index, separate GetItem(table)/Query(index) policy and Lambda environment.
No write/Scan/admin grant; logging remains separate. Seed is a host-only conditional
writer with no arbitrary targets, no overwrite/reset and bounded index polling.
Fixture rows are not Terraform resources.

Actual local Lambda reads, REST pagination/detail/error checks, independent native
reads and Vite proxy passed; the earlier16-resource plan was unchanged. Empty listing was
verified before initial seeding. Browser visual interactions remain manual.
Injected offline client failure verified safe bounded 503; no live database
outage or IAM denial was tested.

Active localstack-aws retains its configuration/gateway 4566/external 4510–4559;
localstack-manual remains exited. Persistence disabled; no restart recovery tested.
Earlier 14-resource destruction/recreation was infrastructure evidence, not backup
restore. The original phase did not destroy its expanded table/data. Current recovery and
28-resource verification are described in project status.

## Future distributed design

Proposed AWS: S3/CloudFront frontend, Cognito, REST gateway and independent Lambda
services, per-service DynamoDB, SQS/DLQ, scoped IAM and CloudWatch. Real AWS needs a
separate Terraform root/state. API/event contracts must mediate integration,
never sibling table access. Reservation race/idempotency, asynchronous issuance,
single-use entry, compensation and queue ownership remain to be designed/tested.
Public reads do not implement organiser roles/record ownership.
CI/CD choice/release automation, TLS/cloud hosting, performance, metrics/alerts,
availability and representative backup/restore remain open. No local health or
emulator result establishes those requirements.

## Reservation boundary and consistency

The selected-event detail also calls Reservation through Vite/REST. Reservation
checks Catalogue detail via its independently deployed HTTP API, never a sibling
import/table read, then strongly reads its own inventory. Public advisory counters
are not a hold or booking guarantee. Failures do not hide the event description.

Reservation owns two on-demand tables: eventId-keyed capacity and full SHA256
attendee/key-derived reservationId records. Confirmation takes a trusted attendee
principal from a future verified adapter; synthetic principals exist only in tests.
Strong replay lookup/fingerprint checks precede new work. One transaction combines
open/sufficient inventory decrement with absent-record insertion. Ambiguous failures
are reconciled through strong reads, bounded retries and reuse of the same key;
no blind add-back/delete compensation. Own lookup checks subject. Durable record
idempotency is independent of a transaction token retention window.

Only availability and liveness are public. The deployed read role gets capacity
GetItem and scoped logs only; authenticated writes later require underlying item
permissions plus real Cognito/HTTP authorization tests. Atomic failure leaves no
partial decrement/record; it does not implement future distributed ticket recovery.
The permanent local DB test uses actual transactions/random owned IDs and an
injected Catalogue dependency. Deployed availability tests separately exercise real
HTTP consumption. No JavaScript lock, in-memory runtime fallback or public test
endpoint. Gateway diagnostics enable two deployed services and disable Ticketing;
normal native mode retains all three checks.

The active emulator was discovered empty at the next phase. With explicit user
approval, the retained state was refreshed and 28 owned resources created; fixtures
were reconstructed from committed synthetic data. The new API identity is discovered
from outputs. No emulator change or tested backup restore is implied. Real deployed
availability, scoped DB correctness/cleanup and two-service Vite proxy checks passed.
