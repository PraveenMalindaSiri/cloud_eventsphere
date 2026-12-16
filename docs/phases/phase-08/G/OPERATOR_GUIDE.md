# EventSphere operator guide

GitHub performs automated CI. A student runs the PowerShell commands below for
scripted manual deployment and teardown. No AWS hosting is needed for CI.
These commands create billable resources only when deliberately run with current
authorization. The new process still needs a separately authorized live rehearsal.

## Prepare once

Use Windows PowerShell **5.1**, Node **26.13.1**, npm **12.2.3**, Terraform
**1.16.3** and AWS CLI **v2**, available on PATH. The application AWS provider is
locked to **6.74.0**. Run from the repository root, including when its path has spaces.
No Docker, LocalStack, deployment role or extra AWS service is required.

Keep private setup together under `.local/aws/`:

- `target.json`: copy `infra/aws/target.example.json`; enter the full personal
  account ID, chosen region and unique project prefix. Keep
  `personalAccountConfirmed: true` and `reservedConcurrency: -1`.
- `credentials` and `config`: use the existing `eventsphere-pilot` profile only;
  templates are `infra/aws/access.example.txt` and `config.example.txt`.
  The config region must equal the target. Renew temporary keys privately using
  your account's existing process. Never paste them into source or chat, run global
  `aws configure`, or add default/SSO/process/role profiles.
- `application/terraform.tfstate` and `application/origin.json`: retain these
  together. This is the **one authoritative local application state**. The origin
  metadata binds its genuine lineage and minimum checkpoint. Do not edit it to
  make a different state pass validation.

The reviewed Phase 8F empty serial-1121 state was checksum-verified and copied
byte-for-byte into that working location. Original backups remain unchanged.
In a fresh clone, restore the **latest** genuine working state, its `.backup` if
present, and `origin.json` privately from your operator backup. Missing state fails
closed; scripts never invent a blank state or copy an older deployment over it.
For this original empty checkpoint, the verified SHA256 is
`2648a98e275f3be8bcf462befc5322bc3e69002a6489387d495a7922ab49b39f`.
Do not reuse that checkpoint after a newer deployment has advanced the state.

State/backups/plans remain ignored. Never run two operators at once or lose this
folder while resources exist. Back it up privately after each operation. Terraform
uses ordinary local state locking. GitHub never reads this state or credentials.
The old cloud backend has been removed; historical backend metadata and recovery
files remain archives. New commands use isolated
`.local/aws/application/terraform-data/` and reject an initialized foreign backend.
Do not run raw Terraform against stale initialization data in `infra/aws/.terraform`.

