# Staff ticket entry

## Individual QR and camera (Stage D implementation)

Attendees opening their already-authorised ticket set see a separate black/white
QR with a four-module quiet margin, sequence, readable ID and fresh status/time.
Used tickets state **Used — not valid for another admission**. QR content is
deterministic UTF-8 JSON with these exact fields:

```json
{
  "type": "eventsphere.ticket",
  "v": 1,
  "eventId": "10000000-0000-4000-8000-000000000001",
  "reservationId": "res_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "ticketId": "tkt_20000000-0000-4000-8000-000000000001"
}
```

The parser bounds input to 512 characters and validates exact type/version/fields,
the existing lowercase UUID version/variant constraints and `res_` plus 64 hex
characters. It rejects URLs, foreign/extra fields and malformed IDs. Payloads
contain no mutable status, contact, subject, token, signature or operation key.
They are identifiers, not live status, ownership proof or authentication. A copied
valid code has existing first-use/replay semantics; staff-authenticated server
validation remains authoritative. Other attendees cannot obtain the private set.

Encoder [node-qrcode](https://github.com/soldair/node-qrcode) 1.5.4 (MIT) renders
local SVG; decoder [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (Apache-2.0) loads
locally on scanner use. There is no QR service/CDN or uploaded image/frame. A real
encoder-matrix-to-pixels-to-decoder test checks compatibility offline.
The bundled libraries' full licence texts are retained in [QR library notices](qr-library-licenses.txt).

Venue staff choose **Scan ticket**. The video-only request prefers a rear camera,
also allowing laptop cameras. Successful strict decoding fills identifiers and
says **Scanned — not yet admitted**; it stops media without creating a key or
sending POST. Select **Validate new entry** explicitly. Pending/uncertain/restored
operations block replacement and retain the same retry key. Manual entry remains
available if insecure context, denial, no camera, busy hardware or decoding fails.

Cancel/success/error/unmount/navigation/logout/account or role change/background
stop owned tracks, detach preview and cancel decoding. Late permission resolves
into immediate track cleanup without attaching; overlapping starts/stale decoded
callbacks are ignored. Resume requires another explicit action. No recording,
logging or upload occurs. Browser HTTPS/localhost permission is required; no AWS
camera IAM permission exists. Current hosted response headers have no camera-
blocking CSP/Permissions-Policy, so no header relaxation was made. Actual camera
hardware and hosted physical scanning passed the historical Stage D acceptance scope.
Changed bundles require fresh authorised device acceptance; mocks do not prove it.

See [getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
and [track cleanup](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop).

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
assignments, PDFs and calendar restrictions are production extensions.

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

## Verification and deployment

Use npm run check and npm run package:lambda for supported offline verification. AWS-root fmt/validate/graph use installed providers without authenticated calls. infra/aws includes the exclusive entry table, exact Get/Put ledger permissions, ticket-set Update and explicit staff POST integration/invoke permissions. There is no TransactWriteItems IAM action or ANY write route.

The retired emulator runner no longer provides executable local real-database tests. Retained injected-store/domain/HTTP/JWT cases cover races, replay/conflict, rollback/reconciliation, owner/group checks and safe errors; they are not fresh DynamoDB acceptance. Its real-transaction same-ticket/different-ticket/committed-response-loss/legacy/redelivery cases are documented in the [future acceptance checklist](../tests/integration/README.md).

Stage D hosted and physical-scanner acceptance passed before separately approved removal. New runtime bundles require a fresh reviewed plan/artifact set and authorised bounded AWS session including ticket QR/manual/physical scan, explicit validation and repeat-entry denial. [AWS operations](aws-pilot.md) and [hosting](frontend-hosting.md) retain manual deploy/publication/exact teardown instructions.
