# Reservation service

Private independent Fastify/TypeScript package, scaffold 0.1.0.

From the repository root:

```powershell
npm run dev:reservation
npm run typecheck --workspace @eventsphere/reservation
npm run build --workspace @eventsphere/reservation
npm start --workspace @eventsphere/reservation
```

Development and built listeners use port 3002, host 127.0.0.1. Copy this
package's `.env.example` to `.env` to override HOST/PORT; restart after changes.
Binding to 0.0.0.0 exposes the process to other hosts and is only appropriate
when deliberately using a container/network setup.

GET `/api/v1/reservation/health` returns
`{"service":"reservation","status":"ok","version":"0.1.0"}`.
This is liveness only. The app factory opens no sockets or cloud clients.
The local listener closes Fastify on SIGINT/SIGTERM.

`dist/lambda/handler.cjs` is a self-contained CommonJS bundle for a future
Node.js 26-targeted Lambda bundle (runtime execution still unverified) (`handler.handler`); `meta.json` records bundle inputs.
Only that service's Lambda directory belongs in its future deployment package.
`dist/server.cjs` is a separate local listener, not part of the Lambda package.
No AWS integration or deployment has been performed.

Each request gets a new server-generated UUID exposed as `x-request-id`.
Incoming identifiers are ignored. Completion logs contain method, route template,
status and request ID; no bodies, raw URLs/query strings, full headers or raw
exception contents. Unknown routes/errors use the common error envelope.
Cross-service tracing and production observability remain future work.
