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
is disabled by default with no explicit PERSISTENCE override observed; a volume
alone does not enable persistence. Do not restart/recreate it or modify other
containers for readiness work.

On 28 November 2026, STS GetCallerIdentity, DynamoDB ListTables, SQS ListQueues
and Lambda ListFunctions succeeded; lists were empty. Cognito ListUserPools and
API Gateway v2 GetApis returned HTTP 501. Resolve these access/implementation
limitations before relying on them. A pro image/static `available` service entry
does not establish plan entitlement/duration or feature support. Runtime metadata
did not advertise `nodejs26.x`; no function was created or invoked. Node 26 local
builds and isolated adapters establish packaging only.

Before provisioning: resolve Node 26 execution/support and Cognito/API Gateway v2
availability; agree persistence/restart policy; explicitly separate local endpoints,
dummy credentials and Terraform state from future real AWS; decide resource/queue
ownership and pin reproducible provider/runtime versions. No automatic runtime
downgrade is selected. Keep `.terraform.lock.hcl` tracked when introduced. Ignore
`.terraform/`, state/backups and saved plans. Apply/destroy and resource creation
require later task authorisation.

References: [Terraform integration](https://docs.localstack.cloud/aws/connecting/infrastructure-as-code/terraform/),
[Lambda metadata](https://docs.localstack.cloud/aws/services/lambda/),
[persistence](https://docs.localstack.cloud/aws/developer-tools/snapshots/persistence/).
