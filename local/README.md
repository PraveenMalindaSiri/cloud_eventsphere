# Native local development

Use Node 24 and npm 11. At the repository root run `npm ci`, then `npm run dev`.
Open http://127.0.0.1:5173; in another terminal run `npm run smoke:local`.
Ctrl+C stops the concurrently-owned development group. Individual root
`dev:<package>` commands start only that package and stop with Ctrl+C.
Ports 3001/3002/3003/5173 must be free; do not stop someone else's processes.

Optional backend override (example for Catalogue):

```powershell
Copy-Item services/catalogue/.env.example services/catalogue/.env
# Edit HOST/PORT in that file, then start the package again.
npm run dev:catalogue
```

Each backend loads only its own `.env` via the Node environment-file flag.
Default host is loopback. For a future deliberate container setup HOST can be
0.0.0.0; that exposes the port beyond loopback and is unnecessary for native use.
Copy `apps/web/.env.example` to `apps/web/.env` and update
`CATALOGUE_PROXY_TARGET` (and the corresponding other targets) when ports change.
Restart Vite after configuration changes. Never include secrets in `VITE_*`.

Smoke checks require running services, use four-second timeouts and exit nonzero
on HTTP, identity, version, status, network or parse failure. They never start or
stop processes. Optional base URL overrides are `CATALOGUE_URL`, `RESERVATION_URL`
and `TICKETING_URL`:

```powershell
$env:CATALOGUE_URL = 'http://127.0.0.1:4001'
npm run smoke:local
Remove-Item Env:CATALOGUE_URL
```

`npm run verify:lambda` requires builds and invokes isolated bundles with synthetic
API Gateway v1/v2 events. This exercises the adapter locally without AWS.
LocalStack versus SAM local will be evaluated later for persistence/queue/cloud
integration. Neither is configured or tested here; Docker, AWS credentials and
paid plans are not prerequisites for this health-only foundation.
