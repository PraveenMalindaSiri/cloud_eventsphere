# Development diagnostics

React/TypeScript with Vite. From the repository root use `npm run dev:web`,
`npm run typecheck --workspace @eventsphere/web` and
`npm run build --workspace @eventsphere/web`.

The page requests all three real health endpoints on mount and manual refresh.
Each request has a four-second timeout, validates identity/status/version, and
shows HTTP/invalid-response errors or unavailable/timeout states. Malformed JSON
is distinct from connectivity failure. A different meaningful service version
remains available and is displayed independently from the frontend's scaffold
version. Liveness does not establish API compatibility. It does not poll.
Unmounted/replaced requests are aborted. React StrictMode may run an extra initial
effect in development; stale results are ignored.

Vite binds 127.0.0.1:5173 with strict port selection, and proxies each service path
to its native local port. `.env.example` documents proxy overrides and the public
API base URL. Never put secrets in `VITE_*` values. The production static build
has no development proxy; cloud API routing is pending.
