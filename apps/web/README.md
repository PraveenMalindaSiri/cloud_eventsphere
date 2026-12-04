# Event browsing

React/TypeScript/Vite. The main screen lists published events, opens details and
returns to the previous list. Load more follows server cursors and deduplicates
IDs; Refresh resets pagination. Selected details also request advisory Reservation
availability, with separate loading/error/retry and sold-out handling. Description
content remains visible if availability fails; stale requests are cancelled. Loading, empty, unavailable/invalid response and
missing-event views have Retry/Back actions. Requests abort on replacement/unmount
and ignore stale results. Text is rendered as text. AWS mode additionally provides
Cognito sign-in and attendee booking/own lookup; local mode has no booking controls.

## Pages and backend modes

Home (`/`) provides discovery, details, weather and booking, with staff-only entry.
Manage events (`/organiser`) holds the owned editor; My bookings & tickets
(`/my-bookings`) loads server-owned attendee history and on-demand tickets, with
Find by reference as a secondary action. Header/footer and one session are shared.
Callback (`/auth/callback`) returns only to an allowlisted internal page. See
[booking history](../../docs/booking-history.md) for cursor, role and date/use semantics.

| Mode                  | Command                                           | Backend                                                                               |
| --------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Native development    | `npm run dev` or `npm run dev:web`                | Native service ports 3001-3003; local data reads need explicit emulator configuration |
| LocalStack-backed web | `npm run local:infra -- dev:web`                  | Existing authorised LocalStack REST/Lambdas/tables; no Cognito bypass                 |
| AWS-backed local web  | `npm run aws:infra -- web`                        | Real approved AWS deployment/Cognito; this is not a LocalStack workflow               |
| Hosted web            | Approved `aws:infra -- frontend:publish` workflow | Private S3/CloudFront with same-origin AWS API paths; no Vite development proxy       |

Stage C hosted acceptance and teardown are complete; no AWS pilot is currently
deployed. AWS commands need a new reviewed deployment/outputs. Earlier live
observations below are historical; this guide does not authorise cloud or
emulator operations. Offline `npm run check` starts neither backend.

```powershell
npm run local:infra -- dev:web
# In another terminal:
npm run local:infra -- smoke:proxy
```

The wrapper validates Terraform outputs, sets private `CATALOGUE_PROXY_TARGET` and `RESERVATION_PROXY_TARGET`
to the discovered gateway/stage base and starts Vite on loopback/strict port 5173.
The prefix is added once and `/api/v1/catalogue/...` is preserved.
The wrapper also sets `VITE_CATALOGUE_ONLY_HEALTH=true` for its child process:
with `VITE_RESERVATION_HEALTH=true`, diagnostics check Catalogue and Reservation,
marking Ticketing **Not enabled**. The original Catalogue-only setting still works
when the additional flag is absent/false. No extra native services are started;
enabled failures remain visible.
Open http://127.0.0.1:5173; Ctrl+C stops the owned process. Actual HTTP/modules
and Vite → REST → Lambda → DynamoDB passed. Browser rendering/clicks could not
be automated; follow the [manual checklist](../../local/README.md#manual-browser-checklist).

`npm run dev:web` defaults to native service ports 3001–3003. Optional private
`.env` proxy overrides are documented by `.env.example`. `VITE_API_BASE_URL`
defaults to same origin. All `VITE_*` values are public; no credentials/database
settings there. Built static output has no development proxy; production
hosting/routing use the approved private S3/CloudFront workflow and exact static
route rewrites. See [frontend hosting](../../docs/frontend-hosting.md); cross-origin
API deployment is not added by the Vite proxy.

`npm run typecheck --workspace @eventsphere/web` and
`npm run build --workspace @eventsphere/web` work independently.
Catalogue requests validate public DTOs/dates/page envelopes within five seconds and
distinguish invalid, unavailable, missing and cancelled outcomes.
Secondary collapsible diagnostics retain real health/version checks, four-second
timeouts and cancellation. Normal `npm run dev` checks all three services by
default; the optional flag is absent/false unless explicitly enabled. In that
mode Reservation/Ticketing need their native listeners and failures remain visible.
No polling.
Liveness does not establish compatibility or business health.

## AWS pilot mode

The verified pilot was subsequently removed by approved teardown. The AWS web
command requires a fresh approved deployment and valid outputs; it cannot run
against the isolated AWS state; deployment/teardown need exact approval. Local development remains a separate workflow.

After exact Stage B approval/deployment, `npm run aws:infra -- web` validates the
separate AWS outputs and starts Vite at **http://localhost:5173**. Code-flow PKCE
uses oidc-client-ts and tab-scoped sessionStorage, no secret/implicit grant or
silent renewal. Exact callback `/auth/callback`; expired sessions require sign-in.
Cognito logout clears local session state but does not instantly revoke all JWTs.
Only public auth settings reach the browser; private AWS files are denied by Vite.

Attendees see quantity/Reserve and a paginated My bookings & tickets page, with
secondary own-ID lookup there. Verified backend groups enforce
access; UI roles only affect presentation. Pending bookings retain key/body per
user/event through navigation/re-sign-in after uncertainty; duplicate writes are
blocked, confirmed bookings refresh availability. Keep the tab open during
uncertainty and retry the same booking. Other roles have no attendee controls.
The three-service AWS HTTPS proxy changes upstream Host and forwards auth/key
headers; diagnostics explicitly enable Catalogue, Reservation and Ticketing.
Local gateway mode still selects only Catalogue/Reservation; native dev selects all three. This is development routing, not production
CORS/hosting. Offline request/protocol tests and operator-assisted live Hosted UI, attendee
Reserve/Retrieve/sign-out and non-attendee denial checks passed in the AWS pilot.
This is bounded manual evidence, not automated visual/accessibility coverage. See [AWS pilot guide](../../docs/aws-pilot.md).

Availability requests use the same-origin Reservation proxy, validate exact public
counter bounds/matching event ID and have a 6.5-second deadline. They run for the
selected event, not every card. Local mode has no booking button or attendee selector. See current
project status for actual local deployment and browser verification.

Check tickets is available after confirmation and own reservation lookup. A 404
shows possibly processing/inaccessible without guessing ownership; manual retry
keeps the reservation ID. Ready shows quantity individual IDs and an in-app status
notification, with full selectable identifiers and issued/used status. Phase 6 AWS operator checks covered pending during an owned mapping
pause, ready after recovery, reload/retrieval with the same ticket, staff controls
and final sign-out. Phase 7 subsequently added staff entry/replay prevention,
organiser-owned event/capacity management and attendee-only email registration.
Its combined AWS acceptance included ticket usage after reload and 10-to-13
organiser pagination. At that pre-Phase-8 checkpoint, no QR/PDF, ticket-email delivery
or cloud frontend was provided; Phase 8A subsequently added hosting and Stage C
added dedicated account pages/history before their approved teardown.

The Phase 6 AWS pilot was subsequently removed after exact teardown approval.
Those UI outcomes are historical evidence; another AWS session needs a new
reviewed deployment and fresh validated gateway/Cognito outputs. LocalStack stays
separate and unchanged. No test helper or browser collector is part of the app.

The Phase 7C pilot was also removed after separate teardown approval. Header
account actions and responsive forms use the existing session/callbacks and
preserve pending-request locks. Offline component previews checked 360/768/1280px
layouts, native focus styling and 200%-equivalent reflow; physical keyboard
traversal and native browser zoom remain manual review checks. Temporary previews
were removed. See [current status](../../docs/PROJECT_STATUS.md); historical
deployment IDs and approvals must not be reused.
