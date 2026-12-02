# AWS pilot Terraform root

Separate state/provider lock from `infra/local`. Use `npm run aws:infra -- ...`
from the repository root; read [the operating guide](../../docs/aws-pilot.md).
Safe templates are `target.example.json`, `access.example.txt` and
`config.example.txt`. Actual credentials/config/target/plan/approval files belong
only in ignored `.local/aws/`. Never put secrets in Terraform variables or users.

Stage A supports init/fmt/validate and, with private operator inputs, a read-only
plan. Apply, seed, user setup, AWS web and reviewed destroy are Stage B operations.
The source declares 35 resources with no AWS frontend/Ticketing/queue/VPC scope.
No resource creation has been performed by Stage A; static validation is not a
successful authenticated AWS plan or live IAM/Cognito proof.
