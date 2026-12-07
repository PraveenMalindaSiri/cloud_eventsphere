# AWS pilot: prepare, review, then deploy

Stage C hosted acceptance and its separately approved exact teardown are complete: three frontend objects and 91 owned resources removed, owned absence verified and zero-resource/zero-output state retained with lineage/history intact. Acceptance is historical; dedicated pages/owner history source and LocalStack support remain. Follow [current status](PROJECT_STATUS.md), [booking history](booking-history.md) and the Stage C handoff. The source still declares 91 addresses and five exact publication paths; any later deployment needs a fresh exact plan/approval and new outputs. No general cleanup or CI/CD has begun.

Historical Phase 8A Stage B deployment/hosted acceptance and its separately approved teardown are
complete. The exact three frontend objects and 91 owned resources were removed;
owned absence and zero-resource state were verified with lineage/history retained.
Accepted reports remain historical. No live Gateway/pool/client/distribution ID
or prior approval may be reused for a future deployment; obtain a fresh plan.

The current Phase 8A hosting preparation is described in
[frontend hosting](frontend-hosting.md). It extends the accepted 81-resource backend
to 91 declared resources and adds source/edge/build fingerprints and exact hosting
operation approval. Use phase-relative `--output-dir` for plans and source exports.
The operational instructions below describe the current 91-resource root, with
five Node 24/x86_64 artifacts, five tables and attendee registration. The explicitly
historical sections retain earlier phase inventories and outcomes.
Attendee/organiser verified-email self-registration is implemented in the current source; Stage D deployment/acceptance requires fresh review.
Frontend publication remains a separately approved Stage B operation.

Stage A prepares source and a read-only plan. Stage B requires the user's approval
of that exact account, region and saved plan before any apply. No AWS resources
have been created by Stage A. Phase 5 Stage B deployed/tested its approved
pilot and completed a separately approved teardown. Phase 6 subsequently recreated and verified the extended 59-resource pilot. It
was then removed after exact 59-deletion approval; state/history remain. A future
new deployment needs a fresh plan and approval. See [current status](PROJECT_STATUS.md) for actual live evidence.
LocalStack uses its separate root/state and is preserved.

## Private operator preparation (PowerShell, repository root)

Use Node 26.13.1/npm 12.2.3, the installed AWS CLI v2 and Terraform >=1.16.3 <2.
Choose your **personal account**, one commercial AWS region and an existing
appropriate deployment identity. Do not use the lab account or root credentials.
Do not run global `aws configure`, search for credentials, create an IAM user or
grant AdministratorAccess to make a failure disappear. The wrapper reports a
failed action when AWS supplies it; ask your account administrator about that
specific provisioning permission.

Create `.local/aws/` (ignored), then copy these safe templates:

```powershell
New-Item -ItemType Directory -Force .local/aws
Copy-Item infra/aws/target.example.json .local/aws/target.json
Copy-Item infra/aws/access.example.txt .local/aws/credentials
Copy-Item infra/aws/config.example.txt .local/aws/config
```

Edit the three files **locally**, without printing their contents or placing
values in shell history/chat/screenshots:

- `target.json`: expected 12-digit `accountId`, chosen `region`, unique lower-case
  `prefix` matching `eventsphere-[a-z0-9][a-z0-9-]{2,24}`,
  `personalAccountConfirmed: true`, and `reservedConcurrency: -1`.
  The prefix is also the Cognito domain prefix; choose an available one.
- `credentials`: only `[eventsphere-pilot]`, with `aws_access_key_id`,
  `aws_secret_access_key` and, preferably, temporary `aws_session_token`.
  Remove the session-token line only if the existing identity truly uses
  long-lived credentials. Replace every template placeholder.
- `config`: only `[profile eventsphere-pilot]`, `region` equal to the target,
  and `output = json`. Role chaining, credential processes, SSO configuration
  and extra/default profiles are deliberately unsupported by this small wrapper.

