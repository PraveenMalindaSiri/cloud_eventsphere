# Manual AWS session runbook

Phase 8D implements source preparation only. **No bootstrap, migration, GitHub
configuration, manual delivery or cleanup has been live-accepted.** Do not execute
this guide until a later bounded setup/cloud handoff authorises it. Credential-free
[CI](ci-cd.md) remains independent and runs on ordinary main pushes/PRs.

The operator uses Node 26.13.1/npm 12.2.3, Terraform **1.16.3**, AWS CLI v2 and the
existing project-only `eventsphere-pilot` profile. No global `aws configure`,
default/SSO/process profile, IAM user or human access key in GitHub secrets is
needed. Use the existing private `.local/aws/target.json`, `credentials`, `config`
and optional `users.json`; never paste their contents into chat or logs.

The application provider lock records verified AWS 6.74.0 package hashes for
both `linux_amd64` runners and `windows_amd64` operators. Keep runtime init
`-lockfile=readonly`. When reviewing a provider-version/platform update, generate
the lock in a disposable source-only directory with
`terraform providers lock -platform=linux_amd64 -platform=windows_amd64` and review
its signed-package results before replacing the tracked application lock. Do not
enable checksum bypass or let delivery mutate a frozen lock. An init may install
a signed ZIP using a `zh` hash yet leave the platform's unpacked `h1` unrecorded
under readonly mode, causing a later command to reject the cached package.

There are four separate ownership groups: permanent source/GitHub CI settings;
temporary laptop-owned bootstrap support; the 91-address application; and private
local backups/history. The runner never manages bootstrap resources. Application
code, service ownership, auth/QR/scanner protections and Node 24/x86_64 remain.

## One path through a later authorised session

Run PowerShell commands separately from the repository root. Edit JSON privately
between commands; examples contain placeholders and intentionally fail validation.
Keep the original operator root for later backup/bootstrap steps:

```powershell
$sessionRepository = (Get-Location).Path
```

1. **Prepare and verify inputs.** Confirm local `main`/origin metadata, personal
   account, ap-south-1 and application prefix eventsphere-praveen-pilot against the
   private target. Do not infer the account from its ending 7132. Obtain current
   temporary operator credentials through the existing account process. Install
   the locked dependencies:

   ```powershell
   npm ci
   ```

   Copy the non-credential setup template:

   ```powershell
   Copy-Item infra/bootstrap/session.example.json .local/aws/session.json
   ```

   Fill actual repository and owner IDs, verified main-branch OIDC subject format,
   preserved state lineage, exact support bucket and role ARN. IDs/subject must
   come from the actual GitHub repository/organisation settings or official
   authenticated repository/OIDC information in that later authorised stage.
   Newer subjects can be `repo:OWNER@ID/REPO@ID:ref:refs/heads/main`; verified legacy
   subjects can omit IDs. Set `subjectVerified: true` only after verification.
   PR/fork/environment subjects are rejected. Use an existing shared GitHub OIDC
   provider by explicit ARN; otherwise confirm none exists before choosing null.
   The wrapper refuses to adopt an existing unowned provider/bucket.

   Exact names are `<prefix>-<account>-<region>-session` and
   `arn:aws:iam::<account>:role/<prefix>-github-delivery`. Keep the complete target
   and operational records private. No actual account digits or IDs are supplied
   by source preparation.

   Prepare the private operation/review request:

   ```powershell
   Copy-Item infra/bootstrap/request.example.json .local/aws/session-request.json
   ```

