# EventSphere Ticketing

[GitHub Actions CI](docs/ci-cd.md) for `main` pushes/PRs is accepted from the supplied
Phase 8C green run. [Manual AWS delivery](docs/aws-session.md), strict shared-state
and OIDC modes, and separate bootstrap/removal commands are source-prepared in
Phase 8E with exact Git checkouts and small private records. Revised live CI/CD and latest-UI browser acceptance remain pending. Phase 8D support removal is historical, preserved evidence.

Phase 8A Stage D completed the approved hosted/auth/email/browser/physical-scanner acceptance scope, then its separately approved teardown removed six exact frontend objects and all 91 owned resources. The retained AWS state owns zero resources/outputs, keeps its original lineage and advanced from serial 827 to 919. These are historical receipts, not a new live absence check. Phase 8B Stage A retires project LocalStack source support; AWS state/history, private operator inputs and earlier evidence are preserved. No application is currently retained live. New bundles require a fresh reviewed plan/artifact set and bounded AWS acceptance before deployment can be treated as verified. GitHub CI is accepted from the supplied Phase 8C run; manual AWS delivery is source-prepared with live acceptance pending.

React/TypeScript with the cream/green UI and independent Catalogue, Reservation and Ticketing services. Five Node 24/x86_64 Lambda artifacts own five exclusive DynamoDB tables. Cognito provides verified attendee/organiser signup and access tokens; SQS/DLQ and Scheduler provide asynchronous individual tickets. Private S3/CloudFront serves same-origin APIs.

Home `/`, organiser `/organiser`, bookings `/my-bookings`, signup `/register` and `/auth/callback` share one session. Sticky navigation, labelled Event starts/Created dates, trusted-owner history, ticket QR display, staff camera/manual entry and repeat-entry denial are retained. Scanning fills fields; explicit protected validation records entry.

## Commands

Use Node **26.13.1** and npm **12.2.3** (supported >=26.13.1 <27 / >=12.2.3 <13). One root lockfile and private npm workspaces apply. Backend types/build syntax target Node 24; frontend/tooling use Node 26. The pinned esbuild approval and strict lifecycle policy in .npmrc must remain.

| Command                                                         | Purpose and boundary                                                                                                                                                                          |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                        | Install the pinned workspaces; registry access may be needed.                                                                                                                                 |
| `npm run dev` / `npm run dev:web`                               | Frontend preview on 127.0.0.1:5173. No connected catalogue, account actions, backend or fake identity. Ctrl+C stops Vite.                                                                     |
| `npm run check`                                                 | Offline lint/format, types, contracts, regression tests, builds, five isolated Lambda checks and synthetic hosted-config isolation. No AWS, Docker, weather calls or private operator inputs. |
| `npm run package:lambda`                                        | Build/package five independently deployable handler-only ZIPs. No deployment.                                                                                                                 |
| `npm run package:lambda:built`                                  | Package functions after `npm run check` without rebuilding.                                                                                                                                   |
| `npm run check:terraform`                                       | Credential-free formatting/validation of both Terraform roots in disposable paths, using existing built ZIPs and locked providers.                                                            |
| `npm run package:source -- --output-dir <stage-exports-folder>` | Clean source ZIP, reopened and byte-verified; excludes private state and all phase evidence.                                                                                                  |
| `npm run aws:infra -- fmt` / `validate` / `graph`               | Non-authenticated AWS-root source checks with already installed providers.                                                                                                                    |
| `npm run aws:infra -- web`                                      | Optional localhost:5173 frontend against a freshly approved real AWS deployment and validated outputs; authenticates the operator first.                                                      |
| `npm run aws:infra -- ...`                                      | Manual reviewed plan/apply, seed/users, publish, recovery and exact destroy; requires then-current cloud authorisation.                                                                       |
| `npm run check:weather`                                         | Optional external provider request; separate from offline tests.                                                                                                                              |

Hosted builds accept wrapper-supplied public configuration and relative API paths. AWS development accepts only the validated regional Gateway target supplied by the wrapper. Preview has no API proxy or silent native-service fallback. Retired/unknown deployment modes fail closed. Browser VITE_* settings are public and must never contain secrets.

Native server entrypoints remain isolated liveness/debug tools via workspace dev/start; missing live configuration gives controlled errors and never supplies a database or identity. They are not launched by root dev and are not a supported offline account application. Tests inject stores/transports/verifiers only through code.

## Manual AWS operation and preservation

Follow the [authoritative CI/CD operating guide](docs/aws-session.md). See [AWS safety design](docs/aws-pilot.md) and [hosting design](docs/frontend-hosting.md) for technical boundaries. After explicit authorisation: build/check/package, prepare a fresh saved plan, obtain exact target/plan/hosting-scope approval, apply, seed/users, publish, perform bounded browser/auth/registration/history/booking/issuance/entry checks, then prepare a separately reviewed exact destroy plan/object inventory. Publication binds six paths: /, /index.html, /auth/callback, /organiser, /my-bookings, /register. Choose genuinely future demo events; do not manufacture timestamps or overwrite consumed inventory.

Operator profile is eventsphere-pilot, resource prefix eventsphere-praveen-pilot, region ap-south-1, account ending 7132. Full target values come only from private project inputs. Preserve infra/aws state/backups/provider configuration and .local/aws credentials/config/target/users/receipts. Retained state remains local; shared-backend and manual-delivery code awaits authorised setup/acceptance. A source ZIP cannot replace private operational state, credentials, deployment markers or publication history. Historical hashes/approvals do not authorise new artifacts.

See [architecture](docs/ARCHITECTURE.md), [status](docs/PROJECT_STATUS.md), [requirements](docs/REQUIREMENTS_CHECKLIST.md), [integration coverage](tests/integration/README.md), [packaging policy](docs/SOURCE_PACKAGING.md), [registration](docs/attendee-registration.md), [entry](docs/ticket-entry.md), [weather](docs/external-weather.md) and [OpenAPI](contracts/openapi.json). Source assignment brief remains missing; intended submission 29 January 2027 needs official verification. Performance, representative backup/restore, cancellation/compensation and AWS delivery automation remain open.
