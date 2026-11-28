# Infrastructure direction

Terraform is the chosen IaC direction. No Terraform resources, provider
configuration or state have been introduced. Validate through LocalStack first;
separately authorise real AWS verification later. Do not introduce a second
resource ownership system. CI/CD remains undecided between GitHub Actions and
AWS CodeBuild/CodePipeline; no pipeline is activated.

Proposed hosting: private S3/CloudFront frontend with HTTPS, Cognito identity,
API Gateway to independent Lambda services, per-service DynamoDB and IAM,
SQS/DLQ issuance and CloudWatch. Catalogue owns events/organiser/publication;
Reservation owns authoritative capacity/reservations; Ticketing owns tickets and
entry records. No sibling-table access. Exact public API/stack topology, identity
entitlement, queue ownership, event schemas and persistence strategy remain open.

## Prerequisites for local provisioning

Run `npm run check:localstack` separately from offline checks. Existing container
`localstack-manual` runs `localstack/localstack-pro:latest`, observed emulator
2026.11.1/pro, gateway loopback 4566 and external range 5100-5149. Preserve these
bindings. `/var/run/docker.sock` and `/var/lib/localstack` are mounted. Persistence
is explicitly reported disabled by health; a volume
alone does not enable persistence. Do not restart/recreate it or modify other
containers for readiness work.

On 28 November 2026, STS GetCallerIdentity, DynamoDB ListTables, SQS ListQueues
and Lambda ListFunctions succeeded. Cognito ListUserPools and API Gateway v2
GetApis fail in both the custom probe and standard isolated AWS CLI with
`InternalFailure`: the emulator explicitly says `cognito-idp` and `apigatewayv2`
are not included in its active licence. No routing/protocol defect was demonstrated.
Resolve the entitlement/access privately before provisioning those APIs; the
readiness command keeps exit 1. No pools/APIs were created and architecture
choices have not been silently replaced. Exact account plan/duration remains unknown.

The emulator rejects `nodejs26.x` at CreateFunction (`InvalidParameterValueException`,
runtime not in its enum), even though the current AWS Node.js guide lists it.
A dependency-free `nodejs24.x` diagnostic function executed with no FunctionError
and returned the expected marker plus **v24.22.3**. Its function and generated
log group were deleted and absence verified. No IAM role was needed/created.
Recommend **nodejs24.x** for the first Terraform service deployment. This proves
the local executor for that runtime, not the existing Fastify artifact, API
integration, authentication, persistence or real AWS deployment.

Before provisioning: resolve Cognito/API Gateway v2 availability where needed,
authorise the Node 24 deployment-target adjustment, and explicitly separate local
endpoints, dummy credentials and Terraform state from future real AWS. In that
task change `target: 'node26'` to `target: 'node24'` in each service's `build.mjs`,
and add service-local `devDependencies` on `@types/node` line 24 (for example
`"@types/node": "^24"`, resolved in the single root lockfile) so existing
`types: ["node"]` checks the deployed API baseline. Keep root Node 26 typings for
development tooling/web, Node 26.13.1/npm 12.2.3, and ES2023 unchanged. Bundling
transpiles syntax, not unsupported Node APIs; invoke the actual Fastify artifacts
on Node 24 through local Terraform before claiming compatibility. None of these
target/typing/dependency changes has been made here.

See [the proposed startup/persistence arrangement](../local/README.md#proposed-reproducible-emulator-startup-not-applied):
reuse the existing instance now; later pin the verified image digest, preserve
loopback ports 4566/5100-5149 and Docker socket access, and enable persistence on
a dedicated volume only in an authorised replacement. Recreate fresh resources
from Terraform rather than relying on snapshots. Proposal not applied or
restart-tested; it is not representative backup/restore evidence.

Decide resource/queue ownership and pin provider/runtime versions in the next
task. Keep `.terraform.lock.hcl` tracked when introduced. Ignore
`.terraform/`, state/backups and saved plans. Apply/destroy and resource creation
require later task authorisation.

References: [Terraform integration](https://docs.localstack.cloud/aws/connecting/infrastructure-as-code/terraform/),
[Lambda metadata](https://docs.localstack.cloud/aws/services/lambda/),
[persistence](https://docs.localstack.cloud/aws/developer-tools/snapshots/persistence/).

AWS runtime support is checked separately from emulator execution:
[AWS Node.js runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html).
