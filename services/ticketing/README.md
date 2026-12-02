# Ticketing service

Independent private Fastify/TypeScript package. Development uses Node 26 tooling;
production bundles target Node 24/x86_64 with service-local Node 24 declarations.

```powershell
npm run dev:ticketing
npm run typecheck --workspace @eventsphere/ticketing
npm run build --workspace @eventsphere/ticketing
npm start --workspace @eventsphere/ticketing
```

The native listener defaults to 127.0.0.1:3003 and closes on SIGINT/SIGTERM. The app
factory opens no sockets/cloud clients. Public GET /api/v1/ticketing/health is
network-free liveness only. Protected own-ticket retrieval exists only in AWS mode
with a real configured Cognito access token and attendee group; local development
has no fake principal or booking/ticket bypass.

The independent dist/lambda/handler.cjs handles explicit Gateway HTTP or top-level
SQS trigger paths. An HTTP body containing Records cannot dispatch the consumer.
It validates the exact source queue ARN and ReservationConfirmed v1 contract,
then conditionally inserts one durable ticket-set item in its exclusive table.
Strong reconciliation keeps original IDs under duplicate/concurrent/ambiguous
writes; conflicting facts fail for retry/DLQ. Partial batches return failed IDs
only. No Catalogue/Reservation table or sibling implementation is imported.

The public AWS endpoint is GET /api/v1/ticketing/reservations/{reservationId}/tickets:
401 missing/invalid/ID token, 403 non-attendee, 404 missing/foreign, 503 controlled
dependency failure. DTOs exclude owner/source fingerprint and use no-store/generated
request IDs. Logs contain safe correlation IDs and outcomes, never full message
bodies, bearer tokens or private subjects. There is no public issuance POST.

Node 24 runtime, real Cognito ownership/token denials, automatic scheduled issuance,
duplicate durability and bounded queue-delay recovery passed in Phase 6 Stage B.
The separately approved teardown destroyed the 59-resource AWS pilot; retained
state owns zero resources. Source/tests/history remain for a fresh reviewed deployment. See
[issuance design/recovery](../../docs/ticket-issuance.md),
[current results](../../docs/PROJECT_STATUS.md) and [OpenAPI](../../contracts/openapi.json).
Staff entry/re-entry, QR/PDF and external notifications remain outside this phase.
