# EventSphere CI/CD operating guide

This is the authoritative guide for the Phase 8E commands. CI checks source on
GitHub; manual delivery temporarily hosts the application on AWS. CI continues
when AWS is empty. The normal end of a testing/viva session is removal of both
the application and its temporary delivery support.

**Phase 8E is offline source preparation. Revised GitHub CI, live delivery and
latest-UI browser acceptance are pending.** The Phase 8D cleanup receipt dated
16 December 2026 records removal of the application scope and nine support
resources; this guide does not independently repeat those AWS checks. Original
empty application state (last locally inspected serial 1103), bootstrap state,
private inputs, backups and Phase 8D evidence remain historical recovery material.
Run cloud steps only in a separately authorised session, after reviewing this source.

Use Node 26.13.1, npm 12.2.3, Terraform **1.16.3**, AWS CLI v2 and the existing
project-only `eventsphere-pilot` profile. GitHub installs the pinned tools on its
disposable Ubuntu runner; laptop commands use installed tools. Keep the locks,
strict `.npmrc` policy and pinned actions. No human AWS keys belong in GitHub.

## Normal path

### 1. Check source; prepare private inputs on the laptop

From the repository root, run `npm ci`, then `npm run check`. The latter retains
lint/format, explicit types, contracts, application/offline safety tests, builds,
isolated Lambda verification and a synthetic frontend build. To also check the
Terraform configuration without credentials, run `npm run package:lambda:built`
and `npm run check:terraform`. The Terraform command copies only configuration,
locks and five packages into disposable `.local/verification/terraform/` paths,
initialises with `-backend=false -lockfile=readonly`, and validates both roots.
On Linux, provider temporary files use a short invocation-owned `.local/tf-*`
directory to leave room for Unix socket names; it is removed on success or failure.
Validation configurations, Terraform data and evidence keep their existing paths.
It also exercises saved-plan relocation/stale rejection using local built-in
Terraform resources. It never connects the real backend. Provider downloads need
registry access; validation is not an AWS plan.

Preserve existing private files. If setting up a clean clone, copy the safe
`infra/aws/target.example.json`, `access.example.txt`, `config.example.txt` and
`infra/bootstrap/session.example.json` templates into `.local/aws/` as
`target.json`, `credentials`, `config` and `session.json`. Edit them privately.
Use only the one named profile; renew temporary credentials through the existing
account process, never through chat or global `aws configure`.

The target file supplies the full personal account ID, region and prefix. The
reviewed personal target is account ending **7132**, **ap-south-1**,
**eventsphere-praveen-pilot**; obtain the full account from the existing private
target, never from its ending. Keep `personalAccountConfirmed: true` and
`reservedConcurrency: -1`. The config region must match. Credentials stay in the
project-local profile, with no default, SSO or credential-process fallback.

The session template requires the actual repository/owner IDs, verified main OIDC
subject, original application lineage, dedicated bucket and role. Verify these
from authenticated repository/OIDC information during authorised setup; do not
guess immutable IDs or mark an unverified subject as verified. Both verified
legacy and immutable subject formats are supported, restricted to this repository
and `refs/heads/main`, with audience `sts.amazonaws.com`. Reuse a shared OIDC
provider only by explicit ARN; set null only after confirming no provider exists.
The bucket is `<prefix>-<account>-<region>-session`; the role is
`arn:aws:iam::<account>:role/<prefix>-github-delivery`.

Run `npm run aws:session -- verify` to validate the project-local target, session
and profile structure without printing credentials or making AWS calls. This does
not prove credential validity. Authenticated commands subsequently verify STS and,
on GitHub, the exact assumed delivery role.

### 2. Create temporary delivery support on the laptop

Choose a fresh `reviewId` in private `.local/aws/session-request.json`, using
`infra/bootstrap/request.example.json` only as a template. Run separately:

```powershell
npm run aws:session -- bootstrap-init
npm run aws:session -- bootstrap-plan
```

Review `.local/aws/bootstrap/reviews/<reviewId>/apply.tfplan.json` privately:
account/region/prefix, exact resource actions, bucket policy, subject/trust and
role permissions. After explicit approval, set `planSha256`, `fingerprint` and
`targetConfirmation` (the full `account/region/prefix`) in that private request.
Run `npm run aws:session -- bootstrap-apply`. It applies that saved plan once.

