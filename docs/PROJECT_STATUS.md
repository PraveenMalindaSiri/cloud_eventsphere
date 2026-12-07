# Project status

## Phase 8A Stage D implementation - 7 December 2026

Stage D adds a compact sticky theme header, spaced reference/forms, explicit
scheduled-start versus creation dates, in-app attendee/organiser registration
and individual ticket QR with staff camera-to-form scanning. Existing OIDC,
verified-group/owner checks, booking/entry transactions and uncertain retry keys
remain. The signup intent is optional/immutable and the existing support Lambda
grants only the exact selected literal group; venue staff remain operator-created.
The six-path publication scope adds only `/register`. The five-function/five-table
topology and LocalStack support are retained. See [registration](attendee-registration.md),
[entry/QR](ticket-entry.md) and [dates](organiser-management.md).

The full offline check passes 177 tests (166 previously), lint/types/OpenAPI,
workspace builds, five isolated Lambda checks and the synthetic hosted build.
All five artifacts package; only registration differs. Offline AWS Terraform
fmt/validate pass and its 91-node/116-edge graph is acyclic. The 26 scripts remain;
lock entries increase from 357 to 377 without upgrading existing versions.
Dependency audit reports one low advisory in unchanged development minimatch
11.0.9; no broad audit fix was run. Details are in the ignored Stage D evidence.
No Stage D AWS plan/deployment, real signup/email, hosted or physical
camera acceptance has run. Local retained AWS state is still empty at serial 735;
this is file preservation, not a fresh AWS absence check. Stage C acceptance and
approved removal below remain historical. A new exact plan/artifact review and
separate acceptance/removal approval are required. No Docker/LocalStack operation,
retirement, CI/CD, Git staging, commit or push is part of Stage D.

## Focused cleanup - 5 December 2026

The offline cleanup retains all 26 supported scripts, public npm commands and
regression coverage, including LocalStack deployment/recovery and AWS safety
guards. Two implementation-only safety-module exports are now internal; their
validation logic and callers are unchanged. Command/backend-mode documentation
is consolidated, stale frontend hosting guidance is corrected and the local
guide's inventory matches the existing 53-address/five-table source. Actual
verification and the clean ZIP are recorded in the ignored cleanup completion
report. No AWS/Docker/LocalStack operation or CI/CD is part of this maintenance.
Stage C remains closed with retained zero-resource state/history; earlier runtime
acceptance/removal evidence below is historical.

## Phase 8A Stage C approved teardown verified - 5 December 2026

The user separately approved the exact saved destroy plan, complete fingerprint and three-object cleanup digest. Before the first deletion, fresh project-profile STS/target, all 59 bound inputs/five deployed hashes, saved bytes, exact live object inventory/checksums and owned outputs matched. Active state serial 643/lineage and its resources/outputs exactly matched the saved plan's pre-plan snapshot; no concurrent Terraform lock existed. Pre-destroy state, backup and generated operational-marker snapshots were preserved.

The guarded wrapper deleted only the three reviewed frontend keys, then applied 0 added, 0 changed, 91 destroyed from the approved saved plan. Exact owned CloudFront/OAC/function/policies/bucket, API, five Lambdas/tables/log groups, Cognito pool/domain, six roles, queues/mapping and Scheduler absence was verified. Parent absence covers owned children, all table data and all pool users. The former hosted URL is historical; the pilot is no longer retained.

Persisted state owns zero resources and outputs, with the original lineage and advanced serial 735. State was not deleted/reset or replaced to manufacture zero. History/backups, private operator inputs, source, prior preparation/acceptance evidence and LocalStack support/state remain. Only the completed deployment's generated control marker and consumed approval were removed; their evidence is retained. No general cleanup, CI/CD, Git staging, commit or push occurred. Stage C is closed; any later AWS creation requires a fresh exact review/approval and Phase 8B requires its own handoff.

## Phase 8A Stage C hosted acceptance - historical evidence, 4 December 2026

The exact user-approved saved plan applied 91 added, 0 changed, 0 destroyed after fresh STS/target, zero-resource state and all 59 bound input checks. Reviewed backend ZIPs were never rebuilt or substituted. Fresh owned outputs drove the web-only build; three checksum-verified files (358,620 bytes) were published with one completed five-path invalidation. The pilot was hosted at https://d102daxz5lza6q.cloudfront.net before its separately approved removal.

Actual hosted checks passed for routes/headers/private S3, five deployed Node 24/x86_64 artifact hashes, GSI/IAM ownership, real OAuth/PKCE, conditional fixtures, organiser edits/publication/capacity/isolation, server history 10 then 12, foreign cursor denial and two-attendee same-URL isolation. Fourteen extra owned events, fifteen reservations/seventeen places and two first admissions stay within the reviewed bounds. Ordinary Scheduler/SQS issuance produced the tickets; no manual publisher invocation occurred. Exact-key strong reads reconcile ownership, outbox delivery, tickets, entry timestamps and booked-place arithmetic without scans.

The operator reported actual organiser auto-load/edit/unsaved-change cancellation, browser booking and on-demand tickets, persisted 1 of 3 / 1 of 1 use after reload, cross-owner/wrong-role denial, Back/Forward/direct refresh/logout, request Authorization at the CloudFront API origin, keyboard/narrow/native 200% zoom and controlled-inbox signup/email confirmation. The new confirmed account is independently verified attendee-only and its booking/ticket owner matches. Exact browser pagination counts were not all explicitly reported; independent API checks measured them. Past/unknown/failure scenarios remain clock-controlled offline evidence, not fabricated live past bookings or attendance claims.

