# AWS Terraform root

This is the sole active application Terraform root: 91 addresses, five Node
24/x86_64 handlers and five exclusive tables. The architecture and business
permissions are unchanged. See the [operator guide](../../docs/aws-session.md).

Run scripts/Deploy.ps1 or scripts/Destroy.ps1 from the repository root with current
AWS authorization. Native plans are shown before interactive confirmation.
Deploy includes backend packages, actual auth/hosting output checks, frontend
publication and invalidation. Destroy reviews exact owned runtime objects before
cleanup and verifies empty state and bounded resource absence afterward.

Private target/profile inputs remain in ignored .local/aws/. Placeholder templates
are target.example.json, access.example.txt and config.example.txt. The single
authoritative state is .local/aws/application/terraform.tfstate, with preserved
lineage/origin and backups. Isolated local-backend metadata rejects stale shared
backend initialization. Do not restore historical state over a live deployment.

GitHub performs CI only, without credentials or hosting. Use npm run check and
npm run check:terraform for offline checks; validation uses backend-disabled
initialization. The old approval-file/controller process is retired. Phase 8F
removed the application/support and preserved genuine empty serial 1121; a new
PowerShell live rehearsal remains pending. These are historical receipts, not a
new AWS absence check.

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