This creates eight temporary support resources, or nine with an owned OIDC
provider. Bootstrap uses only `.local/aws/bootstrap/terraform.tfstate`; it never
joins the 91-address application state. The bucket is private, encrypted and
versioned, with `force_destroy=false`. The deployment role has project-scoped
permissions, including narrowly bounded unavoidable list/create permissions;
review the real IAM plan. Do not broaden permissions automatically after errors.

During that authorised setup, set only the non-credential GitHub repository
variables `EVENTSPHERE_TARGET` and `EVENTSPHERE_SESSION` to the validated JSON.
Use Settings > Secrets and variables > Actions > Variables. No AWS keys/tokens
are needed. Removed roles/buckets must be recreated even if variables remain.

### 3. Reconnect the genuine preserved application state

If the shared backend already exists, use `npm run aws:session -- state-connect`.
For first transfer or recreation after full removal, set a fresh `reviewId`,
`stateFile` and its exact `stateSha256` in the private request. Choose the genuine
empty `infra/aws/terraform.tfstate`, or the latest verified empty
`.local/aws-session/backups/<backupId>/application.tfstate`. Then run:

```powershell
npm run aws:session -- state-migrate
```

This accepts only verified empty state with the preserved lineage. It validates
a disposable S3 backend, conditionally creates the original bytes under native
and operation locks, refuses existing remote state/version history, verifies the
transfer and connects the application root. Original files are preserved. Never
fabricate state, restore an old nonempty deployment as current, or create a
second live local state. Both GitHub and laptop operations use this same backend,
with native `use_lockfile=true`; no DynamoDB locking table is needed.

### 4. Select successful CI and prepare an application plan

Push/PR CI runs automatically after the user commits/pushes reviewed source. On
GitHub choose **Actions > CI** and open a successful **main push** run containing
Phase 8E. Optional **Run workflow** checks source but its manually triggered
artifact is deliberately not accepted for delivery. PR, failed, incomplete,
foreign-repository and mismatched attempts are rejected.

Record the run ID from its URL, the actual attempt and checked revision. CI
installs once, runs `check`, packages already-built functions, validates both
Terraform roots, then uploads `lambda-<commit>-<runId>-<attempt>` for seven days.
Its summary identifies revision, commands, paths, sizes and SHA256 for all five
handler-only ZIPs. Synthetic frontend output is never a delivery artifact.

Choose **Actions > Manual AWS session > Run workflow**, select branch **main**,
and enter:

| operation      | reference                                                                           | Other inputs                                                          |
| -------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `plan`         | `<CI-run-id>:<attempt>`                                                             | Leave approval fields empty                                           |
| `apply`        | Plan receipt's `run-<id>-<attempt>`                                                 | `plan_sha256`, `fingerprint`, `target_confirmation`                   |
| `destroy-plan` | Deployed or partial apply session ID; interrupted destroy session is also supported | Leave approval fields empty                                           |
| `destroy`      | Destroy-plan receipt's session ID                                                   | `plan_sha256`, `fingerprint`, `target_confirmation`, `cleanup_sha256` |

For `plan`, the workflow verifies main-push provenance, checks out that exact Git
commit, installs once and verifies the five accepted package bytes. Fresh OIDC
credentials and explicit shared-backend setup precede a native saved plan.
Private S3 stores the plan, small revision/target/review record and packages. No
source ZIP reconstruction, second controller, backend rebuild or full checkpoint
snapshot is used. Only one active deployment is supported: remove an active or
partial deployment before selecting another revision.

### 5. Review and apply that same plan

Open the plan run summary. It gives the session/reference, Git revision, redacted
target, actual resource actions, plan SHA256, fingerprint and 24-hour expiry.
Review the full plan privately using the laptop inspection procedure below;
binary plans and complete JSON can contain sensitive data and are never public
artifacts. Confirm the full target from private inputs, each address/action,
privileges, package hashes and expected five-Lambda/five-table/91-address scope.
A dispatch alone never approves an unseen plan.

After explicit review, dispatch `apply` with that session ID and its exact hash,
fingerprint and full target confirmation. It restores the same packages and plan
at the same relative paths, verifies revision/expiry/hash/target and the exact
remote state version/checksum, and lets Terraform enforce saved-plan consistency
and native locking. It never silently plans again. A consumed/stale plan fails.

On success it reads fresh validated owned outputs, builds the production frontend
with current origin/client/API settings, and publishes only approved owned assets.
The deployment record retains revision, packages, publication manifests/journals,
URL and success/partial status. A bounded read-only check covers six page paths,
three health routes and protected-route denial. Infrastructure, publication and
smoke results are separate; health does not establish business acceptance.

