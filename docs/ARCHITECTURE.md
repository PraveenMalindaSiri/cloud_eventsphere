# Architecture

Phase 8A Stage D completed the approved hosted/auth/email/browser/physical-scanner acceptance scope, then its separately approved teardown removed six exact frontend objects and all 91 owned resources. The retained AWS state owns zero resources/outputs, keeps its original lineage and advanced from serial 827 to 919. These are historical receipts, not a new live absence check. Phase 8B Stage A retires project LocalStack source support; AWS state/history, private operator inputs and earlier evidence are preserved. No application is currently retained live. New bundles require a fresh reviewed plan/artifact set and bounded AWS acceptance before deployment can be treated as verified. CI/CD is not implemented or activated.

## Boundaries and data

Private npm workspaces contain React/TypeScript/Vite, three independent Fastify HTTP services and the historic attendee-registration support function. Backend artifacts target Node 24/x86_64 with Node 24 declarations; frontend/tooling use Node 26. No service imports sibling internals or reads sibling tables. Runtime factories are lazy; liveness opens no network dependency. Tests can inject stores/transports/principal providers through code, never a deployed flag or fake-identity endpoint.

| Owner                | Exclusive data and responsibility                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalogue            | Metadata/draft publication; published-by-start and organiser-by-start GSIs; owner/version checks.                                                                   |
| Reservation          | Capacity and reservations; atomic conditional decrement plus absent-record insert, durable replay/reconciliation; pending-publication and attendee-by-created GSIs. |
| Ticketing            | Individual ticket sets and immutable entry ledger; duplicate issuance and atomic one-ticket admission.                                                              |
| Registration support | Exact Cognito post-confirmation group assignment; no application table access.                                                                                      |

Five Lambda artifacts are Catalogue, Reservation HTTP, Reservation publisher, Ticketing HTTP/SQS and historic attendee-registration. Five DynamoDB tables stay service-exclusive. infra/aws declares 91 resource addresses: Cognito, REST Gateway, Lambdas/tables, SQS/DLQ, Scheduler, scoped IAM/logs and private S3/CloudFront hosting. There is no active emulator root.

## Integration and security

The browser uses relative /api/v1 paths through CloudFront to regional API Gateway /pilot. Catalogue public DTOs expose only eventId/title/description/venue/startsAt. Published GSI Query and strong detail reads hide drafts; pagination uses canonical bounded cursors. Owner history uses the Reservation-owned attendee index and trusted subject, never arbitrary partitions or scans. GSI eventual consistency/hot partitions remain pilot limitations.

Reservation checks Catalogue over bounded verified HTTPS. Private owner/readiness clients forward only a validated bearer to fixed paths on a regional HTTPS Gateway; no redirects/proxy discovery or sibling-table access. Clients reject malformed/foreign modes, names, regions and endpoint overrides. SDKs use ordinary AWS endpoints and explicit execution-role credentials; host operator tools use only project-local profile files. No dummy credentials or local table fallback exists.

Every protected reservation/history, organiser and staff route requires the existing verified token/group/owner checks. Code-flow PKCE, state/nonce, safe callback return and tab-scoped pending operations remain. The optional immutable custom:account_type chooses only attendee/organiser at verified signup; missing intent means attendee, invalid/staff/admin intent grants nothing, password reset changes no membership. Staff are operator-created. Exact-pool IAM remains narrow.

## Consistency and tickets

Reservation strongly reconciles durable owner/fingerprint records before retrying uncertain conditional transactions; capacity is never blindly restored and committed records are never deleted to fake rollback. An outbox marker shares the confirmation transaction. Scheduler invokes the bounded publisher, which sends the versioned contract to the exact queue. Ticketing validates source/shape, conditionally creates durable individual IDs and returns partial batch failures. Duplicate delivery retains IDs/use state. Staff entry transaction updates one nested ticket and inserts one immutable ledger row; replay is not a new admission. No cancellation/compensation or performance claim follows.

## Frontend

Home /, /organiser, /my-bookings, /register and /auth/callback share the session/header/footer. Cream/green sticky navigation excludes long guidance; Event starts and Created remain distinct, with timezone/exact UTC and editor instant preservation. Individual identifier-only QR has strict payload validation. Staff video scanning fills fields and stops media; explicit protected validation records entry. Manual fallback, cancellation/late permission/background/session cleanup and uncertain entry keys remain. Encoding/decoding dependencies and licences are retained.

CloudFront rewrites only exact GET/HEAD callback/organiser/bookings/register paths. Six-path publication is /, /index.html, /auth/callback, /organiser, /my-bookings, /register, using validated public outputs and checksum-verified assets. Hosted builds ignore .env files and use wrapper-only public config. Optional aws:infra -- web uses validated real Gateway outputs and localhost:5173 with its exact Cognito callback/logout pair. Root dev is a non-production frontend preview, with no API proxy or account backend. Native service entrypoints remain isolated liveness/debug tools. Optional server-owned demo weather mapping is unchanged.

See [AWS operations](aws-pilot.md), [hosting](frontend-hosting.md), [booking history](booking-history.md), [organiser management](organiser-management.md), [issuance](ticket-issuance.md), [entry](ticket-entry.md), [registration](attendee-registration.md) and [weather](external-weather.md). State remains local; shared-state/CI/CD design is later work. Historical cloud acceptance does not validate changed bundles; a fresh authorised plan and bounded acceptance are required.

## Deployment operation

GitHub runs credential-free CI only. scripts/Deploy.ps1 and scripts/Destroy.ps1
provide manual native Terraform plan review and confirmation, frontend publication
and exact owned runtime cleanup. The single authoritative local state is
.local/aws/application/terraform.tfstate; preserve its lineage, origin and backups.
Isolated local metadata avoids the retired shared backend. No approval-file or
session controller participates. See [the operator guide](aws-session.md); live
rehearsal remains pending and earlier acceptance receipts are historical.
