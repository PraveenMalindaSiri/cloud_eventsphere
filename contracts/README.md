# Contracts

`openapi.json` (3.0.3) documents three service health routes and public Catalogue
list/detail routes. Public operations use `security: []`; protected organiser
workflows remain future work. Query/path validation, public DTOs, cursor/null
pagination, headers/examples and safe 400/404/503 errors match the implementation.
Run `npm run check:contracts` to validate.

Storage fields/organiser IDs are absent from public DTOs. A cursor selects a
subsequent published page only. Missing/draft IDs share one 404. Health is
database-independent liveness. Protected publication/management, Reservation,
Ticketing and asynchronous schemas remain future contracts. No sibling data models.
