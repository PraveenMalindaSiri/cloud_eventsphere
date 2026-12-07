# Account pages and booking history

Phase 8A Stage C implements `/` (discovery/detail/weather/booking), `/organiser`
(owned management) and `/my-bookings` (own server history and tickets). One
app-level session and shared header/footer serve all routes. Independent Cognito
groups control the two account links; direct routes show loading, sign-in or
wrong-role guidance. Backend access checks remain authoritative. Staff entry
remains on Home. The cream/green theme and existing operations are retained.

Stage C hosted acceptance and its separately approved exact teardown are complete.
See [current status](PROJECT_STATUS.md) for historical observed scope and verified
owned absence/zero-resource state. The implementation and workflow below remain;
any new deployment and later teardown each need fresh exact approval. Stage D later passed acceptance and approved removal, retaining empty serial-919 AWS state/history and private inputs. Project emulator source is now retired.

The small History API router uses real anchors and Back/Forward, restores focus
to the page heading, and shows an unknown-route result. Canonical routes have no
trailing slash; slash variants are deliberately unsupported by the edge rewrite.
Callback redemption remains single-flight with PKCE/state/nonce. Only `/`,
`/organiser` or `/my-bookings` can be restored from the OIDC library's user state;
query/storage URLs are never destinations. Logout returns home. Private views
remount on identity/token changes; route cleanup aborts obsolete reads/writes.
Pending booking and staff-entry reconciliation keys stay in identity-scoped
sessionStorage. Tokens/history are not added to localStorage.

Organiser entry automatically loads the first owned page, with Refresh, duplicate
safe More, title/date/publication state and selected editor. Create event starts a
new draft. Unsaved draft metadata/capacity changes warn before changing selection,
leaving the route, sign-in/out or closing/reloading. Published metadata is fixed;
capacity can change without losing booked places. Uncertain/conflicting writes
remain blocked pending the existing refresh reconciliation. List refresh after a
successful write retains the selected event. No analytics endpoint was added.

## Reservation API and ownership

AWS-only GET `/api/v1/reservation/reservations` uses the existing Reservation
Lambda and existing Gateway GET proxy/grant. Verified access tokens must contain
attendee membership. The owner is always the verified subject; body and unknown
query parameters are rejected. `limit` defaults to 10, maximum 20. Only `cursor`
is otherwise accepted. Responses contain `items` with reservationId, eventId,
quantity, confirmed status and createdAt, plus nullable nextCursor. Subjects,
fingerprints and publication internals are never returned. Reads are no-store;
logging retains route templates rather than query/token values.

The existing reservations table gains nested `attendee-by-created`: HASH
attendeeSubject, RANGE createdAt, INCLUDE eventId/quantity/status. DynamoDB also
projects the base reservationId and index keys automatically. Existing confirmed
rows already have both index keys; no migration/backfill is needed for this empty
AWS baseline. Existing pending-publication GSI, strong own lookup, confirmation
transactions, publisher and entry logic are retained. All history routes require verified attendee identity; no runtime mode enables a bypass.

Reservation alone receives Query on its exact history-index ARN. Queries have
trusted-owner partition keys, bounded pages, descending createdAt and eventual
consistency; no Scan or sibling-table access is used. Equal timestamp order is
unspecified by DynamoDB. Continuation preserves reservationId and createdAt,
reconstructing the trusted subject. The canonical base64url JSON cursor validates
version, exact schema, index scope, hashed owner, UTC timestamp and ID, with a
1024-character ceiling. A cursor cannot choose table/index/partition; encoding is
not an authorisation boundary. Pagination is not a concurrent snapshot.

## Honest history and tickets

History loads from the service on entry, never from a locally remembered list.
Public Catalogue metadata requests deduplicate event IDs with at most three in
flight. Missing/failed metadata keeps booking references and tickets accessible,
with retry and an unknown-date group. All/Upcoming/Past filter loaded bookings
only; Load more remains available even without filter matches. Classification
uses the recorded start time and a clock captured on entry/Refresh/filter action,
with local date display. Past means start passed, not finished or attended.

Tickets stay unchecked until expanded; the existing owner-protected endpoint is
then loaded once, with explicit Refresh/retry and no polling. Only fetched data
produces `X of N tickets used`; one used place does not imply group or purchaser
attendance. A future event can have used tickets. Pending issuance keeps the
booking visible. Find by reference is secondary on this page. A new confirmation
retains its receipt and direct ticket action immediately and links to My bookings;
brief GSI visibility delay is explained rather than treated as booking failure.

## Verification and deployment boundary

`npm run check` includes history query/JWT/cursor/DTO, router/auth-return,
cleanup/concurrency, metadata/filter and ticket semantics regression checks plus
the existing management/atomic booking/issuance/entry suites. Synthetic hosted
build checks prove config isolation, not AWS/browser acceptance. Five artifacts
must be packaged/verified before a fresh authenticated read-only plan. The nested
index adds no Terraform address: AWS remains 91, local 53.

Publication needs a new exact plan/fingerprint and hostingScope approval. Build
reviewed web source from fresh validated owned outputs only after apply; upload
verified manifest files assets before shell, then one batch for `/`, `/index.html`,
`/auth/callback`, `/organiser`, `/my-bookings`. Never reuse prior Stage A/B approvals
or deployment IDs. No backend ZIP substitution after approval. Additional GSI
storage/write amplification/Query reads and existing minute Scheduler/empty SQS
polling can incur usage; this is not a bill cap or zero-cost guarantee.

Preparation stops before apply, users/fixtures, publication or CI/CD. Actual
browser/mobile/keyboard/native zoom/email and new hosted history acceptance need
later approved deployment and recorded observations. Teardown requires separate
exact approval. Earlier Stage B acceptance and removal remain historical.

References: [AWS GSI semantics](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html),
[pinned provider 6.74.0 DynamoDB schema](https://github.com/hashicorp/terraform-provider-aws/blob/v6.74.0/website/docs/r/dynamodb_table.html.markdown).
