# AWS application safety and operation

Follow the [operator guide](aws-session.md) for actual commands. Infrastructure remains in `infra/aws`: five Node 24/x86_64 Lambda artifacts, five exclusive DynamoDB tables and 91 application resource addresses. Service ownership, verified Cognito group/subject checks, organiser isolation and ticket entry protection are unchanged.

The PowerShell commands require the explicit project-local `eventsphere-pilot` profile and `.local/aws/target.json`, compare STS with the configured complete account, and isolate inherited credentials/endpoints/workspaces/proxies. The provider allows only that account. No credentials appear in Terraform variables or frontend public settings.

One authoritative local state lives at `.local/aws/application/terraform.tfstate`. Its preserved lineage is bound by `origin.json`; state, backup and plans are private. Isolated initialization metadata prevents accidental use of old cloud backend metadata. Preserve state while resources exist; never restore an old empty checkpoint over a deployment. Ordinary Terraform locking and one operator at a time are required.

Deploy shows and validates a native plan before explicit confirmation. Destroy inventories exact state-owned runtime objects before confirmation, rechecks them before mutation, applies a saved native destroy plan, then checks empty state and resource absence. Unknown objects, versioned frontend storage, foreign schedules, missing identities and changed state stop the command. There is no automatic retry or rollback.

Application destruction loses DynamoDB records and Cognito users. State backups describe infrastructure; they are not application-data backups. See the operator guide for separate synthetic setup and live acceptance checks. Offline source checks do not prove live deployment or business/security acceptance.
