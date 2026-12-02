# Contracts

`openapi.json` (3.0.3) documents three service health routes and public Catalogue
list/detail, Reservation advisory availability and two AWS-only protected booking
routes. Public operations use `security: []`; protected organiser
workflows remain future work. Query/path validation, public DTOs, cursor/null
pagination, headers/examples and safe 400/404/503 errors match the implementation.
Run `npm run check:contracts` to validate.

Storage fields/organiser IDs are absent from public DTOs. A cursor selects a
subsequent published page only. Missing/draft IDs share one 404. Health is
database-independent liveness. Protected publication/management,
Ticketing and asynchronous schemas remain future contracts. No sibling data models.

Reservation GET /api/v1/reservation/events/{eventId}/availability is public and
returns only eventId/totalCapacity/remainingCapacity, including zero. It checks
Catalogue HTTP then owned inventory; invalid UUID 400, unavailable event 404 and
dependency/configuration 503 are distinct. AWS mode adds POST
/api/v1/reservation/reservations (JSON eventId/quantity plus Idempotency-Key) and
GET /api/v1/reservation/reservations/{reservationId}. Both require a verified
Cognito access token and attendee group. Missing/invalid/ID tokens 401,
non-attendee 403, owner mismatch/missing 404, conflict 409 and dependency 503 are
controlled. First confirmation and replay both return 200 with five public fields,
no subject/fingerprint. Body limit 2048 bytes (413); unsupported content type/unknown
properties 400. No list/management route exists. These routes remain absent locally.
Offline signed-JWT/HTTP tests do not prove live AWS authentication or IAM.