2. **Review/apply temporary bootstrap.** With a fresh `reviewId` such as
   `bootstrap-001`, initialise only its separate project-local backend:

   ```powershell
   npm run aws:session -- bootstrap-init
   ```

   Bootstrap state/data stays in `.local/aws/bootstrap/`; it never joins the
   application backend. Create a saved bootstrap plan:

   ```powershell
   npm run aws:session -- bootstrap-plan
   ```

   Read `.local/aws/bootstrap/reviews/<reviewId>/apply.tfplan.json` privately.
   Review target, exact addresses/names, bucket policy, OIDC subject, complete role
   trust/permissions and source fingerprint. Copy its exact plan hash/fingerprint
   and `account/region/prefix` into the private request only after explicit
   approval. Apply that saved plan:

   ```powershell
   npm run aws:session -- bootstrap-apply
   ```

   There are eight support resources when reusing a shared provider, nine when
   creating an owned provider: bucket, public block, ownership, versioning,
   SSE-S3, TLS/encryption bucket policy, deployment role, inline policy and optional
   provider. No application resources are added here. The bucket has
   `force_destroy=false`. See IAM limitations below before approval.

   In the later authorised GitHub setup, configure only two non-credential
   repository variables: `EVENTSPHERE_TARGET` (validated target JSON) and
   `EVENTSPHERE_SESSION` (validated session JSON). These identify the target;
   they contain no AWS keys, tokens or passwords. Their names can remain after
   removal; refresh/validate values when support is recreated. GitHub setup must
   use the reviewed repository/main subject, read permissions and scoped OIDC
   role. No repository/environment protection or paid feature is mandatory.

3. **Back up/migrate once, or reconnect the same state.** First privately verify
   the original `infra/aws/terraform.tfstate` and backup, including lineage/serial
   and SHA256. Phase 8D's local baseline was empty serial 1103; this does not prove
   current AWS absence. For initial migration, put `stateFile` equal to
   `infra/aws/terraform.tfstate`, its exact `stateSha256`, and a new `reviewId`
   in the private request. The automatic migration path accepts only a verified
   empty state. Run:

   ```powershell
   npm run aws:session -- state-migrate
   ```

   Terraform skips copying truly empty states during `init -migrate-state`.
   The empty-state controller instead copies configuration and original bytes to
   a fresh ignored migration directory, acquires the existing conditional
   operation lease, and successfully initialises/validates that disposable S3
   backend with `init -reconfigure`. An init error stops processing; there is no
   failure-triggered upload fallback.

   It then conditionally acquires the exact native `.tflock`, refuses existing
   state/version/delete-marker history, rechecks the source bytes and creates only
   `application/terraform.tfstate` with `If-None-Match: *`, expected bucket owner,
   AES256 and SHA256 checksum. This transfers the verified original file without
   serial/lineage edits or JSON reserialization. A concurrent writer makes the
   conditional write fail rather than overwrite it. Downloaded bytes and exact
   state identity must match before the application root is connected; its pulled
   identity is checked again. Only this attempt's locks are released with their
   ETags. Original files, private copy and verification receipt remain preserved.
   No force-copy, state push or broad IAM change is involved.

   This remains a separately authorised live action. Retain failed migration
   directories and use a fresh review ID after reviewing the failure. An uncertain
   write or verification failure must be inspected, never automatically retried
   or deleted; an existing destination stops initial transfer, even when empty.

   When state already exists in the session bucket, use:

   ```powershell
   npm run aws:session -- state-connect
   ```

   This uses `init -reconfigure` after verifying the existing remote state; it
   cannot copy a local state or invent a new one. Both laptop and runner use
   exactly `application/terraform.tfstate`, default workspace, encryption and
   native `use_lockfile=true`. The exact sibling key `.tflock` is the Terraform
   lock, while `sessions/` holds private continuity/operation leases. Local
   deployment fallback must use this shared backend. Do not use the old bare
   `aws:infra init`, force-unlock, manual lineage/serial edits or another state for
   the same prefix. Existing Terraform metadata can remain; no state migration
   was performed during source preparation.

4. **Choose a passed CI revision and request a plan.** First commit/push the
   separately reviewed Phase 8D source and obtain its own successful main-push CI
   run. The Phase 8C run 48963922932/attempt 1 is historical CI acceptance, not
   selectable delivery configuration or AWS approval.

   In GitHub Actions select **Manual AWS session**, branch **main**, operation
   **plan**, reference `<successful-CI-run-id>:<attempt>`. Leave approval fields
   empty. No ordinary push/PR deploys. The job validates same repository/workflow,
   successful main push, non-expired exact artifact name/attempt and all five
   sizes/hashes; it rejects PR/test-merge/foreign packages and revisions predating
   this implementation. Backend ZIPs are restored, never rebuilt for apply.

   Read the small job summary: session `run-N-N`, revision, resource actions,
   plan SHA256, source/artifact fingerprint and expiry. Put that session ID in
   `reference` in the private request, then download the full review:

   ```powershell
   npm run aws:session -- inspect
   ```

   Review the frozen source, original manifest and complete private
   `saved-plan-review.json` under the printed `.local/aws-session/inspected/` path.
   This read-only operation creates no apply approval. Raw plans/source recovery
   bundles/state never go to GitHub artifacts.
   Dispatch is not approval of an unseen plan. Plan lifetime is 24 hours.