Find `publicUrl` in the apply summary. With the short acceptance scope agreed for
the later cloud session, verify organiser signup/email/login, sticky navigation
and labelled dates, owner-only event/history views, a reservation and asynchronous
individual ticket QR, and protected staff scan/manual entry plus repeat denial.
Use future demo events. Record browser/business results separately. Existing
`aws:infra` seed/users/publisher commands remain available when authorised.

### 6. Review and remove the application

Dispatch `destroy-plan` referencing the deployed/partial session. Removal uses
its recorded commit and privately retained packages, even after CI artifacts have
expired or main has advanced. A partial apply without a success marker uses the
retained originating plan and actual owned state; incomplete outputs do not block
that guarded path. Review actual resource actions and the exact owned frontend
object scope/digest in the summary and private review.

Dispatch `destroy` with the removal session ID and all four exact approval fields.
Only reviewed frontend objects are deleted, then the saved native destroy plan
is applied. Owned-resource absence and empty application resources/outputs are
required. Errors stop with real partial state; support is never removed here.
The private record and latest empty shared state remain for laptop backup.

### 7. Back up empty state, then remove support on the laptop

Return to the original operator repository containing the genuine bootstrap
state. Use a fresh `reviewId` and run:

```powershell
npm run aws:session -- backup
npm run aws:session -- bootstrap-destroy-plan
```

Backup requires empty application state and no active Terraform lock, acquires a
maintenance lease, and saves/verifies every exact support object version plus
bootstrap state/backups under `.local/aws-session/backups/<reviewId>/`. Keep this
material and the original private files. A source export is not a recovery backup.

Review the exact version/delete-marker inventory and bootstrap destroy plan.
After separate approval set `planSha256`, `fingerprint`, `targetConfirmation`
and `cleanupSha256` in the private request. Run
`npm run aws:session -- bootstrap-destroy`. It rechecks backup bytes, original
current object/version and inventory, deletes only reviewed versions with history
before current entries and the maintenance lease last, then applies the saved
bootstrap plan. Bucket/role/owned-provider absence and empty bootstrap state are
verified; a shared OIDC provider remains. There is no recursive deletion,
force-destroy, automatic force-unlock or removal by the dependent GitHub runner.

Keep local state, backups, inputs and receipts after removal. Next time repeat
support creation and migrate the latest genuine verified empty backup; refresh
setup variables as needed. No continuously hosted application/support is required.

## Laptop commands and fallback

| Command (`npm run aws:session -- ...`)                | When to use                                                                             |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `verify`                                              | Offline validation of explicit project-local inputs; no STS                             |
| `bootstrap-init`, `bootstrap-plan`, `bootstrap-apply` | Separate laptop support setup and exact saved-plan approval                             |
| `state-migrate`, `state-connect`                      | Transfer genuine empty state once, or reconnect the same shared backend                 |
| `inspect`                                             | Download retained private review/plan/packages for the request's `reference`            |
| `run`                                                 | Same four delivery operations as GitHub, using the private request                      |
| `publish-retry`                                       | Explicit laptop frontend retry after successful infra apply, from fresh current outputs |
| `backup`                                              | Verified empty-state/support backup; retains maintenance lease                          |
| `bootstrap-destroy-plan`, `bootstrap-destroy`         | Review/remove exact backed versions and owned support                                   |
| `support-unlock`                                      | Only a reviewed stopped operation lease; never an active Terraform lock                 |

For private inspection/fallback, use a fresh exact Git checkout **inside this
project**, leaving the original operator root and bootstrap state in place:

```powershell
$operatorRoot = (Get-Location).Path
git worktree add --detach .local/aws-session/operator-001 <recorded-Git-commit>
New-Item -ItemType Directory -Force .local/aws-session/operator-001/.local/aws
```

Privately copy only `target.json`, `session.json`, `credentials` and `config` from
the original `.local/aws/` into that worktree's `.local/aws/`. Set location to the
worktree, run `npm ci`, and create its private `session-request.json` containing
`reference`. Run `aws:session -- inspect` to obtain the full review under
`.local/aws-session/work/`. No source is downloaded from private snapshots. The
exact Git commit must still be available; preserve it in the repository.

