# Contracts

`openapi.json` is OpenAPI 3.0.3 and documents the three implemented health routes
only, with service-specific response schemas and examples. Local servers are
specified per path. Error components describe the common runtime error envelope.
Run `npm run check:contracts` to validate the document.

Planned: Catalogue event/publication APIs, Reservation capacity/reservation APIs,
Ticketing issuance/validation APIs, and versioned asynchronous event schemas.
These are not implemented contracts. Avoid exposing another service's data model.