The final authenticated read-only plan has 91 no-op actions and unchanged owned outputs/fingerprint. Its 47 provider refresh rows were individually classified: empty/default/set normalisation, computed edge status, Cognito domain/user count, and policies already managed by separate owned resources. No corrective action, refresh apply or state reset occurred. Bounded recent-stream samples found no known private passwords/token patterns; this was not an exhaustive log audit.

Historical acceptance evidence and its final read-only plan remain unchanged under the ignored Stage C acceptance folder. Exact teardown review/results are under Stage C teardown. At the acceptance checkpoint the deployment/data/users/objects were retained pending separate approval; the approved removal is now verified above. Terraform state/history, private operator inputs and LocalStack remain preserved. No general cleanup, CI/CD, Git staging, commit or push was performed.

## Phase 8A Stage C preparation - historical checkpoint, 4 December 2026

Preparation implements dedicated Home, Manage events and My bookings & tickets pages with one session, safe callback return and owner-keyed server history. The existing Reservation table gains the minimal attendee-by-created GSI; its Lambda alone gains exact index Query permission. No service/table/address was added. See [design and verification](booking-history.md).

The complete offline check passed 166 tests, lint/types/OpenAPI, all workspace builds, five isolated Lambda checks and synthetic hosted config isolation. All five ZIPs were packaged; only Reservation changed. Both Terraform roots passed fmt/validate; the AWS graph has 91 nodes/116 edges and is acyclic. A fresh project-authenticated read-only plan contains exactly 91 creations, no other actions or drift. AWS declared/guarded/planned counts agree at 91; local source remains 53. The five-path future publication scope replaces the historical three-path scope.

At that preparation checkpoint, retained state had zero resources/outputs, unchanged lineage and serial 551. Preservation checks covered prior phase evidence, private inputs and local/AWS state/history. Preparation stopped before approval/apply, users/fixtures, uploads/invalidations or CI/CD. Hosted acceptance had not run then. Exact preparation plan hashes and results remain in the ignored Stage C preparation reports; earlier Stage B results and teardown below are also historical. No Git index/commit/push operation occurred.

## Phase 8A approved teardown verified - 4 December 2026

The user separately approved the exact destroy plan, complete fingerprint and
three-object cleanup digest. Before deletion, project-profile STS, target, plan
bytes, every bound input/five ZIPs/frontend source, state lineage/serial freshness,
exact owned outputs and live object inventory/checksums all matched. The guarded
wrapper deleted only the three reviewed keys, then executed **0 added, 0 changed,
91 destroyed** from the approved saved plan.

Owned CloudFront distribution, OAC, callback function/custom policies, bucket,
backend API/five Lambdas/five tables/Cognito/six roles/five logs, queues/mapping
and Scheduler resources were verified absent. The Cognito domain was checked by
exact prefix. Pool absence covers its client/groups/all prepared and registered
users; table absence covers their owned data. The former public hostname is no
longer a retained live pilot.

Persisted state and independent state list/recursive show checks own **zero
resources and outputs**, with unchanged lineage and advanced serial. State was
not deleted or replaced to manufacture zero. Pre-destroy state/backup and marker
snapshots, saved plans, approval receipt, cleanup journal and accepted evidence
remain under the ignored teardown history. Private operator inputs and local
state/configuration are unchanged; STS remains valid. No LocalStack/container or
unrelated-resource operation occurred.

AGENTS.md now gives the handoff's ignored phase/stage exports folder precedence
over the default .local/exports/ path. This and current-status prose are the only
source changes; approved application, Terraform/edge, root lock/build inputs and
all five ZIPs remain unchanged. Formatting/lint passed. Acceptance below is
historical evidence, not a retained deployment or newly repeated live test.
Phase 8A is closed. Phase 8B, commits, index changes and pushes were not started.

## Phase 8A Stage B hosted acceptance - 4 December 2026

The exact approved plan applied **91 added, 0 changed, 0 destroyed**. All bound
inputs matched the approved fingerprint before apply; backend ZIPs were not
rebuilt. Five deployed Node 24/x86_64 hashes and unreserved concurrency matched.
The guarded output-driven web build published three checksum-verified files
(342,830 bytes) at `https://d3smrbhdq41ob8.cloudfront.net`, followed by one completed
invalidation for `/`, `/index.html`, `/auth/callback`. Retained state owns 91
resources; nothing has been torn down.

Hosted HTTPS/static/callback/error/HTTP checks, unsigned S3 denial, live managed
cache/forwarding policy settings, three-service health/browse, real OAuth/PKCE
protocol sign-ins for five prepared users, organiser writes/ownership/pagination,
booking idempotency, automatic issuance, entry/replay/re-entry and two-user
reservation/ticket cache isolation passed. Real AWS weather passed, and an
unmapped-enrichment journey completed independently. Exact known-row strong
reads reconcile two journeys, three tickets and two used/entry records.

The operator separately confirmed actual browser sign-in/out/reload, the More
owned events control, a browser-created/published event, booking, automatic
tickets, cross-attendee denial, staff entry/re-entry and used status after F5.
They observed the CloudFront API URL/200/no-store/no-referrer, real attributed
weather, keyboard focus/activation, narrow layout and actual browser 200% zoom.
Browser pagination counts were not reported; the independent HTTP check measured
10 then 12. Browser Authorization-header presence was not explicitly reported;
forwarding was tested separately with real tokens through CloudFront.

Controlled-inbox signup/email confirmation and attendee-only UI passed for a new
synthetic attendee. Independent reads confirm CONFIRMED, verified email and exact
attendee membership; prepared privileged memberships are unchanged. That account
booked one place and retrieved its automatically issued ticket after a reload;
its exact owner, quantity/capacity and source/ticket rows were verified without
exporting private contacts, passwords, tokens or codes.

