# Infrastructure

The sole active root is [infra/aws](aws/README.md), declaring 91 AWS addresses, five Node 24/x86_64 functions and five service-owned tables. Cognito, regional REST Gateway, SQS/DLQ, Scheduler, scoped IAM/logs and private S3/CloudFront support the accepted application. LocalStack source support is retired; actual emulator state/history was byte-verified into the ignored Phase 8B Stage A history folder, without operating containers or resources. Archived state proves no live absence.

Stage D accepted deployment and separately approved teardown are historical: six exact objects and 91 resources removed, 36 exact owned-absence checks recorded, zero-resource/zero-output AWS state with original lineage at serial 919. AWS state/backups/provider configuration and .local/aws private inputs remain in their established locations. No cloud re-probe is implied.

## Current operation

Use scripts/Deploy.ps1 and scripts/Destroy.ps1 from the repository root. They
verify the project-local profile/target and STS account, show native Terraform
plans and require interactive confirmation. See the [operator guide](../docs/aws-session.md).
One authoritative local application state lives at
.local/aws/application/terraform.tfstate; preserve its lineage, origin and backups.
The genuine Phase 8F empty checkpoint is serial 1121; older receipts above are
historical. Retired bootstrap state is not an active prerequisite.

GitHub runs credential-free CI only. npm run check and npm run check:terraform
provide offline checks; Terraform validation disables its backend. No approval
file, session controller, shared S3 backend or deployment fingerprint is required
in the normal PowerShell flow. The new live rehearsal remains pending.
