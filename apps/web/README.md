# Event browsing

React/TypeScript/Vite. The main screen lists published events, opens details and
returns to the previous list. Load more follows server cursors and deduplicates
IDs; Refresh resets pagination. Loading, empty, unavailable/invalid response and
missing-event views have Retry/Back actions. Requests abort on replacement/unmount
and ignore stale results. Text is rendered as text. No booking/login controls.

```powershell
npm run local:infra -- dev:web
# In another terminal:
npm run local:infra -- smoke:proxy
```

The wrapper validates Terraform outputs, sets private `CATALOGUE_PROXY_TARGET`
to the discovered gateway/stage base and starts Vite on loopback/strict port 5173.
The prefix is added once and `/api/v1/catalogue/...` is preserved.
The wrapper also sets `VITE_CATALOGUE_ONLY_HEALTH=true` for its child process:
diagnostics request Catalogue only and mark Reservation/Ticketing **Not enabled**.
It does not start those native services. Enabled Catalogue failures remain visible.
Open http://127.0.0.1:5173; Ctrl+C stops the owned process. Actual HTTP/modules
and Vite → REST → Lambda → DynamoDB passed. Browser rendering/clicks could not
be automated; follow the [manual checklist](../../local/README.md#manual-browser-checklist).

`npm run dev:web` defaults to native service ports 3001–3003. Optional private
`.env` proxy overrides are documented by `.env.example`. `VITE_API_BASE_URL`
defaults to same origin. All `VITE_*` values are public; no credentials/database
settings there. Built static output has no development proxy; production
hosting/routing/CORS remain future work.

`npm run typecheck --workspace @eventsphere/web` and
`npm run build --workspace @eventsphere/web` work independently.
Event requests validate public DTOs/dates/page envelopes within five seconds and
distinguish invalid, unavailable, missing and cancelled outcomes.
Secondary collapsible diagnostics retain real health/version checks, four-second
timeouts and cancellation. Normal `npm run dev` checks all three services by
default; the optional flag is absent/false unless explicitly enabled. In that
mode Reservation/Ticketing need their native listeners and failures remain visible.
No polling.
Liveness does not establish compatibility or business health.
