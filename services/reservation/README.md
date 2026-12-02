# Reservation service

Independent private Fastify/TypeScript service, Node 24 build/API target. Owns
capacity and confirmed reservations exclusively. It consumes Catalogue over HTTP;
it never imports Catalogue internals or reads Catalogue's table. Ticketing remains
independent. See project status for actual deployed verification.

## Public reads and configuration

- GET /api/v1/reservation/health is process liveness, no database/HTTP dependency.
- GET /api/v1/reservation/events/{eventId}/availability checks published/future
  Catalogue detail over the gateway, then strongly reads owned open inventory.
  Returns only eventId/totalCapacity/remainingCapacity. Zero is a successful sold-out
  response. This is advisory information, never a hold or booking guarantee.

Invalid UUID is400; draft/missing/already-started Catalogue events share safe404.
Missing/closed/malformed inventory and dependency/configuration/timeout errors
return safe503 DEPENDENCY_UNAVAILABLE. No-store/generated request UUIDs and
redacted route/status logging apply to all responses. No body/header identity
trust or local booking route. AWS mode adds the protected routes below. Health/bundle checks
initialise no cloud client. No in-memory runtime fallback.

Build independently: `npm run build --workspace @eventsphere/reservation`.
After the stack exists, `npm run local:infra -- dev:reservation` starts the built
listener on 127.0.0.1:3002 with validated outputs. Ctrl+C stops only that listener.
Or copy .env.example to ignored .env and use `npm run dev:reservation` or
`npm start --workspace @eventsphere/reservation`.

Required local configuration:

- DEPLOYMENT_ENV=local
- RESERVATION_CAPACITY_TABLE=eventsphere-local-reservation-capacity
- RESERVATION_TABLE_NAME=eventsphere-local-reservations
- DYNAMODB_ENDPOINT=http://127.0.0.1:4566 for host/native/seed/test
- CATALOGUE_GATEWAY_BASE_URL=http://127.0.0.1:4566/_aws/execute-api/{currentId}/local

Discover the current base with `npm run local:infra -- output`; the native wrapper
does so automatically. Terraform supplies localhost.localstack.cloud:4566 for both
DynamoDB and the Catalogue gateway inside Lambda. Executor loopback is rejected.
Only explicit local hosts/port/path and owned table names are accepted; fixed
us-east-1/dummy test credentials, no credential/endpoint discovery or proxy agent.
The HTTP client refuses redirects, limits responses to 64 KiB, validates the matching
five-field public DTO, and has a 2-second total deadline. Strong DB reads are bounded
to 2.5 seconds; SDK maxAttempts 1. Availability has a 5.5-second overall budget.

## Private trusted-principal domain contract

`createReservationService({store,catalogue,clock})` provides confirm and own methods
for the AWS verified adapter and guarded local domain tests. They are production
domain code, not Lambda diagnostic actions. Only tests provide synthetic principals.
Local mode has no protected HTTP routes. The AWS pilot now has real access-token
confirmation/replay and owner-lookup evidence; see current status for its limits.

`confirm({subject,role:'attendee'}, {eventId,quantity,idempotencyKey})` validates
trusted principal and input before data access. Quantity 1–10; key 8–128 characters,
starting alphanumeric and continuing alphanumeric/underscore/hyphen. Subject is
bounded to 128 safe identifier characters. The canonical lower-case event UUID and
quantity determine SHA256(JSON.stringify([eventId,quantity])). Reservation ID is
`res_` plus the full SHA256(JSON.stringify([subject,idempotencyKey])). No delimiter
ambiguity/truncated digest. The identifier is not an authorization mechanism.

Strongly read the scoped durable record first. Matching owner/fingerprint returns
the original confirmation without another Catalogue call/decrement; different
contents conflict. New work checks real Catalogue publication/start time, validates
inventory, then executes one TransactWriteItems with conditional Update(open,
sufficient remaining, valid bounds) plus conditional Put(absent reservation ID).
There is no process lock, sequential pair of writes, Scan or token-only idempotency.

Every failed/ambiguous transaction is reconciled by strong record read before
retry. A concurrent matching winner is replayed; mismatched reuse conflicts.
Explicit inventory conditional failure plus validated exhausted/closed inventory
is CAPACITY_EXHAUSTED; transient/uncertain outcomes remain retryable unavailable.
At most 3 transaction attempts, 25/50 ms backoff, 1.5-second per transaction and 7-second
overall domain budget. Reuse the same key after uncertainty. Never invent success,
delete a possibly committed record or blindly restore capacity. No transaction
client token is used; durable conditional records protect long-lived retries.