5. **Request exact apply, then test manually.** Dispatch operation **apply** with
   the plan session ID, exact reviewed `plan_sha256`, `fingerprint` and private
   `target_confirmation` (`account/region/prefix`). A changed target, fingerprint,
   plan, state lineage/serial/content, consumed or expired plan is rejected. Apply
   uses the frozen revision/packages and saved plan at the same service-relative
   ZIP paths and `.local/aws-session/work/` locations. Terraform retains stale
   plan/locking checks; new credentials are obtained on every dispatch.

   Fresh validated owned outputs drive the web build/publication. The asset
   manifest and journal are stored privately before first upload and after each
   verified object/invalidation boundary. One publication history persists across
   updates. The returned public URL and bounded checks cover direct frontend
   paths, API health and unauthenticated protected-route 401 only. The synthetic
   CI web build is never published. No automatic seed, users, email, weather,
   load or browser/business acceptance runs.

   Optional, separately authorised operator steps use the frozen deployed source.
   Set the private request's `reference` to the deployed apply session, then:

   ```powershell
   npm run aws:session -- recover
   ```

   Change into the exact ignored recovery path printed by that command:

   ```powershell
   Set-Location -LiteralPath '<printed-recovery-workspace>'
   ```

   Recovery copies the existing local profile privately, restores the deployment
   marker/history and connects the same shared state; it performs no apply or
   business action. Install the frozen revision's dependencies:

   ```powershell
   npm ci
   ```

   Only if seeding is authorised, build its two operator CLIs (these commands do
   not repackage or replace the accepted function ZIPs):

   ```powershell
   npm run build --workspace @eventsphere/catalogue
   ```

   ```powershell
   npm run build --workspace @eventsphere/reservation
   ```

   Then retain the existing guarded commands:

   ```powershell
   npm run aws:infra -- seed
   ```

   ```powershell
   npm run aws:infra -- users
   ```

   Keep passwords in existing private `users.json`. Choose actually future event
   dates; do not reset consumed inventory or manufacture timestamps. Follow
   [AWS acceptance](aws-pilot.md) for both signup groups/email, owner/role denials,
   booking replay/races/history, automatic tickets, individual QR/manual/physical
   scanner entry and repeat denial, sticky/date UI and six direct routes. Local
   optional `aws:infra -- web` also uses the shared deployed state.

6. **Review and remove the application separately.** Dispatch **destroy-plan**
   referencing the deployed apply session. It reloads that revision/packages,
   marker and publication history, reads owned outputs/inventory and produces a
   fresh saved removal plan and exact frontend cleanup digest. This works after
   seven-day CI artifact expiry because private continuity includes source and
   packages. Review its real plan/target/objects, then dispatch **destroy** with
   the removal plan session ID, plan SHA256, fingerprint, target confirmation and
   `cleanup_sha256`. Only approved frontend objects are removed; the saved plan
   removes application resources, verifies exact owned absence and records empty
   state/outputs. Bootstrap remains. A 150-minute job timeout and non-cancelling
   one-target concurrency group allow CloudFront waits; native state locking
   remains enabled. Partial failure remains billable and requires inspection.

