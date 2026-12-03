# AWS pilot Terraform root

Separate state/provider lock from `infra/local`. Use `npm run aws:infra -- ...`
from the repository root; read [the operating guide](../../docs/aws-pilot.md).
Safe templates are `target.example.json`, `access.example.txt` and
`config.example.txt`. Actual credentials/config/target/plan/approval files belong
only in ignored `.local/aws/`. Never put secrets in Terraform variables or users.

Stage A supports init/fmt/validate and, with private operator inputs, a read-only
plan. Apply, seed, user setup, AWS web and reviewed destroy are Stage B operations.
The registration follow-up source declares 81 resources, including three HTTP services, a
Reservation publisher, five exclusive tables, three indexes, a standard queue/DLQ,
SQS mapping and Scheduler group/schedule/role. There is no frontend hosting or VPC.
The entry table and explicit staff POST/integration/invoke permission originated
in Phase 7A preparation. Combined Phase 7C deployment/acceptance and its separately
approved 81-resource teardown subsequently completed. Current AWS state is retained
with zero resources; a future session needs fresh target/plan approval. See
[entry design](../../docs/ticket-entry.md).
All Lambdas use Node 24/x86_64 and unreserved concurrency -1.

Phase 5 historically deployed/tested 35 resources and removed them after separate
approval. Phase 6 Stage A prepared a 59-creation plan; Stage B applied that exact
approved plan and verified real Cognito, automatic issuance, duplicates, bounded
mapping recovery and operator UI. The user then approved the exact 59-deletion
plan; guarded teardown completed. Retained AWS state owns **zero resources**;
the consumed approval and deployment gate were removed. A fresh deployment needs
a new reviewed plan/approval and fixtures/users, never the deleted gateway/pool IDs.
State/backups/history remain. Old approvals and gateway/pool IDs cannot be reused.
See [current results](../../docs/PROJECT_STATUS.md) and
[issuance operations](../../docs/ticket-issuance.md).

Phase 7B prepares the existing-table owner GSI, exact same-service writes,
Catalogue Cognito configuration/private Reservation base, and explicit
Catalogue POST/PUT plus Reservation POST/PUT integrations/permissions. Existing
read proxies use GET. No Phase 7B cloud plan, approval, users or deployment.
The future private helper requires a second organiser (organiser-b) among five
exact usernames. See [organiser operations](../../docs/organiser-management.md).

The fifth independently packaged function is Cognito authentication support, not
a fourth core API. Its function/role/log dependency chain has no pool reference;
separate exact-pool group-add IAM/invoke resources avoid a cycle. See
[registration settings, verified-email admin compatibility and recovery](../../docs/attendee-registration.md).
Do not reuse pre-registration four-artifact plans or execute cloud work in this part.