The read-only infrastructure plan has 91 no-ops. Its refresh observations include
empty/default normalisation, separately managed policies/domain reflected on
parent resources and expected computed status/user counts; these are recorded,
not presented as a zero-refresh-difference result. No corrective apply ran.
Teardown review is prepared separately under the Stage B teardown directory;
object/infrastructure removal still requires separate exact approval. No CI/CD,
Phase 8B, LocalStack mutation, staging, commit or push was performed. Prior Stage A
150-test evidence remains unchanged; this session changed enduring docs only and
ran formatting/lint plus deployed acceptance, without rebuilding approved ZIPs.

## Phase 8A Stage A prepared - 4 December 2026

Private S3/CloudFront hosting, OAC, same-origin API forwarding, exact hosted/local
Cognito origins and a static-only callback rewrite are implemented for review.
The accepted cream/green UI, header, business operations and independent backend
boundaries are preserved. Guarded publication builds only reviewed web source from
fresh owned outputs, isolates public settings, verifies SHA256 object checksums,
uploads assets before the shell and retains a bounded invalidation journal.
Teardown preparation requires a separately approved exact object inventory/digest.

`npm run check` passed **150 tests**, workspace types/builds, 15 OpenAPI paths and
all five isolated Lambda checks. Five ZIPs were packaged separately and isolation
verified again before planning. Both Terraform roots passed format/validation.
The AWS dependency graph has **91 nodes/116 edges and no cycle**. The fresh
project-profile/STS-guarded read-only plan contains **91 creations, zero updates,
deletions, replacements or drift**; declared, guarded and planned inventory agree.
Synthetic hosted build: three files, 342,825 bytes. This is offline configuration
evidence; final public build identifiers exist only after a future approved apply.

No apply, upload, invalidation, user creation, approval file, Stage B or CI/CD ran.
AWS state still owns zero resources and retains its lineage/history. Current
hosting runtime acceptance remains deferred, including OAC denial, callback/auth,
forwarding, two-user cache isolation, end-to-end journey and actual keyboard/zoom.
No LocalStack mutation or Git index/commit/push operation occurred. See
[hosting workflow](frontend-hosting.md). Earlier status sections remain historical.

## UI cleanup verified - 3 December 2026

Account actions now appear once in the header, with compact recognised-role
indicators and separate registration/access guidance. Forms, panels, ticket status
and responsive layouts retain the cream/green theme and original business/auth/
pending-request behaviour. The offline suite passed 136 tests, workspace types/
builds, contracts and all five isolated Lambda checks. Synthetic actual-component
previews covered 360/768/1280px layouts, focus styling, locked/error states and
200%-equivalent reflow. Physical keyboard traversal and native browser zoom remain
manual checks. Temporary previews were removed; no cloud/emulator work ran.

Current cloud baseline is the completed Phase 7C teardown below, not a retained
deployment. Hosting/CI/CD, representative backup restore, workload/performance,
metrics/alerts and final assignment deliverables remain open. Earlier phase
sections preserve the evidence and stopping points recorded at those times.

## Phase 7C teardown verified - 3 December 2026

The user separately approved the exact 81-deletion saved plan after combined
acceptance. Target, STS, plan bytes, deletion-only address scope and the five-artifact
fingerprint were revalidated. Terraform executed **0 added, 0 changed, 81 destroyed**.
Exact owned API/five functions/five tables/pool/six roles/five logs/queues/mapping/
scheduler checks passed. The Cognito domain was checked separately by exact prefix:
DescribeUserPoolDomain returned an empty DomainDescription. No project resource
remains in Terraform state.

The retained state has **zero resources/outputs**, an unchanged lineage and advanced
serial; terraform state list is empty and show -json agrees. State was not deleted
to create this result. State/backups and additional before/after snapshots, saved
plans and existing evidence/history are retained privately. The owned pool's users,
groups and contact attributes and all owned table contents were removed by the
approved teardown. The known seven synthetic actors are included in that scope.

LocalStack, local configuration/state/backups, source/evidence and the admin
identity/access key are preserved. Project credential/config/target/user inputs
remain unchanged and STS still authenticates. No stage/commit/push or new phase ran.
The Stage B retained-resource/teardown-pending text below is historical; the current
AWS pilot state is fully removed. Its accepted implementation and test results remain.

## Phase 7C Stage B - 3 December 2026

The reviewed 81-creation plan applied successfully. A live organiser POST exposed
an API Gateway/Lambda permission mismatch: five write grants described Fastify
subpaths rather than the actual greedy service resources. The separately reviewed
and explicitly approved five-permission replacement plan was then applied. The
first organiser draft POST retest and the complete combined acceptance set passed.
The correction retains exact API/account/region/pilot/method/service scopes,
versioned statements and create-before-destroy; no backend role/owner rule, data
permission, resource count or application artifact changed. Its narrow plan guard
and regression remain in source. Original failures are retained in phase evidence.

All five deployed ZIP hashes, Node 24/x86_64 runtime, unreserved concurrency and
Cognito email/group/trigger/IAM/invoke readiness were verified against the reviewed
artifacts. AWS health/browsing/privacy, token/role/owner denials, organiser draft/
publication/stale metadata, safe capacity grow/shrink/close/reopen and booking races,
final-place contention, automatic issuance, repeated/concurrent entry, different-
ticket atomicity and exact committed redelivery after entry passed. A live journey
also passed with unmapped weather unavailable; provider outages remain offline
fixture evidence. Real AWS Open-Meteo and attributed current-weather UI passed.

