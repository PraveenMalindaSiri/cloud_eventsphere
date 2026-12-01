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
```

The current public flow lists published event DTOs, paginates and opens details.
Health/version diagnostics are secondary and independent of database liveness.
Reservation/Ticketing expose only native health and remain undeployed.

## Catalogue ownership and access

| Service     | Exclusive responsibility                                                              |
| ----------- | ------------------------------------------------------------------------------------- |
| Catalogue   | Event metadata, organiser identifiers and publication state; public reads implemented |
| Reservation | Future authoritative capacity/reservations                                            |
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
reads and Vite proxy passed; final 16-resource plan is unchanged. Empty listing was
verified before initial seeding. Browser visual interactions remain manual.
Injected offline client failure verified safe bounded 503; no live database
outage or IAM denial was tested.

Active localstack-aws retains its configuration/gateway 4566/external 4510–4559;
localstack-manual remains exited. Persistence disabled; no restart recovery tested.
Earlier 14-resource destruction/recreation was infrastructure evidence, not backup
restore. The expanded table/data/state are retained; no Phase 3 destruction.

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
