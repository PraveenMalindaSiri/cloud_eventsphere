# Staff ticket entry

Phase 7A adds entry within Ticketing ownership. The original reservation-keyed
ticket set retains `status: issued` as its issuance status. Each individual ticket
has `status: issued | used` and a used ticket has `usedAt`. The separate owned
`ticket-entries` table has one immutable accepted record per `ticketId`, including
reservation/event IDs, acceptance time, verified staff subject and operation digest.
Only safe identifiers, acceptance time and `replayed` reach the browser.

The trusted domain strongly reads and validates the ledger and ticket set, locates
the ticket's array position, then submits one transaction: conditional nested
Update of that ticket's status/time plus conditional Put of the entry record.
The Update checks the source fingerprint, ticket ID at that position, unused state
and absent use time. It never replaces the array. Concurrent different tickets
can both enter; competing operations for one ticket have one winner. Reservation
capacity, confirmation and ownership are unchanged; Ticketing never accesses
Reservation storage. This follows DynamoDB's [transaction rules](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html)
and [nested update expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html).

Two-field Phase 6 ticket entries are explicitly accepted as unused in storage.
No bulk migration occurs. Public responses always include individual status.
Issuance redelivery validates both legacy and used entries and returns the original
set without rewriting IDs, source facts, fingerprint, use times or entry records.

## Protected API

AWS mode exposes:

```text
POST /api/v1/ticketing/reservations/{reservationId}/tickets/{ticketId}/entry
Authorization: Bearer <Cognito access token>
Idempotency-Key: <8–128 characters, same bounds as booking>
Content-Type: application/json

{"eventId":"<selected Catalogue event UUID>"}
```

The existing verifier verifies the access token once. Each operation then checks
its required verified group: `venue-staff` for entry, `attendee` plus owner subject
for ticket retrieval. Multiple groups are evaluated independently. ID tokens and
caller-provided subjects/groups/roles cannot authorize admission. Local protected
routes remain absent; no fake header or diagnostic entry endpoint is deployed.
Venue staff may validate for the selected matching event in this pilot. Venue
assignments, scanners, PDFs and calendar restrictions are production extensions.

Responses use no-store and a generated request ID. The success envelope is
`{entry: {reservationId, eventId, ticketId, acceptedAt, replayed}}`. `replayed:false`
means first acceptance. `replayed:true` returns the original receipt and explicitly
does **not** authorize a new admission. The digest covers verified staff subject,
ticket-specific route, raw operation key and selected event; raw keys are not stored.
Fresh keys, another staff subject or changed event after acceptance return 409
`ALREADY_USED`. Missing/mismatched reservation or ticket references are generic 404;
an unmatched selected event before acceptance also returns 404. Invalid formats,
body or key return 400; missing/invalid/ID tokens 401; valid non-staff tokens 403.

Conflicts and ambiguous commits are reconciled by strong exact ledger/state reads.
Up to four attempts share an eight-second deadline, SDK requests have 2.5-second
abort bounds and one SDK attempt, with short bounded conflict delays. A final
read-only reconciliation uses at most two additional one-second reads. Unresolved
or contradictory ledger/use state returns controlled 503. Operators must investigate
contradictions; they are never permission to reopen tickets. Clients must retain
the operation and retry with the same key after uncertainty.

## Staff and attendee interface

Verified venue-staff session groups select the staff panel. The operator enters
event, reservation and individual ticket IDs. Double submission is disabled. A
pending operation is stored in tab sessionStorage, scoped by issuer/client/subject,
before sending. Timeout, 503, navigation, reload and re-sign-in preserve the exact
route/body/key. Pending identifiers are locked. A definitive receipt/rejection
clears the operation; the next deliberate validation generates a new key. A replay
receipt says that entry was previously recorded and is not a new admission.
Attendee lookup shows each ticket's current status/time on a fresh check after reload.
Backend authorization remains authoritative.

## Local verification and deployment

Use existing `local:infra` commands, `localstack-aws` and loopback 4566. Never
restart/recreate containers or enable persistence. Retain the stack/data. Both roots
add the owned table and exact Get/Put entry permissions plus ticket-set Update;
only AWS adds POST integration/invoke permission, preserving GET. There is no
`dynamodb:TransactWriteItems` IAM action or ANY write route. Node 24/x86_64 functions
retain unreserved concurrency -1 and existing small settings. Closed address/name/
output guards, bundle fingerprints and teardown absence verification include entry.

```powershell
npm run check
npm run package:lambda
npm run local:infra -- fmt
npm run local:infra -- validate
npm run aws:infra -- fmt
npm run aws:infra -- validate
npm run local:infra -- plan
# Review expected local actions, then apply only the reviewed local plan.
npm run local:infra -- apply
npm run local:infra -- test:entry
```

`test:entry` uses clearly labelled synthetic trusted principals and dedicated random
ticket sets against real local DynamoDB transactions. It tests same-ticket races,
different tickets in one set, replay/conflicts, actual rollback, committed-response
loss, legacy state and issuer redelivery. Cleanup uses only exact generated keys,
ownership/fingerprint/time conditions and strong absence reads. It writes no
Reservation rows, scans no tables, purges no queues and pauses no controls. Its
cleanup journal remains ignored in `.local/terraform/entry-integration.json`.
Offline HTTP tests inject a verifier at the application boundary; cached real
signed-token tests exercise access/ID/group decisions. These do not prove live
AWS staff admission or browser execution. Final integrated screenshots, real
Cognito/staff/manual checks and final AWS plan remain deferred until Phase 7C
review and explicit combined-session authorization. Do not start Phase 7B automatically.
