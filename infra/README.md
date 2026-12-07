# Infrastructure

The sole active root is [infra/aws](aws/README.md), declaring 91 AWS addresses, five Node 24/x86_64 functions and five service-owned tables. Cognito, regional REST Gateway, SQS/DLQ, Scheduler, scoped IAM/logs and private S3/CloudFront support the accepted application. LocalStack source support is retired; actual emulator state/history was byte-verified into the ignored Phase 8B Stage A history folder, without operating containers or resources. Archived state proves no live absence.

Stage D accepted deployment and separately approved teardown are historical: six exact objects and 91 resources removed, 36 exact owned-absence checks recorded, zero-resource/zero-output AWS state with original lineage at serial 919. AWS state/backups/provider configuration and .local/aws private inputs remain in their established locations. No cloud re-probe is implied.

Use npm run aws:infra -- fmt / validate / graph for non-authenticated source checks with already installed providers. All authenticated lifecycle commands use explicit project-local target/profile inputs and STS target checks. Manual plan/apply/seed/users/publish/web/recovery/destroy require the user's current scope and exact approvals. Old artifacts/approvals cannot authorise new bundles. See [AWS operations](../docs/aws-pilot.md), [hosting publication/exact teardown](../docs/frontend-hosting.md) and [current status](../docs/PROJECT_STATUS.md).

AWS guards retain narrow reviewed Lambda invocation-permission transitions only for catalogue_create, catalogue_edit, reservation_confirm, capacity_edit and ticketing_entry. Exact account/API/stage/method/service/function scopes and old/new paths/statement IDs are checked. Other replacements remain rejected; this is no general replacement permission. Source/build/plan/publication fingerprints and exact object cleanup remain intact.

State remains local. Backend/shared-state migration, CI/CD and automated releases are later work. No new service/resource topology or pipeline is introduced by retirement.