## Deploy the full application

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Deploy.ps1
```

The script validates private files/state, isolates AWS/Terraform environment
settings and displays the account, region and prefix. STS must confirm that exact
account. It installs locked dependencies once, builds/packages all five handlers,
initializes the intended local backend, validates it and **shows a Terraform plan**.
Nothing is created until you review that plan and type `yes` at the confirmation.
It applies that saved plan; it does not default to automatic approval or secretly
make another plan.

Terraform retains the existing five-Lambda/five-table/91-address architecture.
It creates CloudFront before deriving the hosted Cognito callback/logout URLs.
That dependency is already expressed in Terraform; there is no guessed URL or
second manual callback edit. Localhost callbacks remain configured as before.
After apply, the script reads actual outputs, verifies hosting/auth/bucket ownership,
builds the frontend with only validated public API/Cognito/CloudFront values,
uploads exact assets with checksum verification and `index.html` last, then submits
and waits for a CloudFront invalidation. Old hashed assets are retained until teardown.

The printed **Application URL** is the actual CloudFront origin. The browser uses
the same origin for `/api/*`; auth settings are built from current Terraform
outputs, not old IDs. Private outputs are in `.local/aws/application/outputs.json`.
No automatic fixtures or users are created.

## Separate, deliberate setup and checks

The following commands authenticate and act on AWS; run only when authorized:

```powershell
npm run aws:infra -- outputs
npm run aws:infra -- seed
npm run aws:infra -- users
npm run aws:infra -- publisher:run
npm run aws:infra -- publication:inspect res_<exact-reservation-id>
npm run aws:infra -- web
```

`seed` uses existing catalogue/reservation demo fixture logic without resetting
data. `users` is optional synthetic pilot setup: privately prepare
`.local/aws/users.json` using the names/password rules in `scripts/aws-user-input.mjs`.
It uses the existing attendee/organiser/venue-staff group assignments; do not invent
staff privileges, bypass verified token checks or use test identities in deployment.
Public registration/email confirmation is the ordinary attendee/organiser path.
`publication:requeue` accepts the same exact reservation ID only when a deliberate
publisher repair is warranted. None of these actions is part of every deployment.
`web` starts the existing localhost:5173 AWS-backed preview using current owned
outputs and the configured localhost callbacks. Ctrl+C stops Vite. Root `npm run dev`
remains a separate frontend-only preview without AWS calls.

With suitable separate accounts and future demo events, check:

1. Browse event dates/details and confirm sticky navigation behaves correctly.
2. Register/confirm email and sign in as attendee and organiser where appropriate.
3. Create/edit an event; verify another organiser cannot manage it.
4. Reserve and confirm; verify asynchronous ticket issuance and individual QR codes.
5. View booking history and check ownership isolation.
6. As venue staff, scan/enter a ticket; repeat entry must be denied. Attendees and
   unauthenticated browsers must not obtain staff access.

Health responses prove neither these business flows nor durable/security acceptance.
Record live results separately after the authorized rehearsal.

## Destroy the application

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Destroy.ps1
```

The script checks the same account/state, shows a native destroy plan and lists
runtime cleanup objects. Planning performs **no cleanup**. Read the warning:
**DynamoDB events, reservations, tickets and Cognito users will be removed**.
Type `yes` only when that entire removal is intended.

After confirmation it rechecks the unchanged state and exact runtime inventory,
deletes only known frontend asset keys in the state-owned, account/tag-verified
unversioned bucket, and any extra schedules whose exact group, publisher target
and execution role match owned state. The normal publisher schedule remains
Terraform-managed. The application currently creates no dynamic schedules in code;
an unexpected schedule, changed inventory, bucket version history or unknown object
key stops automatic cleanup for inspection. Prefix matching alone never authorizes
deletion. Then the script applies the reviewed native destroy plan and allows normal
CloudFront waiting to finish.

It requires zero application resources/outputs in the authoritative state and runs
bounded exact-identity absence checks for the reviewed resources. This proves the
reviewed scope, not whole-account emptiness. Inspect any separately created or
untagged resources manually; do not delete them by account-wide prefix scans.
An already-empty state returns a clear successful no-op without cloud cleanup;
that no-op itself is not a fresh live absence check.

Keep the empty working state/origin/backups and private profile files for recreation.
Run Deploy.ps1 again only after a fresh review of its new plan. Keeping Terraform
source or state does **not** back up users, events, reservations or tickets. Export
application data separately before destroy if it is needed; no automatic data
backup/restore is implemented by these deployment commands.

## Failures and recovery

Every native nonzero exit stops the script. No apply retry, rollback, automatic
destroy or state replacement occurs. Retain `.local/aws/application/` including
state, `.backup`, origin, private plan JSON/binary, outputs and runtime inventory.
Inspect the failed stage and console error. Do not force-unlock an active process.

- Build/init/plan failure: correct local inputs/tools; review a fresh run. No
  resource cleanup was authorized by a failed plan.
- Apply failure: preserve partial state. Inspect it and deliberately run Destroy.ps1
  for a new reviewed removal, or explicitly run Deploy.ps1 for a new inspected plan.
  Never replay a stale saved plan or restore an old empty state over partial state.
- Frontend upload/invalidation failure after successful apply: inspect actual
  outputs and objects. `npm run aws:infra -- publish` explicitly rebuilds/reuploads
  and invalidates using current outputs; it never retries Terraform apply.
- Runtime cleanup/destroy failure: retain inventory and state. Inspect any unexpected
  identity/object; deliberately run Destroy.ps1 for a fresh plan and confirmation.
  Do not broaden ownership rules or delete unrelated objects to make it pass.

## GitHub CI and remaining live rehearsal

Push/PR CI installs the lockfile, runs application/security/local tests and builds,
packages five Lambda artifacts, and validates only the application Terraform root
with its backend disabled and credentials isolated. Linux provider temporary paths
remain short. No AWS account, hosted application, OIDC token, deployment role or
private state is required. This is **automated CI with scripted manual deployment**.

The retired hosted delivery variables `EVENTSPHERE_TARGET` and `EVENTSPHERE_SESSION`
can be removed separately through GitHub settings after source review. No setting
values or secrets need to be copied here; this offline task changes no hosted settings.

Next, review these source changes, then separately authorize one Deploy.ps1 rehearsal,
the main-flow checks above, and Destroy.ps1. Live deploy/recreation/teardown acceptance
remains pending; offline checks alone do not complete Phase 8.
