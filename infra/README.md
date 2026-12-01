# Infrastructure

Terraform owns the isolated local Catalogue and Reservation stack described in
[the local root guide](local/README.md). It defines 28 resources: shared REST API,
two independent Node 24 Lambdas/roles/scoped logs, Catalogue table/index and two
Reservation tables. Public availability consumes Catalogue HTTP and reads only
Reservation capacity; the runtime role has no booking-write or Catalogue-table
permissions. Ticketing is not deployed.

See [current project status](../docs/PROJECT_STATUS.md) for actual execution and
baseline recovery findings. Retained state alone does not establish live resources.
Use existing localstack-aws (4566/4510-4559); preserve its configuration and leave
localstack-manual untouched. No emulator restart/reconfiguration or real AWS.
Persistence remains disabled; backup/restart recovery is not demonstrated.

The wrapper isolates credentials/configuration, fingerprints both independent ZIPs
and checks exact names/ownership. Only same-API REST deployment snapshots can
replace create-before-destroy; API/Lambdas/roles/tables cannot use that exception.
Retain state/backups/provider cache and scoped environment configuration. Future
real AWS uses another root/state. Native/seed/tests use loopback; Lambda uses
verified LocalStack DNS. Cognito/authenticated writes, queues, hosting, IAM denial,
metrics/scaling and real AWS remain future verification.