7. **Download/verify operational backup locally.** Set a new `reviewId` such as
   `cleanup-001` in the original operator repository and return there:

   ```powershell
   Set-Location -LiteralPath $sessionRepository
   ```

   Then run:

   ```powershell
   npm run aws:session -- backup
   ```

   The command first checks the shared state is empty and no Terraform lock
   exists. It acquires a maintenance operation lease, reviews a bounded exact
   version/delete-marker inventory, downloads every object version and verifies
   bytes/checksums, and saves latest empty application state plus bootstrap
   state/backups to `.local/aws-session/backups/<reviewId>/`. Private session
   bundles contain frozen source, Lambda ZIPs, saved plans, review, deployment
   marker and frontend manifests/journals/assets, with per-member hashes. No
   credentials, tfvars, provider cache or unrelated private inputs enter bundles.
   Back up existing private operator inputs/history through the existing private
   account process separately; a source ZIP is not an operational backup.

   Bootstrap cleanup compares the current remote state with the exact original
   object retained under `objects/` in that verified backup, not with Terraform's
   pulled `application.tfstate` representation. The latter can reorder
   `check_results` without changing the original remote state. Cleanup selects the
   inventory's reviewed current state version, requires exactly one matching
   manifest file and metadata, and verifies its safe path, SHA256, size, lineage,
   serial and empty resources/outputs. The latest remote version ID and downloaded
   bytes must match that original object exactly. No arrays are sorted/ignored,
   and a changed remote object, version or backup still stops removal. Existing
   interrupted-cleanup journal rules remain required if state was already removed.
   Keep both representations and all manifests/hashes unchanged.

8. **Review/remove support from the laptop.** The maintenance lease blocks new
   runner operations. With the same `reviewId`, create the bootstrap removal plan:

   ```powershell
   npm run aws:session -- bootstrap-destroy-plan
   ```

   Review `.local/aws/bootstrap/reviews/<reviewId>/destroy.tfplan.json`, the
   private backup manifest and every version/delete marker. Copy exact plan hash,
   fingerprint, target confirmation and cleanup digest into the private request
   after separate approval. Then run:

   ```powershell
   npm run aws:session -- bootstrap-destroy
   ```

   It re-verifies local backup bytes/state and current remote inventory, deletes
   only approved versions (each key's history before its current version/marker,
   with the current maintenance lease last), applies the same bootstrap destroy plan,
   checks bucket/role/owned-provider absence and empty bootstrap state, and
   retains a receipt. Shared providers/unrelated resources remain. No blanket
   force-destroy, recursive cloud delete or runner self-removal is used. Once
   state versions are deleted, jobs cannot reconnect/invent an empty backend.
   Keep all local backups, original state and operational evidence.

9. **Recreate explicitly next time.** Review/create bootstrap again from its
   preserved empty local state; verify/refresh setup and GitHub variables. To
   reconnect removed application state, select the previous verified
   `.local/aws-session/backups/<backupId>/application.tfstate` as `stateFile`,
   privately confirm its SHA256 and lineage, and use `state-migrate` with a fresh
   `reviewId`. It migrates that actual empty state without replacing the original
   local checkpoint. Then choose a new accepted CI revision and obtain a fresh
   plan/approval. A runner without trust/backend cannot recreate its own access;
   this is intentionally not a zero-bootstrap deployment button. CI continues.

## Recovery and private review

The controller emits fixed `Session phase` start/completion messages and safe
failure phase/reason codes to the job log, including preparation before the first
private checkpoint. Reasons are bounded categories, not raw exception text,
environment values, state, plan or credential output. The deepest recorded phase
is retained through outer wrappers; cleanup/checkpoint failures cannot erase an
earlier logged failure. GitHub read denials are distinguished from AWS CLI access
denials only when their actual response/code establishes that category. Terraform
and other subprocess failures remain generic command categories; do not infer an
IAM denial from them. Unknown errors report `operation-failed`.

For an older run with only the legacy generic failure message and no checkpoint,
the exact historical stage/cause may be unrecoverable. Preserve its log and report
that limit. Diagnostics do not authorise a retry, IAM change or bypass; a later
separately authorised run must use reviewed source and a fresh operation ID.

