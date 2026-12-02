# AWS pilot Terraform root

Separate state/provider lock from `infra/local`. Use `npm run aws:infra -- ...`
from the repository root; read [the operating guide](../../docs/aws-pilot.md).
Safe templates are `target.example.json`, `access.example.txt` and
`config.example.txt`. Actual credentials/config/target/plan/approval files belong
only in ignored `.local/aws/`. Never put secrets in Terraform variables or users.

Stage A supports init/fmt/validate and, with private operator inputs, a read-only
plan. Apply, seed, user setup, AWS web and reviewed destroy are Stage B operations.
The source declares 35 resources with no AWS frontend/Ticketing/queue/VPC scope.
Stage A did not create resources. Stage B deployed/tested 35 resources using
unreserved Lambda concurrency (-1), then removed exactly those resources after
separate destroy-plan approval. Owned-resource absence and zero resources in
the retained Terraform state were verified. State/backups/history remain; do not
delete them. A future deployment needs a fresh reviewed plan and approval, then
fixture/user setup. See project status for actual checks and current limits.