Real Hosted UI/email confirmation produced an attendee-only account that booked
and received tickets, with privileged/cross-attendee access denied. A separate
negative signup was left UNCONFIRMED and group-less after actual sign-in denial,
preserving the first confirmed account. The original five prepared memberships are
unchanged; seven known synthetic accounts remain in the owned pool. No contact
address, password, code or token is in source/evidence exports. The operator used
the actual More owned events control from 10 to 13 and verified ticket usage after
reload. This was operator-assisted because no browser automation was connected.

Strong reads reconcile six known reservations, nine individual tickets (five used,
four issued), five matching entry rows and exact capacity arithmetic. The isolated
redelivery preserved all used ticket IDs/states/ledger/capacity; an earlier comparison
overlapped the new attendee booking and was rerun from a stable snapshot. Conditional
reseed inserted zero rows and preserved booked fixture capacity. Consumer/Scheduler
controls were never changed; source/DLQ checks were empty. Final read-only plan:
**81 no-ops, zero changes**. Fresh teardown plan: **81 deletions**, not executed.
All resources, accounts and test data remain for separate teardown approval.

The final source correction passed **134 offline tests**, 15 OpenAPI paths, five
workspace builds/types and five isolated artifacts; Terraform fmt/validation and
fresh authenticated plans passed. Temporary localhost listeners/helpers were
stopped/removed; private binary plans/state/history are retained. LocalStack,
local state/configuration, accepted B reports and unrelated resources are unchanged.
No staging, commit or push was performed. Production frontend hosting/CI/CD,
representative backup/restore, workload levels, metrics/alerts and final reporting
remain later work; this pilot does not establish production availability or scale.

## Phase 7C Stage A - 3 December 2026

Current weather enrichment is implemented in Catalogue and the event detail UI,
with a fixed synthetic Colombo mapping, bounded HTTPS adapter, safe failure and
recovery, 60-second bounded success cache, and Open-Meteo/CC BY attribution.
One actual native provider request passed (26.8 Celsius, code 3, provider time
2026-12-03T10:45:00.000Z); fixture tests are separate evidence. See
[contract, terms and failure behaviour](external-weather.md).

The final offline check passed **133 tests**, **15 OpenAPI paths**, all **five**
workspace builds/types and five isolated Lambda checks. All five ZIPs were freshly
packaged. Only Catalogue changed; Reservation, publisher, Ticketing and registration
artifact hashes match the accepted follow-up. Both Terraform roots pass fmt/validate.

A fresh authenticated, STS-guarded read-only AWS plan matches **81 current HCL
resources / 81 guarded addresses / 81 creations**, zero updates/deletes and empty
prior state. All five planned source hashes match their ZIPs and the saved-plan
fingerprint includes all five. The offline graph has 81 nodes/109 edges and no
cycle. Account ending 7132, ap-south-1, eventsphere-praveen-pilot and unreserved
concurrency -1 are unchanged. Plan/review/manifest are ignored Phase 7C outputs;
this is preparation, not deployment. No approval file, apply or user creation ran.

The current read-only LocalStack probe found zero API/Lambda/table resources,
contrary to the handoff's expected retained deployment. The guarded plan proposes
53 creations. It was **not applied**: no baseline reconstruction, reseed, state/data
reset, container restart/recreation or persistence change was performed. LocalStack
weather/business execution is unverified in this session; native/fixture evidence
does not imply emulator or AWS success.

Stage B remains pending exact final-plan approval. Its combined checks must include
real attendee registration/email confirmation, unconfirmed denial, attendee-only
membership, unchanged five prepared account memberships, and actual More owned
events pagination beyond ten drafts with foreign-cursor denial, alongside ownership,
capacity, issuance, entry races/replay/redelivery and real AWS weather/UI checks.
No production hosting, backup/restore, load or alert requirement is completed here.

## Phase 7B registration follow-up - 3 December 2026

The reviewer found an organiser next-page defect despite the previous 113 offline
passes. The client/UI now use canonical query-only ?cursor=, with an offline
frontend-builder-to-actual-Catalogue regression: first/next pages succeed, the old
trailing-slash URL remains 400, and a foreign owner cursor fails before storage.
No server route/owner/version validation was loosened.

Attendee-only signup is prepared through the existing classic Hosted UI, library
PKCE/state/nonce/callback and a dedicated post-confirmation support function.
Verified confirmation adds only attendee; password reset never changes groups.
A group-less signed-in account sees access-not-ready, with no role fallback.
Required contact email, automatic verification, explicit ordinary app attributes
and COGNITO_DEFAULT are prepared; the five admin fixtures retain their controlled
username-only helper via Cognito's documented administrator exception. No private
mailbox/password/code was requested, read or stored in source/evidence.

The final offline check passed **123 tests**, all **five** workspace type/build
checks, **14 OpenAPI paths** and all **five** isolated artifacts. Both roots pass
format/validation. The offline AWS graph has **81 resource nodes / 109 edges** and
is acyclic: the function's dependencies are only role/log policy/log group, not
its pool. Exact name/output/plan/fingerprint/teardown guards include registration.
The three business APIs and four business artifacts remain; the fifth artifact
is authentication support. See [registration/recovery/privacy](attendee-registration.md).

This follow-up made no AWS calls/plans/deployments/user/email actions and did not
probe, deploy or reconstruct LocalStack. Local configuration remains 53 resources;
local source/state/backup/provider-lock hashes and the original Phase 7B completion
report match before/after. Earlier local evidence below remains historical. Real
email/Hosted UI/trigger IAM and the extra attendee journey are deferred until the
reviewed combined Phase 7C session with a fresh five-artifact plan/approval.
Phase 7C has not started. No staging, commits or pushes.

## Phase 7B - 3 December 2026

