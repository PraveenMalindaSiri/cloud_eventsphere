# Catalogue service

Private independent Fastify/TypeScript package, version 0.1.0. Owns event metadata
and publication state exclusively. Reservation owns authoritative capacity.
No sibling internal imports or table access.

## Public API

| GET route                                    | Behaviour                                     |
| -------------------------------------------- | --------------------------------------------- |
| `/api/v1/catalogue/health`                   | Process liveness, no database calls           |
| `/api/v1/catalogue/events?limit=10&cursor=…` | Published page ordered by startsAt/eventId    |
| `/api/v1/catalogue/events/{eventId}`         | Published detail; identical missing/draft 404 |

List returns `{items, nextCursor}`; detail returns `{event}`. Public DTOs contain
only eventId/title/description/venue/startsAt. Limit 1–20, default 10; opaque
cursors have bounded size and validated shape/index scope. A cursor may lead to
an empty final page; continue until null. Invalid input returns 400. Database,
configuration, malformed storage and timeouts return safe 503
`DEPENDENCY_UNAVAILABLE`; genuine unexpected errors remain safe 500. No write API.
Responses use no-store and generated UUID request IDs; incoming IDs are ignored.
See [OpenAPI](../../contracts/openapi.json).

## Build and native configuration

Explicit `DEPLOYMENT_ENV=local` is required for local data paths (the package
example and local wrapper supply it). AWS mode validates region/prefix/owned table,
rejects emulator endpoints and uses execution-role credentials in Lambda or only
the project-local profile for scoped seeding. It has no local/dummy fallback.
See [AWS pilot operations](../../docs/aws-pilot.md); Stage A is not live AWS proof.

```powershell
npm run typecheck --workspace @eventsphere/catalogue
npm run build --workspace @eventsphere/catalogue
npm run local:infra -- dev:catalogue
```

The wrapper starts only the built listener on 127.0.0.1:3001 using validated
existing outputs; Ctrl+C stops it. Or copy this package's `.env.example` to ignored
`.env`, then use `npm run dev:catalogue` or `npm start --workspace @eventsphere/catalogue`:

```dotenv
CATALOGUE_TABLE_NAME=eventsphere-local-catalogue-events
DYNAMODB_ENDPOINT=http://127.0.0.1:4566
```

HOST/PORT are optional package-local overrides. Missing/invalid database settings
fail safely for events, leaving liveness available. No fake fallback.
`buildApp` accepts an injected repository without opening sockets/cloud clients.
Entrypoints lazily reuse the real SDK client. Native configuration only accepts
loopback HTTP port 4566 and this exact owned table. Lambda requires
`http://localhost.localstack.cloud:4566`, verified in its actual executor;
executor loopback would point to itself. Both use explicit dummy test/test,
us-east-1 and no AWS credential/endpoint discovery. No real AWS mode here.

## Storage and failure bounds

On-demand `eventsphere-local-catalogue-events` uses UUID eventId as primary key.
GSI `published-by-start` partitions by publicationStatus and sorts by canonical
UTC `startsAt#eventId`. List uses Query on published, detail uses strongly
consistent GetItem and checks publication state. Stored shapes/dates are validated.
The GSI is eventually consistent and the status partition has potential hot-key
limits. This pilot does not establish 500-user production capacity.

Terraform grants Lambda GetItem on the table and Query on the exact index only;
logging is separate. No Scan/write/admin permissions. LocalStack success does
not prove IAM denial enforcement. Separate local seeding performs conditional
writes; see [fixtures](../../data/README.md).

SDK v3 production dependencies are bundled. Reads have a 3-second total abort
deadline, at most two attempts, 1-second connection/2.5-second request timeouts.
Safe logs contain route/status/request ID and one-time execution location/endpoint
host/port. No raw URL/query, body, SDK errors, environment or credentials.
Offline tests verify bounded abort/safe 503; no live outage was induced.

`dist/lambda/handler.cjs` targets Node 24, entry `handler.handler`; metadata stays
outside the deployed ZIP. Native `dist/server.cjs` and `dist/seed.cjs` are separate.
Actual Node 24/x86_64 Lambda, REST, native persisted reads and the Vite proxy passed.
See [local infrastructure](../../infra/local/README.md).
