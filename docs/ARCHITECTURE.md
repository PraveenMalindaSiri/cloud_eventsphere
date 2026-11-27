# Architecture

## Implemented locally

One private npm-workspace repository contains `apps/web` and the independent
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
CloudWatch. SAM/CloudFormation would support deployment, teardown, restoration
evidence and viva recreation. No cloud resources have been inspected or deployed.

A shared public API Gateway and exact stack/queue ownership remain open. Native
local ports do not determine cloud topology. CI/CD choice remains open between
GitHub Actions and CodeBuild/CodePipeline. LocalStack/SAM evaluation is pending.
See [infrastructure notes](../infra/README.md) for the proposed boundaries.
