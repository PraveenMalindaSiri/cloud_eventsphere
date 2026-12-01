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

Development baseline: Node 26.13.1/npm 12.2.3 and root Node 26 tooling types.
All backends use service-local Node 24 API types and esbuild target `node24`. Each service bundle is independently verified locally. The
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

Proposed hosting: S3/CloudFront frontend; Cognito identity; API Gateway REST and
independent Node.js Lambda artifacts; per-service DynamoDB, SQS/DLQ, IAM and
CloudWatch. Terraform is the chosen resource ownership system for reproducible
infrastructure. LocalStack comes first; real AWS verification follows later.
The local Catalogue REST/Lambda stack has been created through infra/local;
real bundle/gateway execution and destroy/recreate verification remain pending
because automatic approval review could not execute the next smoke command.
Reservation/Ticketing and real AWS resources are not deployed.

A shared public API Gateway and exact stack/queue ownership remain open. Native
local ports do not determine cloud topology. CI/CD choice remains open between
GitHub Actions and CodeBuild/CodePipeline. Read-only LocalStack probes establish
only the operations they call. The user selected active localstack-aws with
4566/4510-4559, preserving current configuration; exited localstack-manual stays
untouched. Persistence is disabled. REST is selected for planned AWS too; Cognito
sign-in, token validation and gateway authorisation must be verified on real AWS.
Cognito/API Gateway v2 are outside this local scope; no fake login was added.
See [infrastructure notes](../infra/README.md) for the proposed boundaries.
