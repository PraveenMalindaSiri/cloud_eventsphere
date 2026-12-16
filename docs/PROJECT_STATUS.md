# Project status

## Phase 8E offline CI/CD simplification - 16 December 2026

The two workflows retain automatic credential-free CI and manual main-only
plan/apply/destroy-plan/destroy. Delivery now checks out the recorded Git commit,
uses accepted CI packages and retains only necessary plans/packages/operational
records privately. Full-source checkpoints, source-archive reconstruction and the
child-controller boundary are removed. CI packages already-built functions and
adds backend-disabled locked Terraform validation for both roots.

[The operating guide](aws-session.md) is authoritative; [ci-cd.md](ci-cd.md) is an
overview. Bootstrap migration and exact-version cleanup safeguards remain.
Application/runtime source and features are unchanged. Phase 8D history and all
original private inputs/state/backups remain preserved. The 16 December Phase 8D
cleanup receipt records completed support removal; earlier unverified statements
below describe their historical preparation stages. Latest locally inspected
application checkpoint remains empty serial 1103.

Phase 8E is offline source preparation, not revised live CI/CD acceptance or Phase
8 closure. Actual check/export results belong in ignored Phase 8E COMPLETION.md.
A user commit/push and real CI, separately authorised setup/deployment/removal,
latest UI browser acceptance and guide rehearsal remain pending. Performance,
broader recovery/business-data backup evaluation and final report work remain.

## Historical preparation notes

## Bootstrap cleanup exact state baseline — 16 December 2026, Asia/Colombo

The cleanup state guard now compares the latest remote object/version with the
checksum-verified original object in its existing backup inventory/manifest.
Terraform's pulled representation can reorder `check_results`; it remains
separately verified and is no longer the remote byte-comparison baseline. Exact
inventory, state identity/emptiness, backup-integrity, lock and approval protections
remain. Injected controller regressions and a retained-backup offline replay cover
the correction; no cleanup retry, AWS call, state/manifest edit or live acceptance
is included. Wider CI/CD simplification remains outside this correction.

## Child application-plan diagnostics — 16 December 2026, Asia/Colombo

The verified retained 91-create plan from failed session run-49636591623-1
completed the actual post-plan controller path with injected offline responses,
before and after this source change. Its historical failure remains unexplained;
no post-plan review/state/ownership guard was weakened or speculative IAM change
made. Shared private diagnostics now cover the child command boundary, its inner
Terraform failures and post-plan processing phases, with redaction and original
failure preservation. This is offline preparation, not a live retry or acceptance.

## Application provider platform lock — 16 December 2026, Asia/Colombo

The retrieved, checksum-verified private diagnostic for plan run 49631455993
identifies a cached AWS-provider checksum mismatch, rather than an IAM denial.
Official provider-lock generation confirmed the application's Linux hash was
missing while Windows was already covered. The source-only fix adds the signed
Linux package identity, retains Windows and ZIP hashes and AWS provider 6.74.0,
and keeps readonly runtime installation. No second live attempt is included.

## Private Terraform diagnostics — 16 December 2026, Asia/Colombo

Run 49583301155 is confirmed to fail at frozen-runner Terraform state pull after
backend init. Its underlying stderr was discarded, so the cause remains unknown.
The controller now retains bounded redacted Terraform stderr/exit status through
existing private storage after identity verification, even before a checkpoint.
Offline regressions cover secret withholding and diagnostic-storage failure
without masking the primary error. No live retry or setup/IAM change occurred.

## Plan failure diagnostics — 15 December 2026, Asia/Colombo

Retained run 49576364636 has successful OIDC authentication followed by a generic
controller failure and no saved-plan checkpoint. Its exact historical cause is
not established. The controller now emits bounded phase/reason diagnostics before
checkpoint creation, with injected coverage proving secret-bearing exceptions
are withheld. This is offline diagnostic preparation, with no IAM or deployment
change and no live retry.

## Empty-state transfer correction — 15 December 2026, Asia/Colombo

The migration controller now explicitly transfers verified original empty-state
bytes using an owner-bound conditional S3 create after successful disposable
backend init, with operation/native locks and exact remote byte/identity checks.
Terraform's empty-state migration skip is covered by injected actual-controller
regressions. This correction is offline source preparation; the failed live
migration directory and original state remain preserved. No live retry or
application delivery acceptance is implied.

