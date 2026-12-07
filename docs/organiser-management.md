# Organiser event and capacity management

The current UI lives at `/organiser`, automatically loads owned events and warns about unsaved metadata/capacity changes. Home retains discovery/booking and staff entry. Existing ownership, lifecycle and uncertainty rules below remain. See [account pages](booking-history.md).

Owned cards label **Event starts** separately from **Created**, with the browser's
IANA timezone and exact canonical UTC on hover. Invalid/missing times say Time
unavailable, never now. The editor remains an explicitly labelled exact UTC
scheduled-start field. Start/created/updated instants remain independent over
HTTP/storage/reopen. Reused `10:00:00Z` fixture starts display as 15:30 in Colombo;
this is a valid common scheduled time, not each draft's creation time. Controlled
two-draft tests cover different starts/creation and a +05:30 date crossing; no
seed/stored timestamp was rewritten. The original reported browser data is absent,
so an additional live-data defect cannot be concluded from offline tests.

Phase 7B adds an AWS-mode My events workspace. Catalogue owns metadata and
publication; Reservation owns capacity and bookings. Each service independently
verifies the Cognito access token and checks the required group per operation.
The same session may have multiple groups; attendee and staff permissions from
Phases 6/7A remain separate and authoritative on the backend.

## Owned drafts and listing

Catalogue provides these protected organiser operations:

| Method/path below `/api/v1/catalogue/organiser/events` | Behavior                                       |
| ------------------------------------------------------ | ---------------------------------------------- |
| GET / POST                                             | Bounded own list / create draft                |
| GET /{eventId}                                         | Own draft or published detail                  |
| PUT /{eventId}                                         | Conditional draft metadata update              |
| POST /{eventId}/publish                                | Read capacity readiness, conditionally publish |

Creation accepts only title (1–120 characters), description (1–2000), venue
(1–120), and a canonical future UTC `startsAt`. Owner `organiserId` comes from the
verified immutable subject, while UUID, timestamps, `publicationStatus:draft`
and numeric version 1 are server-generated. A draft PUT also requires positive
`expectedVersion`; a conditional Update checks owner/version/draft state and
increments version. A stale/concurrent edit returns 409. Published metadata and
ownership are immutable in this pilot. No deletion, transfer or rescheduling.

Own list queries `organiser-by-start`, using existing `listingKey` as sort key,
with default limit 10/max 20. There is no table scan or extra sort-key attribute.
Cursors are bounded, canonical and scoped to the verified subject and index;
cross-owner or malformed cursors fail. Public list/detail retain their original
five-field DTO and draft privacy. Owned DTOs omit owner/storage fields too.

Legacy fixture shape is preserved: no version is added to absent legacy fields,
so seed equality remains compatible. Legacy owned detail reports version 0 and
is read-only through draft management. Fixed synthetic fixture organiser UUIDs
are demonstration owners; they are not rebound to Cognito usernames or new users.
Real organiser acceptance must create fresh events from verified subjects.

## Capacity and concurrent bookings

Reservation owns GET/PUT
`/api/v1/reservation/organiser/events/{eventId}/capacity`. PUT accepts only
`totalCapacity` (integer 0–1,000,000), `state:open|closed` and `expectedVersion`.
It never accepts remaining count, owner, hidden timestamps or reservation fields.

Version 0 creates only an absent row. Reservation forwards only the validated
caller's bearer to Catalogue's exact protected owned-detail endpoint, where
Catalogue independently verifies owner/group. The initial conditional Put stores
that trusted immutable subject, configuration version 1 and remaining=total.
An existing ownerless fixture cannot be adopted, reset or transferred. Subsequent
capacity reads/updates check the trusted stored owner directly and make no
Catalogue call. Missing, foreign and ownerless records have generic 404 responses.

For existing capacity, read old total T and request total N. The Update checks
owner, expected configuration version and expected old total, then atomically
adds delta N−T to the **current stored** remaining count and increments the
configuration version. Shrink requires enough current remaining places to cover
the reduction. Booking decrements therefore survive concurrent configuration;
configuration does not replace a remaining value computed from a stale read.
This uses DynamoDB [conditional arithmetic updates](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html).
Booking transactions continue requiring open and sufficient capacity. Closing
and reopening preserve consumption; bookings do not increment configuration
version. A conflict prompts refresh, not automatic arithmetic replay.

