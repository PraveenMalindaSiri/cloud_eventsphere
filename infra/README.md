# Infrastructure

Terraform has separate [local](local/README.md) and [AWS](aws/README.md) roots,
provider locks and private state. Current source declares 53 local resources and
91 AWS resources; these are configuration counts, not live inventories. Both
roots define three service HTTP Lambdas and a Reservation publisher. AWS also
defines the attendee-registration support Lambda. Five exclusive tables cover
Catalogue events, Reservation capacity/records and Ticketing tickets/entry.
Queues, Scheduler, scoped IAM and logs support automatic issuance. AWS adds ten
private S3/CloudFront hosting resources; see the frontend-hosting guide.

See [current project status](../docs/PROJECT_STATUS.md) for actual execution and
baseline recovery findings. Retained state alone does not establish live resources.
Use existing localstack-aws (4566/4510-4559); preserve its configuration and leave
localstack-manual untouched. Local workflows do not call real AWS or restart/
reconfigure the emulator; the AWS root requires its separate exact authorisation.
Persistence remains disabled; backup/restart recovery is not demonstrated.

The wrappers isolate credentials/configuration, fingerprint their independent ZIPs
and check exact names/ownership. Two separate, narrowly scoped replacement
exceptions exist:

- The local guard permits create-before-destroy only for the owned
  `aws_api_gateway_deployment.catalogue` snapshot, with an unchanged REST API ID.
- The AWS guard permits only five exact reviewed old-to-new Lambda invocation
  permission transitions: `catalogue_create`, `catalogue_edit`,
  `reservation_confirm`, `capacity_edit` and `ticketing_entry`. The correction
  retains the exact account/API/pilot-stage/method/service/function scopes and
  checks the old/new paths and statement IDs. Applying it requires its own exact
  target/saved-plan approval; the local snapshot exception does not authorise it.

Neither exception grants general replacement permission or permits replacing API,
Lambda function, role or table resources. Other replacements remain rejected.
Retain state/backups/provider cache and scoped environment configuration.
Native local seed/tests use loopback; local Lambda configuration uses verified
LocalStack DNS. Combined AWS Cognito/ownership/capacity/issuance/entry/registration/
pagination/weather checks passed before the separately approved 81-resource
teardown, which left zero-resource state at that historical stopping point.
Phase 8A Stage B subsequently applied and accepted the approved 91-creation plan.
Its separately approved exact teardown removed the three frontend objects and all
91 resources; owned absence and zero-resource state were verified. Lineage/history
and acceptance results remain. Future deployment/destruction each require their
own exact approval. Metrics/scaling and representative backup restore remain open; no broad
IAM-outage or production-availability claim is made.
