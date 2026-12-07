# AWS Terraform root

Phase 8A Stage D completed the approved hosted/auth/email/browser/physical-scanner acceptance scope, then its separately approved teardown removed six exact frontend objects and all 91 owned resources. The retained AWS state owns zero resources/outputs, keeps its original lineage and advanced from serial 827 to 919. These are historical receipts, not a new live absence check. Phase 8B Stage A retires project LocalStack source support; AWS state/history, private operator inputs and earlier evidence are preserved. No application is currently retained live. New bundles require a fresh reviewed plan/artifact set and bounded AWS acceptance before deployment can be treated as verified. CI/CD is not implemented or activated.

Use `npm run aws:infra -- ...`
from the repository root; read [the operating guide](../../docs/aws-pilot.md).
Safe templates are `target.example.json`, `access.example.txt` and
`config.example.txt`. Actual credentials/config/target and the approval file stay
in ignored `.local/aws/`. Phase plans/reviews use their validated ignored stage
directory. State/history retain their established locations. Never put secrets in
Terraform variables or source.

Stage A supports init/fmt/validate and, with private operator inputs, a read-only
plan. Apply, seed, user setup, AWS web and reviewed destroy are Stage B operations.
The current source declares 91 resources, including three HTTP services, a
Reservation publisher, five exclusive tables, four indexes, a standard queue/DLQ,
SQS mapping and Scheduler group/schedule/role, plus ten private S3/CloudFront
hosting resources. There is no VPC. See [hosting workflow](../../docs/frontend-hosting.md)
for exact source/build fingerprints, publication journals and object cleanup.
The entry table and explicit staff POST/integration/invoke permission originated
in Phase 7A preparation. Combined Phase 7C deployment/acceptance and its separately
approved 81-resource teardown subsequently completed, leaving zero resources at
that historical stopping point. Phase 8A Stage B then applied the separately
approved 91-creation plan and published the reviewed web source. Its separately
approved teardown then removed the three exact frontend objects and all 91
resources. The retained state owns zero resources with lineage/history preserved;
accepted results remain historical. A future deployment needs a fresh reviewed
plan and outputs. See
[entry design](../../docs/ticket-entry.md).
All Lambdas use Node 24/x86_64 and unreserved concurrency -1.

## Historical earlier phases

Phase 5 historically deployed/tested 35 resources and removed them after separate
approval. Phase 6 Stage A prepared a 59-creation plan; Stage B applied that exact
approved plan and verified real Cognito, automatic issuance, duplicates, bounded
mapping recovery and operator UI. The user then approved the exact 59-deletion
plan; guarded teardown completed. At that stopping point state owned **zero resources**;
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
Do not reuse pre-registration four-artifact plans. Execute only the cloud work
covered by the user's current exact target/plan and operation authorisation.