## Frontend tidy-up — 15 December 2026, Asia/Colombo

The frontend uses flat `pages`, `components` and `lib` source folders, with all
direct imports, export requirements and fingerprint regression inputs updated.
Reference lookup has clearer spacing and input padding. Mobile navigation uses a
small collapsible menu; existing role visibility, account callbacks and sticky
header measurement remain. The separate support-cleanup recovery correction is
unchanged. Frontend types, 82 focused tests, builds and synthetic frontend guards
passed, followed by `npm run check` with 187 tests. Browser/mobile/desktop visual
review remains pending because no browser was available. No AWS or GitHub Actions
run, deployment or state operation occurred.

## Support cleanup ordering correction — 15 December 2026, Asia/Colombo

Phase 8D support cleanup now retains reviewed current-version/delete-marker
metadata and removes each key's history before its current entry. The live
maintenance lease remains until the final reviewed deletion. Pending exact-version
intents support interrupted-response reconciliation without accepting unrelated
missing objects. Injected regressions exercise the actual bootstrap cleanup and
freshly reviewed resume for native-lock and application-state history. This is
offline source preparation; live AWS cleanup remains unverified.

Local validation passed `npm run check` with 187 tests, the focused 24-test
session suite, and separate packaging and isolated verification of all five
Lambda artifacts. No GitHub Actions run or live AWS operation was performed.

## Phase 8D source review corrections

The review fixes owner-bound support bucket metadata access (including Terraform's
workspace listing), exact historical native-lock backup/removal, and first-apply
interruption recovery without complete outputs or a deployment marker. Removal
remains bound to actual partial owned state, retained originating review/plan,
fresh exact approval and absence checks. The regression exercises the real
wrapper with injected transports and a restored private checkpoint. These are
offline corrections; no AWS setup, migration or live acceptance is implied.

The corrected source passed `npm run check` with 180 tests, separate five-function
packaging/verification, bootstrap backend-disabled validation and the permanent
mocked support-policy regression. GitHub Actions and real AWS behavior were not
executed during this review.

## Manual delivery source preparation — 12 December 2026, Asia/Colombo

Phase 8D implements manual plan/apply/destroy-plan/destroy dispatches, strict
OIDC/local modes, private frozen-session continuity and laptop-owned bootstrap
with exact backup/version cleanup. [Runbook](aws-session.md) and
[CI/delivery guide](ci-cd.md) distinguish implemented source from unverified live
behavior. The user's supplied Phase 8C main-push run 48963922932/1 is accepted CI
evidence; it was not independently visited here. This new source needs its own CI.

No AWS API, real backend initialisation/migration, GitHub settings change or
dispatch occurred. The partial S3 backend is source configuration only; original
state/backups/private inputs/history remain. Temporary support has eight resources
when reusing OIDC, nine when owning it, separate from the unchanged 91 application
addresses. Policy, OIDC, migration, hosted delivery/business acceptance and full
removal need a separately authorised live session. Actual local results and source
export hashes belong in the ignored Phase 8D completion/evidence.

The initial implementation's local `npm run check` passed 177 tests plus lint/format, types, contracts, builds,
isolated Lambda and synthetic frontend checks. Five Lambda ZIPs were separately
packaged/verified. Both Terraform roots passed validation only in disposable
backend-disabled copies using the installed provider; a bootstrap mock-provider
test passed without AWS. These results do not establish hosted delivery acceptance.

## CI preparation — 12 December 2026, Asia/Colombo

Phase 8C prepares one GitHub-hosted CI workflow for `main` pushes/PRs and optional
manual CI reruns, using read-only repository permission and no AWS access. It
reuses the offline checks and five Lambda packages, uploads only the ZIPs and a
revision/checksum summary, and retains the strict lifecycle/toolchain policy.
See [CI and proposed delivery](ci-cd.md). GitHub execution is unobserved; local
`npm run check` passed 161 tests plus lint/format, types, contracts, builds and
isolated/synthetic checks. All five Lambda ZIPs were then packaged and verified;
full results belong in the ignored Phase 8C completion/evidence. AWS delivery,
OIDC runner authentication, shared state migration and complete temporary-support
cleanup remain proposals. No delivery/teardown workflow, bootstrap, state edit,
AWS call, GitHub setting change or Git index operation is part of this stage.

