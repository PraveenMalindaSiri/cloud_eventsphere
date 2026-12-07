# Architecture

## Stage D UI, signup and QR (offline)

The cream/green navigation bar is sticky; long account guidance stays in normal
flow. Owned cards distinguish scheduled start and creation with explicit browser
timezone and exact UTC hover text. `/register` uses regional public Cognito
signup/confirmation/resend; its immutable initial attendee/organiser choice is
enforced by the existing post-confirmation support Lambda. Hosted OIDC sign-in
and verified group/owner checks remain authoritative. See [registration](attendee-registration.md).

Each fetched individual ticket has a locally encoded identifier-only QR. The
staff-only camera decoder fills the existing manual form, stops media and never
admits automatically. Explicit validation retains Ticketing's atomic entry and
uncertain-operation key. See [QR and entry](ticket-entry.md). No service/table/API
was added: five functions, five tables, 91 AWS addresses and 53 local addresses.
Stage D has no cloud, email or physical camera acceptance yet.

## Phase 8A Stage C pages and history

See [booking history](booking-history.md) for the shared session/router, dedicated organiser/history pages and exact Reservation-owned GSI Query. The existing five-service/table boundaries remain; source declares 91 AWS addresses and 53 local addresses. Stage C passed hosted acceptance and its separately approved exact teardown; no AWS pilot remains. Zero-resource/zero-output state retains its lineage/history, and LocalStack support/state is preserved. A new deployment requires fresh exact approval.

## AWS frontend hosting

The AWS root now declares a private S3 REST origin behind CloudFront OAC, with a
second HTTPS API origin using the regional REST API hostname and `/pilot` origin
path. Browser API paths remain relative; backend service clients keep regional
Gateway URLs. API caching is disabled and viewer Host is excluded from forwarding.
A static-only function rewrites exact GET/HEAD `/auth/callback`, `/organiser` and
`/my-bookings` and `/register` to the shell, with no slash variants. Cognito accepts both validated CloudFront and localhost callback/logout
pairs. The distribution depends on the independent REST API resource, avoiding a
client/Lambda/stage cycle. See [hosting workflow](frontend-hosting.md) for source
fingerprints, build isolation, publication journals and separate exact teardown.
Phase 8A Stage B applied and accepted the reviewed stack. Its separately approved
teardown subsequently removed the three frontend objects and all 91 resources;
state/history and accepted HTTP/protocol/operator browser evidence remain. No
pilot remained deployed at that historical stopping point. Stage C subsequently
used a fresh approved plan and validated outputs for its accepted deployment, which
was also removed through a separately approved exact teardown.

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
Ticketing now consumes confirmation events into its exclusive ticket-set table;
AWS-only own-ticket retrieval uses its independent Cognito verifier. Reservation now implements public advisory
availability and a private atomic domain core; see current project status for
actual deployment/recovery evidence.

## Catalogue ownership and access

| Service     | Exclusive responsibility                                                              |
| ----------- | ------------------------------------------------------------------------------------- |
| Catalogue   | Event metadata, organiser identifiers and publication state; public reads implemented |
| Reservation | Authoritative capacity/reservations; atomic private domain core implemented           |
| Ticketing   | Durable asynchronous ticket sets and atomic individual staff entry                    |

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

## AWS deployment design and history

The separate AWS root/state defines Cognito, a regional REST gateway, five Node 24
functions, five exclusive on-demand tables, SQS/DLQ, Scheduler, scoped IAM and logs.
The fifth function is attendee-registration support, not another business API.
Current source declares 91 AWS resources, including ten hosting resources. The
Phase 8A deployment and separately approved teardown are complete; retained AWS
state owns zero resources with unchanged lineage and advanced serial.
Historical combined Phase 7C acceptance and its separately approved teardown
completed, leaving zero-resource state at that earlier stopping point.
Phase 6 applied the exact approved 59-creation plan and verified real automatic
issuance and owner/role/token controls, then removed all 59 resources after exact
teardown approval. That historical teardown left zero owned resources. The Phase 5 35-resource pilot was removed after its
own approval. All functions share unreserved account concurrency without dedicated
reservations/caps. When deployed, CloudFront hosts the frontend and proxies the three APIs on
the same HTTPS origin; Vite remains the optional localhost development proxy.
Code-flow PKCE uses a public Cognito client and sessionStorage. Reservation verifies
access signature/issuer/expiry/token use/client and attendee group; verified sub
alone supplies identity. Gateway methods forward requests with no Cognito authorizer.
AWS-only POST confirmation and GET own lookup reuse the unchanged domain transaction;
public DTOs omit owner/fingerprint. Uncertain UI attempts retain their key/body.
See [the AWS guide](aws-pilot.md) for approval boundaries and live verification gaps.