For fallback removal, use a new checkout for each operation. In the request set
`operation: "destroy-plan"`, `reference: "<deployed-or-partial-session>"` and a
fresh `operationId` in `run-<positive-number>-<attempt>` form; run
`npm run aws:session -- run`. Review the returned plan. In another fresh checkout
of that same commit, set `operation: "destroy"`, its removal `reference`, a fresh
`operationId`, and the camelCase approval fields `planSha256`, `fingerprint`,
`targetConfirmation`, `cleanupSha256`; run the same command. Both use the shared
S3 state, never a second application state. A laptop-generated plan is applied
on the laptop, using its explicit project profile. Do not dispatch it to GitHub
with a different provider authentication mode. No Codex or GitHub availability
is needed once the recorded commit and private AWS access are available.

For publication retry, inspect a deployed/publication-incomplete session in a
fresh exact checkout and run `publish-retry`. It rebuilds from fresh validated
outputs and enforces the existing manifest/journal identity and invalidation
boundaries. If those inputs changed, stop and review removal rather than editing
records. Do not rerun Terraform apply merely to retry publication.

`npm run aws:infra -- outputs|seed|users|publisher:run|publication:inspect|publication:requeue|web`
remain useful operator commands. `publication:*` require an exact reservation ID;
`frontend:publish` requires `--output-dir .local/aws-session/work` and retained
approval/history. Use `inspect` then `state-connect` first in an exact checkout.
The web command is an optional localhost frontend against validated real AWS;
root `npm run dev` is a frontend-only non-production preview. See the service
and hosting design docs for seed/user input schemas and business acceptance.

## Non-overlap and troubleshooting

Use **one operator, one target, one operation at a time**. GitHub delivery uses
one concurrency group with `cancel-in-progress: false`. A small conditional S3
operation lease covers the whole run/publication as well as maintenance, while
Terraform uses native state locking. Before any laptop mutation, verify all
GitHub delivery jobs have stopped; never overlap laptop `aws:infra` commands,
bootstrap, publication or backup with another operation. Do not cancel a running
apply/destroy as a normal way to switch tasks.

- CI failed: fix the named source check; no deployment started. Locked provider
  download failure is a failed check, not permission to change locks or skip it.
- OIDC/setup failed: verify actual subject, role, target and private variables.
  Do not infer an IAM denial from a generic Terraform failure or grant broad IAM.
- Stale/expired/changed plan: prepare and review a fresh plan. Never edit hashes,
  timestamps, state or approval records to force acceptance.
- Apply/publish partly failed: retain the plan session ID/revision and real state.
  The private record names `apply-interrupted` or `publication-incomplete` and
  retains the sanitized failure. Use normal `destroy-plan`/`destroy`, or explicit
  publication retry when infrastructure succeeded. No automatic rollback occurs.
- Destroy partly failed: retain the error/state and request a fresh destroy plan
  from that interrupted session, then review it. Never remove support first.
- Stopped job left a lease: verify it is stopped, review its exact `lockSha256`,
  set `acknowledgeNoRunningJob: true` and fresh `reviewId`, then `support-unlock`.
  This does not clear an active Terraform lock.
- Support removal interrupted: preserve its journal; use fresh `reviewId`, original
  `backupId` and interrupted `previousReviewId`, then prepare/review a fresh
  `bootstrap-destroy-plan`. Only the exact journalled next deletion can account
  for a lost response. Unknown/missing versions stop cleanup. Inventories are
  bounded to 1,000 entries and preserve current/delete-marker metadata.

Backups compare exact original object versions/checksums. Terraform's pulled JSON
can reorder `check_results`; it is not a byte-comparison baseline for remote
state. No state arrays are sorted or rewritten. Application plan checks bind the
actual remote version/hash; native saved-plan checks remain authoritative too.
Raw state, binary plans, full plan JSON, private backups and tokens never enter
public workflow artifacts or source exports. Private storage contains only
plans/reviews, packages, ownership/publication records and bounded diagnostics;
historical Phase 8D checkpoints stay archival and are not replayed by Phase 8E.
The old `configure` entrypoint moved to `delivery-setup.mjs`; `recover` and full
checkpoint restoration were removed. `inspect` plus an exact Git checkout and the
same `run` command replace them for this current empty baseline.

Standard behaviour: [Terraform S3 native locking](https://developer.hashicorp.com/terraform/language/backend/s3),
[saved plan sensitivity](https://developer.hashicorp.com/terraform/cli/commands/plan),
[backend configuration and saved plans](https://developer.hashicorp.com/terraform/language/backend),
and [GitHub AWS OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws).