Organiser-owned draft create/list/detail/edit, conditional publication and owned
capacity configuration are implemented. Catalogue sets the verified subject as
owner, queries organiser-by-start using existing listingKey, and protects draft
versions/publication state. Reservation establishes capacity ownership through a
bounded protected Catalogue HTTP call, then uses owner/configuration-version/old-
total conditions and arithmetic on current remaining capacity. No sibling table
access, ownership adoption/transfer, scan, published metadata edit or distributed
transaction is introduced. See [organiser management](organiser-management.md).

The final full offline check passed **113 tests**, **14 OpenAPI paths**, all four
workspace type/build checks and four isolated Lambda verifications. Real local
management tests passed with synthetic host principals and explicit private HTTP
fixtures, including two-way ownership denials, edit/initialisation races,
point-in-time publish/replay/non-recursion, public index visibility, full
create-to-entry workflow, three incompatible plus three compatible booking/shrink
races, and lost committed initial/arithmetic responses with GET reconciliation.
The final management run verified **29 exact cleanup keys across five tables**;
its host HTTP results are not live Cognito or deployed management HTTP evidence.

The emulator again lacked the retained 53-resource baseline. Original state,
backup and provider lock were preserved. Exact owned absence/name checks and a
reviewed scoped local plan permitted **53 creations, zero changes/deletions/
replacements**, reconstructing the known synthetic stack with Phase 7B's GSI,
permissions and code. Conditional seeds inserted 8 Catalogue and 6 capacity rows.
This is synthetic reconstruction, not backup restoration or a claim that prior
data edits survived the externally absent stack. Configuration counts are
**53 local / 75 prepared AWS resources**, computed from HCL.

The My events panel uses the existing verified session and explicit displayed
versions. Conflicts/uncertain writes require refresh before further writes.
Public browsing remains available; staff entry retry/session isolation and
booking idempotency are retained. The two requested accidental question-mark
separators were replaced with plain hyphens. Five-user input guards now include
organiser-b; the private password file and live user helper were untouched.

Existing Reservation, automatic Scheduler/SQS issuance and Phase 7A entry
regressions also passed with exact cleanup and restored owned controls. Native
and deployed HTTP/proxy checks passed. The final reviewed bundle update changed
only Reservation in place; the refreshed local plan has **53 no-op actions**.
All 14 reconstructed baseline fixture hashes match before/after and committed
source; repeated seeds report 8/6 unchanged. Container identity/start/configuration
are unchanged, the owner GSI is active, all four Lambdas retain Node 24/x86_64
and unreserved concurrency -1, and schedule/mapping remain enabled.

No real AWS calls/account inspection, cloud plan/approval/deployment or user
creation occurred. Phase 7C has not started; real two-organiser UI/ownership and
final integrated screenshots remain for its reviewed combined AWS session.

## Accepted Phase 7A - 3 December 2026

Staff entry is implemented within Ticketing: one immutable ticket-keyed ledger
and an atomic conditional nested update prevent repeated admission while preserving
other tickets in the same set. Legacy two-field tickets remain readable as unused;
issuer redelivery preserves used state, source facts and IDs. The staff panel
retains uncertain operations in tab session state and distinguishes replay receipts
from new admission; attendee lookup displays individual status/time. Authentication
verifies once and evaluates required groups per route. See [entry design](ticket-entry.md).

The full offline check passed **100 tests**, ten OpenAPI paths, four type/build
checks and four isolated Lambda verifications. Real local entry tests passed:
three same-ticket races, three different-ticket races, replay/key/staff/body
conflicts, actual transaction rollback, committed-response loss, legacy handling,
attendee state and issuer redelivery. Exact cleanup removed and verified absence
of **10 dedicated random ticket sets and 12 entry records** (all 30 possible test
entry keys checked), without Reservation writes, table scans or queue purges.

The active emulator again had no owned baseline. Original local state, backup and
provider lock were preserved before refresh. The guarded reviewed plan applied
**53 creations, zero changes/deletions/replacements**: reconstruction of the known
52-resource synthetic baseline plus one entry table. Seeds inserted the absent
8 Catalogue and 6 capacity fixtures. This is reconstruction, not backup restoration.
The container was not restarted/recreated and persistence/configuration were not
changed. The retained local configuration owns 53 resources; AWS preparation
contains 63 resources, computed from HCL. AWS POST routing/invoke permission and
exact owned item grants are prepared only.

Existing real local Reservation and issuance regressions also passed, including
automatic Scheduler-to-ticket delivery and restored owned controls. The final
Ticketing bundle update changed one function in place; the subsequent refreshed
plan has **53 no-op actions**. Native/deployed HTTP checks passed; all 14 baseline
fixtures match source and container identity/start/configuration are unchanged.

No real AWS account/API/plan/approval/deployment/user work was performed in 7A.
The Phase 6 teardown below is historical evidence, not a new AWS inspection.
Real staff/Cognito/manual entry and final integrated screenshots remain for the
reviewed combined Phase 7C session. At that stopping point Phase 7B had not started. No staging/commit/push.

## Historical Phase 6 status

Updated **2 December 2026**. **Phase 6 deployed/tested and its separately approved
AWS teardown completed. No owned pilot AWS resources remain running.**

## Current state after approved teardown

The exact private target, STS identity, reviewed destroy-plan SHA256 and expected
HCL/provider-lock/four-artifact fingerprint matched before approval-file creation.
The guarded workflow applied only **59 deletions: 0 additions, changes or replacements**.
Terraform state now owns **zero resources**. Its populated before-teardown snapshot,
current state/backup, reviewed plans and historical completion/evidence remain.