Terraform subprocess failures now retain numeric exit status (or null), an
allowlisted termination signal and at most 16 KiB of redacted stderr. Stdout,
exception messages, arguments and environment dumps are excluded. Known secret
environment values/encodings, private account/lineage, token/key patterns, URLs
and structured state/plan content are removed; read diagnostic text privately.
After exact STS identity verification, runner failures upload via the existing
owner-bound AES256/checksummed private writer to
`sessions/run-N-N/diagnostics/<sha256>.json`, independently of checkpoint creation.
Public output contains only safe diagnostics and this retrieval key.

Use the existing project-profile `getPrivate` reader with that exact key to save
the JSON under `.local/`; verify its SHA256 equals the filename before private
inspection. No `latest.json` pointer or workflow artifact is required. Do not
print diagnostic contents into chat/public logs. Local-mode or pre-authentication
failures retain `.local/aws-session/diagnostics/<sha256>.json`; no upload occurs
before identity verification. If upload/storage fails, a safe unavailable/local
reference message is emitted and the original Terraform failure still propagates.
Runner-local files alone cannot survive cleanup when remote storage is unavailable.
Exact diagnostic-key versions are included in normal reviewed backup/removal.

The same bounded private writer also covers the child `aws-deploy` command and
its inner Terraform failures. The child captures original Terraform status and
stderr before its safe wrapper replaces the error. Post-plan processing records
an allowlisted phase (`plan-json`, `plan-review`, `plan-fingerprint`,
`plan-state-check`, or `plan-metadata`), error type/code, a bounded redacted first
message line and a source-file/line location when available. JSON parse errors
never retain the offending input. Stdout, argument lists, environment dumps and
unrestricted stacks are excluded. The child CLI emits only a safe failure category
and private retrieval references; the parent forwards only exact references for
the current run and independently records the child exit status/redacted stderr.
Both writers require their own verified identity before uploading. Storage failure
retains a local reference when possible and does not replace the original failure.

For a post-plan failure, preserve the checkpoint/binary plan first. Replay the
actual controller offline with injected command/API responses and the retained
plan JSON in a separate disposable fixture. A binary that decodes and passes the
review guard does not prove all later fingerprint/state/metadata steps succeeded.
Do not reconstruct operational approval metadata for a failed session. A replay
that passes establishes only that the failure was not reproduced with those
inputs; request separately reviewed diagnostics/source and a newly authorised
attempt rather than guessing an IAM denial or retrying automatically.

Use `.local/aws/session-request.json` for laptop-only delivery with
`operation`, `operationId` (unique `run-N-N`), `reference`, and the same exact
approval fields in camelCase (`planSha256`, `fingerprint`, `targetConfirmation`,
`cleanupSha256`). `npm run aws:session -- run` uses the local profile and shared
state and restores private records into a fresh ignored directory. No GitHub
token or API is needed for apply/removal recovery; selecting a new CI plan does
need read-only GitHub access. Frozen backend plans made in runner mode have no
credential file paths/keys; local explicit environment files provide fallback
authentication for saved-plan replay. Canonical relative ZIP paths are retained.
Laptop-created plans also use canonical relative profile-file paths from
`infra/aws`, so restoring into another ignored workspace does not pin an earlier
workspace's absolute credential paths. Credential contents are never plan inputs.

Interrupted apply/destroy plans are consumed before mutation. Never rerun them:
inspect checkpoints/current owned state and create a fresh reviewed plan. For
partial frontend publication, the restored workspace keeps the exact manifest,
assets and journal; the existing guarded `frontend:publish` can resume that history
after local connection/ownership verification. An uncertain invalidation is not
submitted again; inspect its retained ID/status before recovery. A fresh plan for
the same accepted source can preserve existing publication history. Physical
browser/business acceptance still belongs to the operator.

If the first apply failed before writing `deployment-review.json`, request
`destroy-plan` for that interrupted apply session. The wrapper validates the
retained all-create saved plan, original review/source/artifact fingerprint,
frozen revision, lineage and actual partial state. It prepares a new removal plan
for only the resources that state owns, without requiring complete outputs or
inventing a successful deployment marker. Missing originating records, foreign
names/providers/ARNs, changed state/plans and unreviewed frontend objects stop
recovery. This path permits only an unpublished empty frontend bucket; existing
publication history requires its normal deployment records. Review the actual
partial resource inventory, saved plan and empty-object cleanup digest before a
separate `destroy`. The wrapper verifies those exact resource identities absent
and resources/outputs empty before writing a removal receipt.