Earlier state serials/counts below are historical receipts. A read-only local
inspection for Phase 8C found serial 1103, zero resources/outputs and a state hash
matching the supplied later removal receipt. This is local file evidence, not a
new live AWS absence check. State/history and private operator inputs are
preserved. Application behavior/topology and prior acceptance evidence remain
unchanged; new bundles still need fresh reviewed deployment and bounded acceptance.

## Historical baseline — 7 December 2026, Asia/Colombo

Phase 8A Stage D completed the approved hosted/auth/email/browser/physical-scanner acceptance scope, then its separately approved teardown removed six exact frontend objects and all 91 owned resources. The retained AWS state owns zero resources/outputs, keeps its original lineage and advanced from serial 827 to 919. These are historical receipts, not a new live absence check. Phase 8B Stage A retires project LocalStack source support; AWS state/history, private operator inputs and earlier evidence are preserved. No application is currently retained live. New bundles require a fresh reviewed plan/artifact set and bounded AWS acceptance before deployment can be treated as verified. CI/CD is not implemented or activated.

Stage D applied 91 creations and published six frontend objects (694,669 bytes). Its tested hosted/auth/email/browser and physical scanner scope passed. The separate approved removal recorded 36 exact owned-absence checks and retained zero-resource/zero-output state with original lineage at serial 919. This stage does not call AWS to repeat that receipt. Earlier Stage C serial 735 and its 166-test checkpoint are historical, superseded by Stage D's 177-test/26-script baseline.

## Source retirement

The sole active Terraform root is infra/aws. Active emulator infrastructure/setup, deployment/probe/recovery/smoke scripts, transport/container/plan tests and emulator-bound database runners are retired. Actual local state/backup/lock/provider metadata were byte-verified into the ignored Phase 8B Stage A history folder before removing infra/local. No emulator resources or containers were inspected or operated on. Archival does not prove their absence.

Runtime factories require validated AWS region/prefix/owned names and role credentials, or explicit project-local profile files for operator tools. Endpoint overrides, retired/unknown modes and foreign targets fail closed. Factories stay lazy and support code-only dependency injection for offline tests. Root dev is a clearly labelled frontend preview without API/account services; aws:infra -- web remains the optional real-AWS localhost workflow.

Stage D signup, dates/navigation, owner history, QR pixel encoding/decoding, scanner cleanup and explicit repeat-safe entry remain. The AWS root is unchanged in topology: five Lambdas, five exclusive tables, 91 addresses. Manual reviewed deployment, exact publication and teardown guards remain. Five Lambda ZIPs and all supported offline checks are required; actual final counts/hashes/logs are recorded in the ignored stage COMPLETION.md and evidence, not inferred from older receipts.

## Evidence and limits

Earlier phase reports, reference documents, source archives, acceptance/removal evidence, AWS state/backups/provider configuration and .local/aws private inputs remain in their established locations. This source retirement does not reset/migrate state, inspect credentials, activate a pipeline or change the Git index. Source ZIPs exclude the entire phase tree and private/generated material.

Retired emulator database tests previously exercised real transactions, queue controls and exact random-row cleanup. Retained injected-store/HTTP/JWT/browser tests continue domain, security, reconciliation and lifecycle coverage but are not newly executed DynamoDB integration tests. See [integration coverage and future acceptance](../tests/integration/README.md).

Before treating changed runtime bundles as live-verified, obtain a fresh reviewed plan/artifact set and explicitly authorised bounded AWS acceptance: both signup groups/immutable intent, /register direct load, callback/session, trusted-owner history and isolation, atomic booking/replay, automatic tickets/duplicates, QR/manual/physical scan entry, repeat-entry denial, sticky/date labels and six-path hosting. No deployment or automatic scheduling is authorised by the retirement stage.

Performance/500 users, representative backup restore, cancellation/compensation, production monitoring and CI/CD remain unproven/open. The assignment brief is missing. No health, synthetic fixture or old hosted receipt proves these requirements or newly changed artifacts.