After an uncertain creation/update response, GET and reconcile the stored owner
configuration before deciding on another change. A repeated version-0 request
cannot reset an existing row. There is no application write retry after 503.
Draft creation also requires list reconciliation after a lost response, because
the server-generated event ID may already exist; blindly creating again can
produce a second draft.

## Publication consistency and HTTP boundary

Catalogue publish first reads its own event, then calls protected Reservation
capacity GET with the validated caller bearer. Require matching, valid, open
capacity with positive total, then conditionally publish the same unchanged draft
version. A not-ready response leaves the draft intact (409). Already-published
owner replay returns that event without repeating readiness or changing capacity.

The call graph is bounded and non-recursive:

```mermaid
flowchart LR
  InitialPUT[Reservation initial capacity PUT] -->|validated caller token| OwnedGET[Catalogue owned detail GET]
  Publish[Catalogue publish] -->|validated caller token| CapacityGET[Reservation bound-owner capacity GET]
```

Readiness is point-in-time, not a [distributed database transaction](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html).
The owner can later close a published event or change capacity safely. Capacity
conditions prevent overselling; publication does not guarantee future availability.
Neither runtime reads or writes a sibling service's tables.

Each service owns its private HTTP client. Configuration validates exact base
origin/region/stage and the fixed private path: regional execute-api HTTPS `/pilot`
for AWS; established local emulator loopback/DNS 4566 and fixed local API/stage
for LocalStack. Credentials/tokens never enter URLs or logs. Requests use only the
validated Authorization header, no redirects/proxies, a two-second total request
abort and a 16 KiB response bound with strict schema/identity checks. Private clients
are distinct from the existing public Catalogue client, which sends no attendee token.

Errors: 400 invalid body/format/cursor, 401 missing/invalid/ID token, 403 wrong group,
404 missing/foreign record, 409 version/state/readiness/shrink conflict, and controlled
503 dependency/uncertain outcome. Responses are no-store with generated request IDs.

## UI, local checks and remaining work

My events is selected from verified organiser session groups. It offers explicit
list/pagination, draft create/edit, capacity and Publish. Save submits the displayed
version. Conflicts/uncertain writes block further writes until refresh/reconciliation;
no transparent retry or version reset occurs. Published metadata stays disabled.
Public browsing remains available; fresh published events become bookable through
the existing public index/API and Reservation workflow. Staff entry retry state
and booking idempotency were not changed.

Local protected routes remain absent. Offline HTTP tests inject verifiers, cached
signed JWT tests exercise each service, and real local storage tests use clearly
labelled synthetic host principals. Private-network tests use explicit fixture
HTTP servers/socket adapters; they are not live Cognito or deployed management
HTTP evidence. There is no deployed diagnostic identity bypass.

Use `npm run check`, `npm run package:lambda`, both roots' wrapper fmt/validate,
then review `local:infra -- plan` before applying the scoped local plan. Run:

```powershell
npm run local:infra -- test:management
npm run local:infra -- test:reservation
npm run local:infra -- test:ticketing
npm run local:infra -- test:entry
```

The management test pauses/restores only the owned schedule, uses random rows,
actual local DynamoDB writes/transactions and private fixture HTTP, and journals
conditional exact-key cleanup in `.local/terraform/management-integration.json`.
It covers organiser isolation, edit/initialisation races, three incompatible and three compatible booking-vs-shrink
races and draft → configure → publish → browse → reserve → direct issue → enter,
including Phase 7A replay/status/redelivery guarantees. No queue purge or broad scan.

Future private user setup requires exactly `attendee-a`, `attendee-b`, `organiser`,
`organiser-b`, `venue-staff`; both organisers share the organiser group. The operator
must add organiser-b's password privately to `.local/aws/users.json` during the
final authorised AWS session. Phase 7B neither reads/overwrites that password file
nor runs the user helper, real AWS calls, a final AWS plan or Phase 7C work.