An interrupted operation lease is not a Terraform lock. Only after confirming
the job has stopped, put its reviewed `lockSha256`, `acknowledgeNoRunningJob: true`
and fresh `reviewId` in the request and use `npm run aws:session -- support-unlock`.
It verifies no Terraform lock exists, preserves the reviewed lease and deletes
only that ETag. Never force-unlock an active Terraform operation.

If support cleanup partially deletes versions or Terraform partially removes
bootstrap, retain its journal and local state/backups. Use a fresh `reviewId`, set
`backupId` to the original verified backup and `previousReviewId` to the interrupted
cleanup review, then request a fresh `bootstrap-destroy-plan`. Only missing
versions explicitly recorded by that journal are accepted. A persisted pending
deletion may account for a lost response only for the exact next reviewed safe
version; every other remaining object and metadata field must still match.
New/unexpected objects stop removal. Review the new plan and remaining-inventory digest before
`bootstrap-destroy`. Do not claim success until owned absence checks pass. If
inventory exceeds 1,000 versions or recovery records are missing, stop and review
a specifically bounded recovery extension; do not bypass the guard.

Inventories and backups retain and validate `IsLatest` for both versions and
delete markers, with exactly one reviewed current entry per key. Version IDs are
opaque identifiers, not timestamps. All superseded entries for a key are deleted
before its current entry, so interruption cannot uncover an older lock or state.
The current maintenance lease is removed only after every other reviewed version,
including its own history. Each exact next deletion is journalled before its API
call and acknowledged afterwards. Resume still requires a fresh saved plan,
remaining-inventory digest and exact approval. Backups/reviews made without this
metadata cannot be guessed or upgraded in place; obtain a fresh verified backup
and review before removal. Active-lock and unknown-inventory guards still apply.

## IAM scope and live limitations

The runner can manage only the six named application roles, five function names,
five table names, two queues, exact schedule/group, exact frontend bucket and
scoped service ARNs. `iam:PassRole` is restricted to five Lambda roles/Lambda and
the scheduler role/Scheduler. There is no IAM managed-policy attachment, runner
role/trust modification, support bucket deletion, seed/user/data-write or public
backup permission. Support access is state read/write, exact lock read/write/delete
and private records read/write. Native state itself has no runner delete grant.
`s3:ListBucket` is granted only on the exact dedicated support bucket without an
`s3:prefix` condition: HeadBucket does not supply one, and Terraform 1.16.3 also
lists `env:/` to discover workspaces. This metadata permission does not grant
object reads/writes for another workspace or any other bucket. Object grants
remain on the exact default state/lock keys and session records.

Normal native locking leaves historical versions and delete markers at
`application/terraform.tfstate.tflock`. Support backup records those exact versions
and removal reviews their IDs alongside other objects. An active current lock is
rejected by both the owner-bound HEAD check and latest-version inventory check;
it is never cleared by backup/removal. Lock content can be fetched for backup only
by an explicit historical version ID. Unknown keys or changed inventory still
stop cleanup. Recheck no active lock before support removal.

Some provider operations cannot be restricted by a future generated ID/name in
advance. API Gateway REST resource paths are region-scoped and generated-ID
wildcards remain; event mappings and distributions use account-scoped generated
IDs. Cognito pool mutations require the Project resource tag. STS identity,
log-group discovery, Cognito create/domain discovery and global CloudFront
OAC/cache/response-policy APIs use explicitly listed actions with Resource `*`
where those APIs require it. These exceptions are not blanket `iam:*`, `s3:*`
or AdministratorAccess grants. Application allowlist, names, source/plan hashes,
owned outputs, exact reviews and manual-only trust remain mandatory. The policy
and OIDC/backend/provider behavior require real least-privilege validation later;
report a specific denied action for scoped review, never silently widen access.

No guaranteed maximum bill/free-tier allowance is promised. Resources remaining
after a failed or interrupted run may continue billing. No current live absence
claim follows from source tests or an empty local file alone.
