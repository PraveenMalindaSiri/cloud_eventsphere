# Infrastructure

Terraform is the only infrastructure owner. [infra/local](local/README.md) manages
Catalogue REST API Gateway, Node 24/x86_64 Lambda, scoped IAM/logging, a three-day
log group and one on-demand DynamoDB table/GSI. The original 14-resource stack
passed actual destroy/absence/recreation. It was then extended in place to 16
resources (2 additions, 1 in-place Lambda change, no deletion). Real event reads,
seeding/idempotence, independent native/Lambda reads, Vite proxy and a final
no-change plan passed. The expanded stack/data/state remain for review.

The authorised active instance is existing **localstack-aws**, loopback 4566 and
external **4510–4559**. Preserve all configuration, bindings, mounts/networks;
leave exited localstack-manual untouched. Active health 2026.11.1/pro, persistence
disabled. Read-only required STS/REST/Lambda/IAM/Logs/DynamoDB and Node 24 metadata
passed. No emulator restart/recreation, volume migration or persistence change.

REST is also chosen for planned AWS. Public Catalogue reads are deliberate;
Cognito sign-in/token validation, protected management and ownership remain future
real-AWS verification. API Gateway v2 is outside local scope. There is no fake
identity or protected-method bypass. Development remains Node 26.13.1/npm 12.2.3,
backend builds/types Node 24; only Catalogue is deployed. No sibling code/table access.

Native/seed SDK uses explicit loopback; Lambda uses verified
http://localhost.localstack.cloud:4566. Narrow read policy: GetItem table, Query
index, no Scan/writes; IAM denial is untested. GSI eventual consistency/status
partition scaling trade-offs are documented in architecture. Terraform owns
resources, separate conditional seed owns fixture inserts.

Keep state while resources exist, provider/dependency locks in source and local
outputs/private configuration ignored. Future AWS needs separate root/state.
Expanded teardown guards are unit-tested; do not destroy this retained table
just to verify checks. Earlier recreation is not backup/restore evidence.
Reservation/Ticketing, identity, queues, frontend hosting, metrics, CI/CD, scaling,
recovery and actual AWS deployment remain future work.

References: [LocalStack Terraform](https://docs.localstack.cloud/aws/connecting/infrastructure-as-code/terraform/),
[REST](https://docs.localstack.cloud/aws/services/apigateway/),
[endpoint access](https://docs.localstack.cloud/aws/customization/networking/accessing-endpoint-url/).