Own lookup validates attendee principal and record owner; another attendee gets the
same NOT_FOUND as an absent record. This domain test boundary does not prove
HTTP authentication. Error codes include BAD_REQUEST, FORBIDDEN, NOT_FOUND,
IDEMPOTENCY_CONFLICT, CAPACITY_EXHAUSTED and DEPENDENCY_UNAVAILABLE.

## Storage, IAM and test commands

On-demand capacity table: UUID eventId, totalCapacity/remainingCapacity integer
0..1000000 with 0 <=remaining <= total, state open/closed, UTC createdAt/updatedAt.
On-demand reservations table: reservationId, attendeeSubject, eventId, quantity,
request fingerprint, confirmed status, createdAt. No GSI/TTL/hold expiry/reset.
The local runtime role grants GetItem only on capacity plus separate scoped logs. It has no
Catalogue-table access, reservation-table read or write/admin grant. The separate
AWS role grants GetItem/UpdateItem on capacity and GetItem/PutItem on reservations;
there is no dynamodb:TransactWriteItems IAM action.

## AWS protected API

`DEPLOYMENT_ENV=aws` requires validated `DEPLOYMENT_REGION`, `DEPLOYMENT_PREFIX`,
the exact prefixed owned table names and an HTTPS regional execute-api `/pilot`
Catalogue base. Emulator endpoints/dummy credentials are rejected. Lambda uses
its own execution-role environment credentials without a provider-chain fallback;
host seed tooling uses only the fixed project-local profile. Health stays lazy.

`POST /api/v1/reservation/reservations` requires a Cognito **access** bearer token,
`Idempotency-Key`, and only JSON `eventId`/`quantity`. `GET` on
`/api/v1/reservation/reservations/{reservationId}` retrieves only the verified
attendee's record. `aws-jwt-verify` verifies exact pool/client, signature, issuer,
expiry and access use; attendee group is mandatory. Only verified sub enters the
domain. The gateway forwards requests without a Cognito authorizer. No supplied
identity/role field establishes authority.

Confirmation/replay are 200 with only reservationId/eventId/quantity/status/createdAt.
Missing/invalid/ID tokens 401; valid non-attendees 403; missing/other-owner 404;
validation 400; body over 2048 bytes 413; capacity/key conflict 409; dependency
failure 503. Public browsing/health/availability remain accessible. Signed-key
offline tests cover the adapter/HTTP/domain combination. The approved AWS pilot
also passed live confirmation/replay, exact capacity/record checks, missing/
invalid/ID-token denial and controlled validation/conflict checks. See current
project status for manual role/UI evidence and remaining requirements, plus
[AWS operations](../../docs/aws-pilot.md) and the OpenAPI contract.

`npm run local:infra -- seed:reservation` conditionally inserts the six committed
inventory fixtures. Reseeding validates counters/static total/identity and preserves
consumption, state and timestamps; it reports conflicting totals instead of reset.
Confirmed reservations are untouched.

`npm run test:reservation` is offline domain/API/client/store/seed coverage and part
of check. `npm run local:infra -- test:reservation` is a separate guarded real local
DynamoDB integration command: three final-place races, concurrent duplicate/replay/
conflicting reuse, attendee scoping, own-record denial, consumed reseed and no partial
failed transaction. It uses random owned inventory/record IDs and an injected
Catalogue test double. It checks stored exact records/counters and conditionally
cleans only those IDs in finally, verifying absence. Evidence is under ignored
.local/terraform/reservation-integration.json. It never changes demo counters or
Catalogue fixtures and never scans. This is correctness testing, not load testing.

`local:infra -- smoke:reservation` verifies real deployed health/availability and
direct Lambda execution, including real Catalogue HTTP consumption.
`local:infra -- smoke:proxy` covers both services through gateway-backed Vite.
No live integration claim follows merely from the offline tests; see current status.

Actual local verification passed for REST/direct Lambda availability, real Catalogue
HTTP consumption, two-service Vite proxy and isolated transaction/cleanup cases.
The default native port 3002 returned EACCES on this host without a listener;
explicit isolated configuration on 3302 passed. Set package-local PORT to an
available loopback port if needed; do not change global networking or stop
unrelated processes. Browser availability interactions remain manual.