- **29 exact read-only absence checks passed**: four Lambdas, four tables, REST API,
  Cognito pool/client/three groups/domain, two SQS queues, mapping, Scheduler
  schedule/group, five roles and four log groups. Domain description was empty.
  API children/permissions, indexes, inline policies, redrive policy and synthetic
  users were removed through their reviewed dependent/parent deletions.
- The four synthetic users and all owned pilot application data, including the two
  verified bookings/ticket sets, were deleted by the approved infrastructure teardown.
  This was resource removal, not a backup restore or retained cloud data claim.
- LocalStack container identity/image/start/mounts/networks/port bindings and local
  state/backup/provider-lock hashes matched before/after. All **14 exact local
  fixture-read hashes** matched; no local mutation command ran.
- Private target/config/credentials/password-input hashes are unchanged. The same
  admin identity still passes STS; its access key and unrelated AWS resources were
  not modified. Destroy approval was consumed and the AWS deployment gate removed.
- Source, useful tests, locks and state/history remain. No staging, commits or pushes.
  A future AWS run needs a fresh reviewed plan/approval and recreated fixtures/users;
  deleted gateway/pool IDs and old approvals cannot be reused. Native/local workflows
  retain their own state/data. No task-owned browser/helper listener remains.

The earlier live results below remain historical verification evidence; they do not
mean cloud resources are still deployed. Entry/re-entry, organiser management,
external API/notifications, cancellation/compensation, workload levels, representative
backup restore, useful alerts, frontend cloud hosting and CI/CD remain later scope.

## Historical Phase 6 AWS deployment and testing

The approved 59-creation saved plan and expected fingerprint matched the exact
private target, STS identity and all four artifacts before guarded apply. Terraform
reported **59 added, 0 changed, 0 destroyed**. The configured account ends 7132,
region ap-south-1, prefix eventsphere-praveen-pilot. No unrelated resource, admin
IAM identity/access key, account quota or LocalStack configuration was changed.

- The deployed inventory was: three Node 24/x86_64 HTTP services, Reservation publisher, four owned
  on-demand tables, REST gateway, Cognito pool/client/domain/groups, source SQS/DLQ,
  mapping, Scheduler group/schedule and scoped IAM/logging. All four functions use
  unreserved concurrency -1; mapping max concurrency is two. No cloud frontend.
- Seed inserted eight events and six inventory rows; four synthetic test users
  were recreated from private inputs with messages suppressed. Repeat seeds left
  all 14 fixtures unchanged and preserved consumed counters and ticket IDs.
- Real Hosted UI tests passed **31 assertions** across attendee A/B, organiser and
  venue-staff. A confirmed one place, automatic Scheduler -> publisher -> SQS ->
  Ticketing issued one ticket in about 12 seconds **before any manual publisher use**.
  Same-key replay retained the original receipt, capacity 4 -> 3 and ticket ID/time.
  Missing/invalid/ID tokens returned 401; B's record access returned 404; both staff
  roles returned 403 for tickets, reservations and confirmation. Input/key/capacity
  denials passed without a second decrement.
- A second main-app booking showed pending during a bounded owned mapping pause,
  then recovered without rebooking. Strong reads verified one ticket, capacity
  12 -> 11, SENT publication and matching owner/source. Operator confirmed ready,
  reload/own retrieval with the same ticket, both staff no-booking messages and
  final sign-out. The mapping was restored Enabled with its original settings.
- After automatic proof was preserved, exact-ID requeue plus one guarded manual
  publisher send redelivered A's committed event. Ticket ID/issue time, source facts
  and capacity stayed unchanged. Both bookings/tickets were retained during review and removed only by the
  subsequently approved teardown.
- All three HTTPS/public and real Vite proxy health routes, browsing/pagination,
  privacy, validation and Reservation's real Catalogue HTTP dependency passed.
  Bounded owned logs showed SENT/ISSUED_OR_REPLAYED correlation with no detected
  credential/bearer/subject-shaped fields in the inspected samples.
- Final guarded pre-teardown AWS plan had **59 no-op actions**. The exact 59-deletion
  plan was reviewed, separately approved and applied; absence/zero-state results
  are recorded above. No required Phase 6 browser checks remain pending.

## Historical Phase 6 Stage A results

- Reused the running localstack-aws (2026.11.2 Pro) without restart/recreation or
  configuration changes. The retained 28-resource baseline was absent. Original
  state/backup/provider lock were preserved before refreshed planning.
- Reviewed and applied **52 local creations, 0 changes/deletions/replacements**:
  the missing 28-resource Catalogue/Reservation baseline plus 24 issuance resources.
  Seeds reconstructed 8 committed Catalogue fixtures and 6 capacity rows, without
  claiming prior data edits or a backup restore. The recreated stack/state remain.
- Confirmations atomically write PENDING publication, bounded publisher uses the
  sparse GSI, SQS/DLQ deliver to independent durable Ticketing. Exact-ID operator
  inspection/requeue and four isolated artifacts are available. AWS own-ticket
  API verifies Cognito access tokens/attendee ownership; local protected routes
  remain unavailable. Check tickets/pending/ready UI is implemented.
- **91 offline tests** passed, with lint/format, four type/build checks, nine OpenAPI
  paths and four isolated Lambda artifacts. Actual signed-JWT checks cover ID,
  wrong pool/client, expiry/tamper, roles/ownership and controlled dependency errors.
- Real local regressions passed: Catalogue browsing/privacy, deployed Reservation
  availability/Catalogue HTTP, Ticketing health/local protected 404, and retained
  database races/idempotency/exhaustion. Reservation test verified 17 exact row keys
  absent. Ticket integration verified 13 exact row keys absent and queues empty.
