# AWS pilot Terraform root

Separate state/provider lock from `infra/local`. Use `npm run aws:infra -- ...`
from the repository root; read [the operating guide](../../docs/aws-pilot.md).
Safe templates are `target.example.json`, `access.example.txt` and
`config.example.txt`. Actual credentials/config/target/plan/approval files belong
only in ignored `.local/aws/`. Never put secrets in Terraform variables or users.

Stage A supports init/fmt/validate and, with private operator inputs, a read-only
plan. Apply, seed, user setup, AWS web and reviewed destroy are Stage B operations.
The extended source declares 59 resources, including three HTTP services, a
Reservation publisher, four exclusive tables, two indexes, a standard queue/DLQ,
SQS mapping and Scheduler group/schedule/role. There is no frontend hosting or VPC.
All Lambdas use Node 24/x86_64 and unreserved concurrency -1.

Phase 5 historically deployed/tested 35 resources and removed them after separate
approval; retained AWS state owns zero resources. Phase 6 Stage A produces a fresh
59-creation plan only. It creates no apply approval, users, data or AWS resources.
Review the new exact target/hash/fingerprint before Stage B; old approvals and IDs
are invalid. State/backups/history remain. See [issuance design and operations](../../docs/ticket-issuance.md).