Use direct files inside this project, not links to another location. Obtain and
renew temporary credentials through your existing authorised account process;
replace all three credential fields privately when they expire. Never copy
credentials into `.env`, Terraform variables, `VITE_*`, source or reports.
Vite denies the private directories, but the project should still be used only
on the developer's computer and source reviewed before publication.

## Stage A commands and plan review

```powershell
npm ci
npm run check
npm run package:lambda
npm run aws:infra -- init
npm run aws:infra -- fmt
npm run aws:infra -- validate
npm run aws:infra -- plan --output-dir docs/phases/phase-08/A/stage-a
```

`init` downloads only the locked provider from its registry; it does not choose
an AWS account. Formatting/validation need no credentials. Every authenticated
command first validates these private files and calls STS GetCallerIdentity,
aborting unless its account matches. Child processes discard inherited AWS
credentials/endpoints, proxies, Terraform overrides and LocalStack configuration;
they select only this profile/region, `infra/aws/`, its local state and default
workspace. There is no metadata/default-profile fallback or arbitrary CLI passthrough.
TLS validation remains enabled. Do not bypass the wrapper with ad hoc AWS commands.

With the phase command above, the plan is saved to
`docs/phases/phase-08/A/stage-a/apply.tfplan`, with its private operational manifest
alongside as `apply.tfplan.json` (it contains the exact account target). Select a
fresh run subdirectory for a later plan; preserve the reviewed bytes. The wrapper's
legacy default remains `.local/aws/` when no output directory is supplied.
Mask account identifiers
when copying a review manifest into phase evidence. Review account/region/prefix, **each resource address**,
actions, privileges, artifact fingerprint, plan SHA256 and cost settings. A fresh
deployment should have only creations and no existing-resource changes/deletions.
The source declares **91 resources**; this is an expected inventory, not an
authenticated plan result. Missing inputs, STS/permission failures or a domain
collision must be resolved before Stage B. A changed target, configuration,
artifact, replacement or material expansion needs a fresh plan and review.

| Scope       | Resources and permissions                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application | Five Node 24/x86_64 Lambdas: three HTTP services, Reservation publisher and attendee-registration support; exclusive service roles and scoped service-local data permissions                                      |
| Storage     | Five on-demand tables, Catalogue published/organiser indexes, Reservation pending-publication/attendee-by-created indexes and Ticketing entry ledger; fixtures are conditional seed data, not Terraform resources |
| API         | One regional REST API, pilot stage, three proxy integrations and invocation permissions restricted to their service paths; method throttles                                                                       |
| Identity    | One LITE pool, classic hosted UI v1, public code-flow client without a secret, Cognito-prefix domain, attendee/organiser/venue-staff groups                                                                       |
| Operations  | Separate scoped log policies and three-day log groups; no provisioned concurrency, tracing, detailed metrics or gateway request-body logging                                                                      |

Reservation transactions require the underlying item actions above, not an IAM
action called TransactWriteItems. See [AWS transaction permissions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html).
The deployment identity separately needs provisioning, PassRole, fixture writes
and synthetic-user administration; these are not application-role grants.

The three HTTP functions and publisher use 256 MiB (Catalogue 10s; Reservation,
Ticketing and publisher 15s). Registration uses 128 MiB and 4s. All five use
unreserved concurrency -1, sharing the account pool. API throttles remain
5 requests/s, burst 10. This neither demonstrates 500 users nor caps spending.
Phase 6 adds one source queue/DLQ, mapping max concurrency 2 and a one-minute
Scheduler. See [issuance operations](ticket-issuance.md) for exact IAM, retention,
visibility, retries and idle usage. No new quota reservation is requested.