- Real scheduled publisher -> SQS mapping -> Ticketing persistence passed. Delayed
  mapping recovery, duplicate identity/IDs, real concurrent conditional inserts,
  malformed quarantine, conflicting/partial failures and actual redrive were
  exercised. Send/mark/write response loss was injected at real-storage boundaries;
  partial batch delivery used direct deployed consumer invocation with received
  messages, and DLQ visibility was expedited for exact test IDs. These distinctions
  matter; they are not an AWS IAM or unattended visibility-timing demonstration.
- The first integration cleanup failed on a test-only nested owner condition;
  exact logged IDs were recovered, remaining synthetic rows removed conditionally,
  controls restored and the corrected full test passed. No queue purge/table scan.
- Final local Terraform plan: **52 no-op actions**. Scoped mapping/schedule settings
  restored. No new local identity fallback or protected route was added.
- Fresh guarded AWS plan: **59 creations, 0 updates/deletions/replacements** for the
  configured account ending 7132, ap-south-1, eventsphere-praveen-pilot. All four
  Lambdas use unreserved concurrency -1. Masked manifest/review and exact saved plan
  are available in ignored phase/private operational directories. No AWS resources,
  seed, users, quota/IAM changes or apply approval were created in this stage.

See [issuance design, limits and recovery](ticket-issuance.md),
[local commands](../infra/local/README.md) and [AWS procedure](aws-pilot.md).
Native diagnostics retain all three services; local gateway diagnostics select
Catalogue/Reservation; AWS web selects all three explicitly. Enabled failures remain
visible. The Stage B results above supersede the earlier plan-only AWS status. There is no QR/PDF, email, staff entry,
frontend cloud hosting, load/DR/backup-restore evidence or complete assignment claim.

## Historical Phase 5 outcome

Phase 5 deployed/tested Catalogue and Reservation with real Cognito, then removed
all 35 owned resources after exact teardown approval. Preserved state owns zero
AWS resources. The historical details below describe that completed run, not the
extended Phase 6 deployment.

## Historical Phase 5 approved teardown

The exact private target, saved destroy-plan hash and current artifact/HCL/target
fingerprint matched the user-approved 35-deletion plan. STS matched before the
guarded destroy. Terraform reported **35 destroyed, 0 added, 0 changed**.

The owned API, two Lambdas, three tables, Cognito pool/domain, two application
roles and log groups were verified absent. Their child API resources, Cognito
client/groups/synthetic users and application data were removed with the approved
parents. Terraform owns **zero resources**; state, backup, lineage and a private
populated before-teardown snapshot remain preserved. This was resource teardown,
not state deletion or a backup/restore demonstration.

LocalStack identity/configuration, local state/backup/provider lock, source
infrastructure and Lambda artifacts are unchanged. The same existing admin
principal still passes STS with the unchanged project credential/config files.
No admin identity, access key or unrelated AWS resource was modified. The
teardown approval was consumed; no deployment approval remains active.

To run the AWS pilot again, generate and review a fresh plan and obtain approval
before applying, then reseed/recreate synthetic users. Prior binary plans are
retained records, not reusable approvals. Frontend AWS mode needs that new
deployment; no task-owned local frontend listener is running.

## Historical AWS pilot deployment and verification

The exact private target, approved saved-plan hash and current artifact/HCL
fingerprint matched before approval-file creation and guarded apply. Terraform
applied **35 additions, 0 changes, 0 destroys**. The separate AWS root/state owned
two Node 24/x86_64, 256 MiB Lambdas, regional REST gateway, three exclusive tables,
scoped IAM/logging, Cognito LITE/classic public client/domain and three groups.
Both functions were Active and used **unreserved concurrency (-1)**, sharing the
account pool without per-function reservations/caps. No frontend cloud hosting
or Ticketing infrastructure was added. Personal operator configuration stays private.

Eight Catalogue fixtures and six inventory rows were inserted. Four synthetic
users were admin-created with invitations suppressed and passwords supplied only
through the ignored private input. Reseeding reported Catalogue 8 unchanged and
inventory 6 unchanged, preserving the consumed counters; no data reset/restore.

- Real gateway and Vite proxy health/browsing/future availability passed. Six
  published events, draft privacy, bad-ID validation and sold-out zero were checked.
- Operator-assisted real Hosted UI sessions and browser requests passed: attendee
  A confirmation/replay/own lookup 200, changed request/key conflict 409, caller
  identity injection 400, missing/invalid/ID tokens 401. Another attendee received
  404; organiser and venue-staff received 403 for booking and lookup.
- Exact strong DynamoDB reads confirmed the one-place helper booking, capacity
  **4 -> 3**, and absence of the failed insufficient-capacity reservation. Replay
  caused no second decrement; the insufficient request caused no partial write.
  These were real AWS transactions, not a test-store result. Other manual UI
  bookings were preserved during testing and removed only by the approved teardown;
  this was not a load or race campaign.
- Owned CloudWatch samples had generated request IDs/routes/statuses and Node 24
  startup records, without detected bearer/JWT/credential/code-shaped values.
  This is a bounded sample, not a guarantee about all future logs.
- Full offline check passed **79 tests**, lint/format, four type checks/builds,
  eight OpenAPI paths and 12 isolated v1/v2 adapter invocations. A guarded
  post-deployment plan had **35 no-op actions**. Local read-only readiness passed.

Live browser automation was unavailable. Operator-assisted browser result files
contain only statuses/public IDs; no passwords or tokens were collected. Operator-confirmed
main-app Reserve/Retrieve/logout outcomes, exact deployment/teardown plan hashes
and clean source exports are in ignored phase completion evidence. State and
evidence remain retained; synthetic cloud users/data were removed only after
explicit approval of the exact teardown plan.

