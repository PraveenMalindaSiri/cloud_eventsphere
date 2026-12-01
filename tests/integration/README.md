# Integration scope

`npm run test:foundation` uses Node's test runner with existing tsx resolution and
Fastify injection for independent apps' health/request IDs/404/safe 500.
`npm run test:catalogue` covers injected public API/domain/repository validation,
pagination/privacy/configuration, bounded offline dependency failures, conditional
seeding/conflicts and mutation-route absence. No Docker is needed.
Frontend request/cancellation/deduplication regressions run in test:diagnostics.

`npm run verify:lambda` invokes isolated bundles with API Gateway v1/v2 events and
checks package boundaries; health never calls the database. `smoke:local` makes
real native HTTP health checks, not cloud/business integration.

With the owned local stack, `local:infra -- smoke` checks real direct/gateway
health and404; `smoke:events` checks published pagination/detail/error/privacy and
direct Lambda data access. `smoke:proxy` repeats public checks through a running
gateway-configured Vite. Seeding/provisioning are separate actions; smoke is read-only.
Actual Lambda/native persistence reads passed. Browser visual interactions still
need the manual checklist. Future work includes cross-service contracts/events,
contention, queue recovery, auth/ownership and full attendee journey.
