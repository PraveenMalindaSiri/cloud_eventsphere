# EventSphere frontend

React/TypeScript/Vite with cream/green sticky navigation and shared Cognito session. Home / provides discovery/detail/weather/booking and staff entry. /organiser holds owned drafts/capacity/publication; /my-bookings has trusted-owner history, tickets and Find by reference; /register provides attendee/organiser signup/confirmation/resend; /auth/callback restores only safe internal destinations. Pending operation keys survive uncertainty/navigation/re-sign-in within their identity scope. Stage D date labels, QR and scanner lifecycle remain.

`src/pages/` contains route pages, `src/components/` contains UI panels and shared
components, and `src/lib/` contains API clients, authentication, hooks and helpers.
`App.tsx`, `main.tsx` and `styles.css` remain at the source root. Import files
directly; there are no barrel exports or compatibility copies. Source packaging
requires the new paths, and the existing recursive frontend fingerprint covers
all three folders.

Below 760px the header uses a Menu button for navigation and account controls;
Escape closes it and returns focus to the button. Choosing a page closes it too.
Desktop navigation remains visible. The existing sticky header measurement tracks
the expanded menu. Find by reference keeps the same lookup/error/loading behavior
with separate spacing for the reveal button, guidance, label and padded input.

| Mode                      | Command/configuration                                                | Boundary                                                                                                                                                   |
| ------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Non-production preview    | npm run dev or npm run dev:web; optional VITE_DEPLOYMENT_ENV=preview | No API proxy, connected catalogue or real account actions; no mock backend/fake identity. Ctrl+C stops Vite.                                               |
| AWS-backed local frontend | npm run aws:infra -- web                                             | Requires current cloud authorisation, freshly approved deployed outputs and real Cognito; open http://localhost:5173 with registered callback/logout pair. |
| Hosted AWS frontend       | Approved aws:infra -- frontend:publish                               | Wrapper-supplied validated public config, private S3/CloudFront and relative API paths; .env loading disabled.                                             |

The AWS web wrapper supplies EVENTSPHERE_AWS_GATEWAY_TARGET privately to Vite; only a regional verified HTTPS Gateway /pilot target is accepted. There is no proxy discovery or native-port fallback. Retired/unknown modes fail closed. All VITE_* values are public. Browser builds reject server/operator modules and credential providers. No database/role credentials, passwords, bearer values or private operator inputs belong in public config.

Offline regression includes cancellation/stale results, owner/date/route/session boundaries, two-role registration/secret handling, actual QR pixel round trip, strict identifiers, media cleanup/no POST on scan and restored entry-key protection. Preserve QR libraries/types/licences. Existing optional weather/demo venue mapping remains. Tests are not fresh hosted/email/physical device acceptance.

Stage D accepted deployment was separately removed; no app is retained live. Source retirement preserves those features but changed bundles require a fresh reviewed plan and bounded authorised acceptance. See [AWS operations](../../docs/aws-pilot.md), [hosting](../../docs/frontend-hosting.md), [history](../../docs/booking-history.md), [registration](../../docs/attendee-registration.md) and [entry](../../docs/ticket-entry.md).