## Historical Stage A preparation

Stage A prepared the isolated root, explicit local/AWS configuration, exact-pool/
client access-token verification, AWS-only protected endpoints and PKCE/session/
stable-attempt UI. Its initial private-input blocker was resolved by the operator;
read-only planning and quota/domain review followed. The account quota could not
reserve 5 for each function, so the user approved -1, a fresh plan and then that
exact saved plan's deployment. Local mode still has no protected booking routes,
identity fallback or sibling data access; the atomic domain algorithm is unchanged.

## Historical Phase 5 LocalStack observation

Before Stage A edits, the active container identity/start differed again from the
Phase 4 instance. All 14 exact fixture reads returned ResourceNotFoundException
(owned tables absent) despite retained 28-resource local state. This task did not
reconstruct/seed/apply anything locally. The state and backup were preserved;
the historical Phase 4 verification below does not establish current availability.
Source now sets `DEPLOYMENT_ENV=local` explicitly for a future authorised local
deployment; no local runtime or container configuration was modified. Final
read-only comparison matched container identity/image/start/mounts/networks/bindings,
local state/backup/provider-lock hashes and all 14 exact read outcomes.
Read-only `check:localstack` passed: version 2026.11.2, Pro, persistence disabled,
REST/Lambda/DynamoDB/Logs listings empty, service access and Node 24 runtime metadata
available. No deployed execution/business smoke is claimed for this empty instance;
the task did not probe Cognito entitlement or attempt local recovery.

## Historical Phase 4 recovery and retained state

Initial inspection found a different running localstack-aws container and empty
REST/Lambda/DynamoDB/log listings despite retained 16-resource Catalogue state.
The old table returned ResourceNotFoundException. The user explicitly approved
reconciliation and reconstruction of only that owned baseline plus Reservation.
Original state and backup were preserved unchanged as ignored phase evidence.

Applied the refreshed/reviewed **28 additions, 0 changes, 0 destroys**.
The previous gateway was already absent; a new API **ni0oo3l3l9**, stage local,
was created. No snapshot replacement was needed in this recovery. Eight committed
Catalogue fixtures were reconstructed, not prior data edits. This is not a tested
backup restore. Six Reservation inventory rows were inserted; second seeds left
Catalogue 8/Reservation 6 unchanged, without conflicts.

At Phase 4 completion the 28-resource stack, 14 main fixture rows and local state
were retained. Both eventsphere-local-catalogue and eventsphere-local-reservation used
nodejs24.x/x86_64,256 MiB/10 seconds, independent handler-only bundles/roles, scoped
policies and three-day log groups. Ticketing remains undeployed.
Runtime IAM: Catalogue GetItem(table)/Query(index); Reservation GetItem(capacity)
only; separate logging. No deployed reservation-table/write permissions.

## Historical Phase 4 verification

- Clean npm ci passed; zero audit vulnerabilities. Reservation SDK client and
  document client 3.1182.0 match Catalogue. One lockfile/strict pinned esbuild
  approval retained; dev Node 26.13.1/npm 12.2.3, backend Node 24.
- Offline checks cover six OpenAPI paths, 65 tests, four type checks/builds and
  12 isolated adapter invocations. Permanent guarded DB integration is separate.
- Reconstructed Catalogue regression: six published events across four limit-2
  pages, detail/privacy, invalid 400, missing/draft 404, direct Lambda and health.
- Real deployed Reservation REST/direct Lambda: public capacity for all six events,
  valid zero, invalid UUID 400, missing/draft equivalent 404, no private fields.
  It consumed the actual Catalogue gateway and read its own DynamoDB table.
- Real DynamoDB domain integration: three final-place races each produced one
  confirmation/remaining 0; four identical concurrent requests and sequential
  replay produced one record/decrement (5→3); different payload conflicted;
  two attendees sharing key text produced two records (2→0). Consumed reseed
  kept 1/3; insufficient quantity left no record or partial decrement.
  Catalogue was a labelled injected test double in these DB tests.
- All 6 temporary inventory IDs and 11 reservation keys verified absent. Independent
  reads confirmed all 14 main Catalogue/inventory rows unchanged after tests.
- Both real service paths passed Vite proxy smoke. Served HTML/modules and actual
  bundled frontend clients passed, including zero capacity and scoped health
  states available/available/disabled with zero Ticketing requests.
- Native Reservation independently read real Catalogue HTTP/inventory on loopback

3302. Port 3002 returned EACCES even without a listener; no system change was made.

- Lambda runtime logs confirmed both Reservation dependency hosts use
  localhost.localstack.cloud:4566. Selected active-container identity/image/start/
  mounts/network/bindings matched before/after. localstack-manual untouched.
- Final Terraform plan has 28 no-op actions; current completion report records
  package checksums/check logs and review ZIP. Task listeners were stopped.

## Boundaries and remaining requirements

Local mode exposes only public advisory availability and liveness. AWS implements protected confirmation/own lookup using verified attendee identity;
offline tests and actual live evidence are distinguished above. No fake
identity/header trust or Lambda test dispatch exists.

AWS ticket verification, entry, external API, organiser management, cancellation/compensation,
metrics/load/500-user scale, representative backup restore, AWS frontend hosting
and CI/CD remain pending. Live IAM denial was not deliberately induced.

Earlier local visual interactions were manual; this AWS phase uses the operator's
browser. See phase completion for exact reported UI outcomes. A general responsive,
keyboard and accessibility audit remains outside this bounded pilot verification.

Source brief remains absent; intended 29 January 2027 submission needs official
verification. Handoffs/reports/logs/state/exports stay ignored. No staging,
commits, pushes, emulator restart/recreation or configuration changes by this task.