Self-registration requires verified email using COGNITO_DEFAULT and the existing
post-confirmation trigger's immutable attendee/organiser allowlist. See [current registration](attendee-registration.md). SMS and self-service account recovery are
disabled; recovery is admin-only. Access/ID lifetimes are ten minutes. Pricing
depends on account eligibility/credits, region and actual usage. Review current
[Cognito](https://aws.amazon.com/cognito/pricing/),
[Lambda](https://aws.amazon.com/lambda/pricing/),
[API Gateway](https://aws.amazon.com/api-gateway/pricing/),
[DynamoDB](https://aws.amazon.com/dynamodb/pricing/) and
[CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) pricing in your account.
No zero bill or maximum bill is promised. Budget notifications are alerts, not
spending caps. Billing settings are the operator's responsibility.

## Stage B procedure — only after exact plan approval

Do not execute this section during Stage A. After the user approves the manifest's
target and plan hash, create `.local/aws/approval.json` locally with exactly
`operation: "apply"`, `accountId`, `region`, `prefix`, `planSha256` and the exact
`hostingScope` object copied from that reviewed private operational manifest.
The wrapper validates the target, STS, saved plan/hash
and current source/artifact fingerprint again; it consumes the approval after use.

```powershell
npm run aws:infra -- apply --output-dir docs/phases/phase-08/A/stage-a
npm run aws:infra -- outputs
npm run aws:infra -- seed
# Populate the private user input described below before running users:
npm run aws:infra -- users
npm run aws:infra -- frontend:publish --output-dir docs/phases/phase-08/A/stage-b
# Optional localhost development against the same deployed APIs:
npm run aws:infra -- web
```

Seed writes only the approved Catalogue/capacity tables, inserts absent synthetic fixtures,
preserves matching/consumed inventory and reservations, and reports conflicts
instead of resetting them. No LocalStack data/state is copied. Event dates begin
in January 2027: choose a genuinely future published event for positive checks;
already-started events correctly return 404. Review dates before submission/viva;
propose any refresh explicitly without overwriting existing reservations.

Before `users`, create ignored `.local/aws/users.json` in a private editor: an
object with exactly `attendee-a`, `attendee-b`, `organiser`, `organiser-b` and `venue-staff`, each
mapped to a distinct password. Use 14–128 characters with upper/lower case,
number and symbol, no whitespace. Do not put passwords in arguments/history.
The reusable helper suppresses invitations, creates only those users, sets
permanent passwords through a private temporary file removed in `finally`, and
assigns the corresponding groups (the attendees share attendee and the organisers
share organiser). Rerunning
updates their passwords/groups; it does not create another pool. No passwords
enter Terraform, output or process arguments. Preserve/delete the operator input
privately as appropriate; never package it.

Open **http://localhost:5173**, not 127.0.0.1. The exact callback is
`http://localhost:5173/auth/callback`; logout returns to `http://localhost:5173/`.
The wrapper validates Terraform outputs and starts only Vite, forwarding the
three service paths to HTTPS with correct upstream Host, Authorization and
Idempotency-Key. All three service diagnostics are enabled explicitly through VITE_HEALTH_SERVICES. No production CORS or
frontend hosting is provided by this development proxy. Hosted acceptance instead uses the separately approved CloudFront origin and publisher described in frontend-hosting.md.

`oidc-client-ts` handles authorization code/PKCE S256, state and nonce; tab-scoped
sessionStorage holds protocol/session data and pending booking attempts. Closing
the tab clears these; avoid doing so while a booking result is uncertain. There
is no background refresh system: expired/rejected sessions require sign-in again.
Local sign-out clears the session and uses Cognito's documented logout URL; it
does not instantly invalidate every previously issued JWT. See
[PKCE](https://docs.aws.amazon.com/cognito/latest/developerguide/using-pkce-in-authorization-code.html)
and [logout](https://docs.aws.amazon.com/cognito/latest/developerguide/logout-endpoint.html).

The backend, not an API Gateway Cognito authorizer, verifies access tokens for
the exact pool/client using `aws-jwt-verify`; only verified attendee `sub` enters
the domain. ID/invalid/missing tokens yield 401, valid non-attendees 403, verifier
dependency failures controlled 503. No development identity bypass exists.
Browser role checks only control presentation. Local mode keeps booking routes absent.

For a handful of synthetic requests, record actual versus expected results:

1. All three health endpoints, public list/detail and future-event availability work.
2. Operator signs in/out using Hosted UI, verifies callback and expiry/re-sign-in.
3. Attendee A reserves one or two places and records the public ID. Retry the
   same operation/key/body: one record/decrement; changed quantity/same key: 409.
   After timeout/lost response/503, use **Retry same booking**; do not start a new
   attempt. The pending key/body survive navigation and re-sign-in in that tab.
   Start another booking only after a confirmed result or definitive rejection.
4. Availability refresh shows the decrement. A retrieves the ID; B receives 404.
   Organiser/staff have no booking controls and direct attendee operations yield 403.
5. Through bounded requests from the developer's browser, test missing/invalid/ID
   tokens and insufficient capacity. Keep tokens in memory only: never copy them
   to shell arguments/reports/screenshots. Preserve same-key retries and inspect
   exact owned rows before/after when verifying no partial write. Offline JWT/domain
   tests are deterministic supporting evidence, not a substitute for these live checks.
6. Review only owned Lambda logs: useful request IDs/route/status, no authorization
   values, codes, passwords or private headers. Run an unchanged AWS plan. Check
   LocalStack state/data separately without mutations. Stop the owned Vite process.

Record manual browser steps as pending until actually performed; unit tests do
not establish live IAM, Cognito or rendered behaviour.

## Reviewed teardown

After Stage B verification, run
`npm run aws:infra -- destroy-plan --output-dir docs/phases/phase-08/A/stage-b/teardown`.
Review the exact owned addresses, target, saved plan SHA256 and the exact
frontend-object cleanup list/digest in that folder's private manifest, then ask
for separate teardown approval. Only after approval create `approval.json` with
`operation: "destroy"`, `accountId`, `region`, `prefix`, `planSha256` and the exact
`frontendCleanupSha256`. No apply hostingScope is used for destroy. Run
`npm run aws:infra -- destroy --output-dir docs/phases/phase-08/A/stage-b/teardown`
only after that approval. The wrapper validates all bound inputs before exact
object deletion and infrastructure removal, and verifies CloudFront, OAC, callback,
custom policies, bucket and the owned API, Lambdas,
tables, pool, queues/mapping/schedule/group, roles and log groups absent and empty resource state, retaining
`removal.json` in the selected teardown directory. Report any failed/remaining resources explicitly.
Do not delete state instead of infrastructure. LocalStack is outside this root.
Teardown deletes synthetic users and pilot data; recreation needs infrastructure,
seed and user setup. Synthetic reseeding is not a tested backup restore.

AWS ticket authentication/scheduling/UI verification passed in Phase 6 Stage B.
Phase 7 subsequently verified organiser management, entry and registration, then
completed its separately approved teardown. Phase 8A prepares frontend hosting;
its actual hosted acceptance status is recorded in [project status](PROJECT_STATUS.md).
Representative backup/restore, performance/monitoring and CI/CD remain later work.

## Historical Phase 6 Stage A review

The extended root plans 59 creations from the retained empty state. No apply
approval or AWS resource creation is authorised in Stage A. Read the fresh ignored
phase-06 AWS_PLAN_REVIEW.md and masked manifest before approving an exact new plan.
Phase 5 approvals and gateway/pool IDs cannot be reused. After approval, extend
the bounded live checks with automatic scheduled ticket issuance, same IDs on
replay/reload, attendee-B 404, staff 403 and missing/invalid/ID-token 401. Let the
operator check pending/ready/retry UI in a real Hosted UI session, then obtain a
no-change plan and a separately reviewed teardown. No screenshot collection is
required. Publisher/recovery operations are deployment-gated and Stage B only.

## Historical Phase 6 Stage B outcome

The exact approved 59-creation plan was deployed and tested with all four functions
using unreserved concurrency -1. Real Cognito ticket/API/role checks, automatic
scheduled issuance before manual publisher use, exact-ID duplicate recovery, a
bounded owned mapping pause/resume, and operator pending/ready/reload/sign-out
checks passed. Public/actual Vite proxy paths and reseed preservation passed.
See PROJECT_STATUS.md and ignored phase-06 completion/teardown manifests for exact
results. The user subsequently approved the exact 59-deletion teardown; all
reviewed resources, synthetic users and application data were removed. Current
AWS state owns zero resources. Future deployment and teardown each need their
own exact plan approvals. Temporary browser helpers are removed after
testing; they are not runtime authentication or application endpoints.

## Historical Phase 7A preparation

Both roots now include the Ticketing-owned ticket-entries table and exact item
grants. AWS alone adds a POST method/integration and route-scoped invoke permission
while retaining GET. The future owned configuration has 63 resources (computed
from HCL), including five tables; historical 59-resource evidence above is Phase 6.
No Phase 7A AWS account inspection, plan, approval, user creation or deployment is
authorized. The retained AWS state/history remain untouched. Final combined plan
and real staff/role/owner/replay/UI checks belong after the Phase 7C review.
See [entry design and local verification](ticket-entry.md).

## Historical Phase 7B preparation

The current HCL declares 75 resources; the earlier Phase 7A count of 63 is historical.

The prepared configuration adds the organiser GSI to the existing Catalogue table,
same-service item grants, Cognito settings for Catalogue, bounded private service
base URLs, explicit Catalogue POST/PUT and Reservation POST/PUT integrations and
route-scoped invoke permissions. AWS proxy reads use GET; no ANY write method is
needed. Entry GET/POST and storage remain. This is source preparation, not a cloud
plan or deployment. See [organiser rules and limitations](organiser-management.md).

The future user helper requires exactly five named inputs: attendee-a, attendee-b,
organiser, organiser-b and venue-staff. The operator adds organiser-b privately to
.local/aws/users.json during the final authorised session. No password file was
read/overwritten and no users were created in Phase 7B. Historic four-user Phase 6
results above remain historical. Do not run the final cloud plan or Phase 7C yet.

## Historical Phase 7B registration preparation

The current source has 81 AWS resources and five Lambda artifacts; 75 resources
and four artifacts above describe the pre-registration preparation. Self-sign-up
uses required contact email, automatic code verification and COGNITO_DEFAULT with
LITE/classic retained. Username/aliases/password policy are unchanged. The admin
five-user helper remains SUPPRESS plus permanent-password setup without email
inputs, using the documented administrator exception to required attributes.
No private user inputs were opened/changed. See [registration and exact recovery](attendee-registration.md).

The new support role/log/policies/function/invoke permission are AWS-only; local
configuration/state remain unchanged. Offline fmt/validate/graph commands do not
authenticate or contact AWS. The fifth ZIP is part of saved-plan fingerprints and
review manifests/teardown checks, so older plans cannot be reused. No fresh plan,
approval, deployment, lookup, signup or email action ran in this follow-up.

## Historical Phase 7C Stage A stopping point

The latest configuration and fresh authenticated plan each contain 81 resources,
computed from current HCL and compared with the closed guard and saved plan. All
81 actions are create from empty prior state. Historical counts above are not the
current deployment inventory. The five independently packaged artifacts are
Catalogue, Reservation, publisher, Ticketing and attendee-registration; all five
are included in the wrapper fingerprint and matched against planned source hashes.
The weather route uses the existing Catalogue GET proxy and adds no resources.
See [weather boundaries](external-weather.md) and the ignored Phase 7C review and
sanitised manifest for the exact plan SHA/fingerprint. No approval file or apply
was performed. Any configuration, target or artifact change requires a fresh plan.

After exact plan approval, wait for the complete apply before sign-up: the attendee
group, post-confirmation invoke permission and exact-pool AdminAddUserToGroup policy
must all be ready. The graph remains acyclic: pool depends on the function; the
function's role/log chain does not depend on the pool. Its attendee policy and
Cognito invocation grant depend on the pool separately. Do not move that policy
into the function's depends_on chain or add a pool ID environment variable.

The later combined session must use a controlled inbox and private synthetic
credentials to exercise real Hosted UI Sign up, email code confirmation, blocked
unconfirmed access, PKCE callback, attendee-only membership, reservation/issuance,
privileged-operation denial and cross-attendee denial. Preserve and check the five
prepared accounts' memberships. A missing attendee group assignment remains
access-not-ready; follow the scoped recovery guide, never weaken authorization.
Create enough owned drafts to cross the default ten-item page, click the actual
More owned events control and verify query-only ?cursor= and cross-owner denial.
Complete 7A/7B capacity/ownership/entry races/replay/redelivery and real AWS weather
and UI checks. Native provider success is not evidence of AWS outbound success.

Teardown requires a new exact reviewed destroy plan. Include all current declared
resources, including registration function, role, both inline policies, log group
and Cognito invoke permission. Existing exact absence checks cover its function,
role and logs; missing function also establishes its resource policy is gone,
missing role establishes attached inline policies are gone, and missing owned pool
covers all three groups, prepared/self-registered users and synthetic inbox data.
Retain zero-resource state/history after separately approved destruction. Never
reuse Phase 6 IDs, credentials in logs, old plan approval or old resource counts.

## Historical Phase 7C live write-proxy correction review

Stage B applied the reviewed 81-creation plan and verified all five deployed code
hashes plus real health/browse/weather, five Hosted UI fixture sign-ins and protected
GET denial checks. Organiser draft POST returned API Gateway 500 before a Catalogue
POST completion log. The deployed method snapshot is complete. Five invocation
grants were prepared to match the actual greedy service resources, rather than
Fastify subroutes; this diagnosis still needs an approved apply and live retest.

The proposed grants retain exact account/API/pilot/method/service prefix and Lambda.
They do not add ANY methods, wildcard API/stage/method, application permissions or
identity bypasses. Distinct versioned statements are created before old statements
are removed. The plan guard permits only these five exact old-to-new transitions;
other resource replacements remain rejected. Exact plan hash/fingerprint and all
five unchanged artifacts must be reviewed again. The original apply approval does
not authorise the corrective plan. No correction or teardown has been applied.

Source-ARN matching is documented by [AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/services-apigateway.html),
and greedy resource templates by [API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-method-settings-method-request.html).
Do not claim the remaining combined acceptance cases passed while writes are blocked.

## Historical Phase 7C acceptance before teardown approval

The original 81-creation plan and separately approved five-permission correction were applied. Organiser POST and all combined checks then passed, including real attendee signup/email verification, a separate UNCONFIRMED/group-less denial account, unchanged prepared memberships, actual 10-to-13 More owned events, entry/replay/races/redelivery, weather and used-state reload. The five artifact hashes stayed unchanged. The correction review above is historical preparation, not current unapplied work.

A final authenticated plan reports all 81 resources no-op. The fresh destroy plan and sanitised inventory in Phase 7C evidence contain 81 deletions and require their own exact approval. Do not apply the ordinary plan or reuse either prior approval for teardown. Preserve state/history and read the exact destroy SHA/fingerprint, resource list and owned-pool/table data scope. Seven known synthetic accounts (including one intentionally unconfirmed account), all test bookings/tickets/entries and organiser records remain; they belong to the owned pool/tables. No LocalStack or operator identity is included.

## Phase 7C approved teardown result

The exact reviewed 81-deletion plan was separately approved and executed: 0 added, 0 changed, 81 destroyed. Existing exact owned-resource checks passed; the Cognito domain was independently checked by exact prefix and returned empty DomainDescription. Terraform state list and recursive show -json both show zero resources. State/backups/history remain, with unchanged lineage and advanced serial; no state file was deleted to obtain zero.

LocalStack, admin identity/access key, project-local operator inputs, source and existing evidence are preserved. Old deployment IDs and approvals remain historical and must not be reused for a future deployment. Future cloud work needs the then-current explicit authorisation and a fresh guarded plan. No future phase was started.
