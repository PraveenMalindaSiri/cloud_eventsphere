# Project status

The application design retains independent catalogue, reservation and ticketing services, five handler artifacts, five exclusive tables, Cognito group/owner enforcement, organiser event management, attendee history, asynchronous individual tickets and protected staff scan/manual entry with repeat denial. The reference assignment brief remains missing; full requirements acceptance cannot be inferred.

Phase 8F receipts record scoped removal of the interrupted application and its temporary delivery support. Genuine empty application state is serial 1121; original lineage, raw-byte backups and historical local states remain private. Empty authoritative bootstrap state serial 42 is history, not an active prerequisite. These are historical receipts, not AWS calls repeated by Phase 8G.

Phase 8G replaces active cloud delivery orchestration with PowerShell Deploy.ps1/Destroy.ps1, native local Terraform state and direct frontend publication. GitHub performs credential-free CI only. The [operator guide](aws-session.md) explains setup and limitations. Historical phase evidence and private inputs/backups remain intact.

The new workflow requires separately authorized live deployment, registration/email/auth checks, organiser ownership, reservation/ticket issuance and protected staff entry checks, followed by teardown and recreation rehearsal. No Phase 8G live result or GitHub CD acceptance is claimed by offline tests.
