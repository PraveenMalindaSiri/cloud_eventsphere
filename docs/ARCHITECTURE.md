# Architecture

## Implemented locally

One repository intended for public Git hosting contains private npm workspaces: `apps/web` and the independent
`catalogue`, `reservation` and `ticketing` service packages. There is no shared
platform package. Each app factory is side-effect-free regarding listeners and
cloud clients; local listeners and Lambda adapters reuse the same app logic.
The three tiny app conventions are deliberately duplicated rather than coupling
service internals. TypeScript checks are explicit and esbuild bundles runtime
dependencies independently for each service.

The React diagnostic page uses Vite's development proxy to fetch local HTTP health
routes. Services bind loopback ports 3001–3003, Vite binds 5173. New UUID request
IDs are returned and logged locally; full distributed tracing is not implemented.
Current services have no persistence or inter-service communication.

Development baseline: Node 26.13.1/npm 12.2.3, Node 26 types and backend esbuild
target `node26`. Each service bundle is independently verified locally. The
frontend accepts different service versions as live and separates invalid JSON,
unexpected schema, HTTP, timeout and network failures. Liveness does not imply
API compatibility. Independent release automation is not implemented.

## Intended business and cloud design

| Service     | Exclusive ownership                                           |
| ----------- | ------------------------------------------------------------- |
| Catalogue   | Event details, organiser ownership, venues/dates, publication |
| Reservation | Authoritative capacity accounting and reservations            |
| Ticketing   | Issued tickets and entry-validation records                   |

Services must integrate through explicit APIs/events, never sibling internal
imports or table access. Reservation concurrency, asynchronous issuance,
idempotency and single-use entry validation still require design and tests.

Proposed hosting: S3/CloudFront frontend; Cognito identity; API Gateway and
independent Node.js Lambda artifacts; per-service DynamoDB, SQS/DLQ, IAM and
CloudWatch. Terraform is the chosen resource ownership system for reproducible
infrastructure. LocalStack comes first; real AWS verification follows later.
No application resources have been provisioned locally or in real AWS.

A shared public API Gateway and exact stack/queue ownership remain open. Native
local ports do not determine cloud topology. CI/CD choice remains open between
GitHub Actions and CodeBuild/CodePipeline. Read-only LocalStack probes establish
only the operations they call; Cognito/API Gateway access and Node 26 execution
need resolution before relying on the proposed topology. Persistence is disabled
in the existing emulator and its restart policy is not yet agreed.
See [infrastructure notes](../infra/README.md) for the proposed boundaries.
