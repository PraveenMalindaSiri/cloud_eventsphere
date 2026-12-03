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
Actual Lambda/native persistence reads passed in earlier authorised sessions.
Guarded tests below and in the permanent ticketing/entry/management suites cover
transactions, contention, queue recovery and ownership. Combined Phase 7C AWS
acceptance also covered real Cognito and the full attendee journey; its approved
teardown has completed. See [current evidence and limits](../../docs/PROJECT_STATUS.md).
These results do not turn offline checks into live integration checks.

## Reservation correctness

Root test:reservation is offline and part of check. The separate guarded
npm run local:infra -- test:reservation command exercises actual DynamoDB
transactions with dedicated random IDs in the two owned Reservation tables.
It tests three one-place races, concurrent identical requests, sequential replay,
conflicting reuse, independent attendee keys, own-record denial, no partial
exhaustion and reseeding consumed inventory. It checks stored exact records and
counters and conditionally cleans/verifies only those IDs in finally. It never
scans or changes main demo counters. Catalogue is injected test data in this
DB test; smoke:reservation separately proves the real deployed HTTP dependency.
This particular DB test does not establish the booking API, real authentication,
queues, a load campaign or distributed recovery.
