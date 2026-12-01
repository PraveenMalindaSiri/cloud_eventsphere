# Infrastructure

Terraform is the only owner. See [the local root](local/README.md) for the
Catalogue-only REST API Gateway, Node 24/x86_64 Lambda, scoped IAM/logging and
three-day log group. Real direct/gateway execution passed, unchanged plans had
no changes, and all 14 owned resources were destroyed with API absence checks
and recreated. Repeated smoke and the final no-change plan passed. The recreated
stack/state are retained for review.

The user's 1 December 2026 override selects existing **localstack-aws**, loopback
4566 and external range **4510-4559**. Preserve all current bindings, mounts and
networks; leave exited localstack-manual untouched. Active health is 2026.11.1/pro,
persistence disabled. Required REST/Lambda/IAM/Logs/STS access and Node 24 metadata
passed; these prerequisites do not prove execution. Earlier Cognito/API Gateway
v2 licence exclusions concerned a different instance; active entitlement is not
inferred from them.

REST API Gateway is chosen for planned AWS deployment too. Application paths
remain /api/v1/catalogue/... independently of gateway product naming. Cognito
sign-in/token validation/gateway authorisation must be verified on real AWS
later. No fake login, replacement identity or protected business bypass exists;
only diagnostic health is intentionally public.

Development stays Node 26.13.1/npm 12.2.3 with root Node 26 types. All services
now build for node24 and resolve installed service-local Node 24 declarations.
The actual Catalogue bundle passed its Node 24 deployed smoke; syntax targeting
alone cannot supply missing runtime APIs. Reservation/Ticketing are not deployed.
Service/data ownership remains exclusive; no sibling-code/table access.

Keep local state while resources exist; provider lockfiles are normal source.
Future AWS uses a separate root/state. Do not restart/replace the emulator,
enable persistence, migrate volumes or activate a competing instance here.
Terraform destruction/recreation passed without emulator restart. It is not an
assignment backup/restore demonstration. Frontend hosting, data, queues,
Cognito, metrics, CI/CD, scaling and recovery remain future work.

References: [LocalStack Terraform](https://docs.localstack.cloud/aws/connecting/infrastructure-as-code/terraform/),
[REST URLs](https://docs.localstack.cloud/aws/services/apigateway/),
[Lambda](https://docs.localstack.cloud/aws/services/lambda/).