Cloud frontend hosting is implemented; distributed compensation remains later work.
Single-use entry, queue ownership and the versioned contract are
implemented and verified; API/event contracts
must mediate integration, never sibling table access. Atomic reservation races
and idempotency already have domain/DB evidence; cancellation/compensation remains separate from the tested ticket-delay recovery.
Public reads do not implement organiser roles/record ownership.
CI/CD choice/release automation, performance, metrics/alerts,
availability and representative backup/restore remain open. No local health or
emulator result establishes those requirements.

## Reservation boundary and consistency

The selected-event detail also calls Reservation through Vite/REST. Reservation
checks Catalogue detail via its independently deployed HTTP API, never a sibling
import/table read, then strongly reads its own inventory. Public advisory counters
are not a hold or booking guarantee. Failures do not hide the event description.

Reservation owns two on-demand tables: eventId-keyed capacity and full SHA256
attendee/key-derived reservationId records. Confirmation takes a trusted attendee
principal from the AWS Cognito access-token adapter (local mode keeps it private);
synthetic principals exist only in tests.
Strong replay lookup/fingerprint checks precede new work. One transaction combines
open/sufficient inventory decrement with absent-record insertion. Ambiguous failures
are reconciled through strong reads, bounded retries and reuse of the same key;
no blind add-back/delete compensation. Own lookup checks subject. Durable record
idempotency is independent of a transaction token retention window.

In local mode only availability and liveness are public. The local read role gets
capacity GetItem and scoped logs only. The separate AWS role has underlying item
permissions for booking. Real Cognito access-token confirmation/replay, owner
lookup, token denial and exact stored-row/no-partial-write checks passed in AWS;
see current status for manual role/UI results and limits. Atomic failure leaves no
partial decrement/record; it does not implement cancellation or distributed compensation.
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

## Asynchronous issuance

[Ticket issuance](ticket-issuance.md) documents the transactional pending marker,
sparse GSI, bounded Reservation publisher, standard SQS/DLQ, independent Ticketing
conditional item and Scheduler execution. Both Terraform roots now include these
resources. Current scopes are 53 local resources/four artifacts and 91 AWS
resources/five artifacts; the historical Phase 6 scopes were 52 local and 59 AWS.
Phase 6 Stage B also deployed the 59-resource AWS root and verified real Cognito
lookup, automatic scheduled issuance, duplicate durability and bounded mapping
recovery. Operator pending/ready/reload checks passed. The separately approved
59-deletion teardown completed; state/history remain as historical evidence.
Phase 8A uses fresh owned outputs for its approved hosted frontend; no deleted
Phase 6/7 identity or Gateway ID is reused.

## Phase 7A entry ownership

Ticketing now owns ticket sets and an immutable ticket-keyed entry table. A single
DynamoDB transaction updates only the selected nested ticket and conditionally
inserts its acceptance. Reservation data/capacity are untouched. Verified groups
are evaluated per operation; attendee retrieval retains ownership enforcement.
See [entry storage, retry semantics and boundaries](ticket-entry.md). AWS POST
routing, exact table grants and live staff validation passed combined Phase 7C
acceptance before the approved teardown; current deployment is absent.

## Phase 7B organiser boundary

Catalogue owns draft metadata/version and publication; Reservation owns immutable
capacity owner bindings/configuration versions and arithmetic changes preserving
concurrent bookings. An organiser-by-start GSI uses the existing listingKey.
Initial capacity uses protected Catalogue owned detail; publish reads protected
Reservation capacity without recursion. Readiness is a point-in-time check, not a
distributed transaction. Public DTOs, seed owners, issuance and entry guarantees
remain compatible. See [organiser management](organiser-management.md).

## Attendee registration support

The dedicated attendee-registration support function runs only as the owned
Cognito post-confirmation trigger, adds the fixed attendee group after verified
signup and ignores password-reset membership changes. It is not a fourth business
API and accesses no application tables. Exact pool/account invoke permission and
pool-scoped group-add IAM provide the trusted target boundary without a circular
function/pool environment dependency. See [registration design/recovery](attendee-registration.md).
