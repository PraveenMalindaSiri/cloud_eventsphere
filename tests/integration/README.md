# Integration scope

Current: `npm run test:foundation` uses Node's test runner and Fastify injection to
check each app's health envelope, generated request identifiers, 404 handling and
redacted 500 responses. The test-only failure route is never part of the app.
`npm run verify:lambda` separately exercises bundled adapters with API Gateway v1/v2
events and verifies package isolation. `npm run smoke:local` makes real HTTP
requests to running local services; these are technical foundation checks only.

Planned: service API/schema compatibility, persistence isolation, event handoff,
duplicate delivery, contention, queue retry/DLQ recovery and role/ownership checks.
No real cross-service business integration is implemented or verified yet.
