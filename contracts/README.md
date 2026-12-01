# Contracts

`openapi.json` (3.0.3) documents three service health routes and public Catalogue
list/detail and Reservation advisory availability routes. Public operations use `security: []`; protected organiser
workflows remain future work. Query/path validation, public DTOs, cursor/null
pagination, headers/examples and safe 400/404/503 errors match the implementation.
Run `npm run check:contracts` to validate.

Storage fields/organiser IDs are absent from public DTOs. A cursor selects a
subsequent published page only. Missing/draft IDs share one 404. Health is
database-independent liveness. Protected publication/management and Reservation booking,
Ticketing and asynchronous schemas remain future contracts. No sibling data models.

Reservation GET /api/v1/reservation/events/{eventId}/availability is public and
returns only eventId/totalCapacity/remainingCapacity, including zero. It checks
Catalogue HTTP then owned inventory; invalid UUID 400, unavailable event 404 and
dependency/configuration 503 are distinct. No booking/own-reservation/list route
is implemented or documented. The trusted-principal domain contract is in the
Reservation service guide; test subjects do not implement HTTP identity.
