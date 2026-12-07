# Account registration

## Current Stage D implementation

Create account opens the themed `/register` page. Choose Attendee (default, own
bookings/tickets) or Organiser (own events/capacity), enter a synthetic username,
controlled email and a password with at least 14 characters, upper/lower case,
number and symbol. The regional Cognito public SignUp operation writes exactly
`email` and `custom:account_type`. This is an intentional university pilot policy;
organiser signup is not organisation verification. Production onboarding may need
vetting. Venue staff and privileged/multi-group accounts remain operator-managed.

The optional String schema `account_type` is immutable, not required, bounded
1–16 characters and not client-readable. The public client explicitly writes only
email and this attribute. Fresh deployment will create it with the pool; no live
pool migration/replacement is authorised. Custom schema changes need a fresh plan
and can be irreversible after creation. Verified Cognito groups, never the form's
role selection, remain the authorisation source.

The existing historic `attendee-registration` workspace/function/address is kept.
Its post-confirmation handler grants exactly the persisted literal `attendee` or
`organiser`. Missing intent falls back to attendee for legacy hosted signup;
present invalid/blank/mixed-case/staff/admin/array values fail before any SDK call.
ClientMetadata and arbitrary profile fields never choose membership. Password
reset remains a membership no-op; duplicate adds preserve existing memberships.
Trusted invocation checks, verified email, unchanged event return, 2.5-second
deadline, exact-pool AdminAddUserToGroup IAM and fixed account-access errors remain.
There is no new IAM grant, application endpoint, service, table or role upgrade API.

Confirm email takes username and code; after a refresh select **Confirm existing
signup** and re-enter them. Resend is an explicit action with a 60-second UI
cooldown; Cognito remains authoritative on delivery/limits. SDK operations make
one attempt, with a ten-second browser deadline; no automatic signup/resend loop.
Weak password, duplicate username, invalid/expired code, throttle, network and
confirmed-but-access-not-ready states have fixed safe messages. An uncertain
confirmation must be resolved by Sign in/operator review before another signup.

Password/code/contact values stay in component memory, never URLs, application
APIs, browser storage, logs or QR. Password clears after each attempt or mode
change; code clears on confirmation/mode change; unmount cancels and ignores late
results. A successful signup also clears email. Busy controls prevent duplicate
submissions. Cancel/Back/Forward leave the page normally. Existing unsaved event
guards still protect navigation into registration. Pending booking/entry records
are not removed. Only the three public Cognito commands ship in the browser; no
IAM credentials, identity pool, Admin command or Node credential provider is used.

Sign in, logout, OAuth callback/state/nonce and PKCE still use oidc-client-ts and
the same public client. After confirmation the Sign in action defaults to
`/my-bookings` or `/organiser`, preserving a supported private destination from
the current in-app registration journey. The callback's existing three-path
allowlist is unchanged; refresh loses transient intent safely. Offline preview
offers no account actions. A group-less signed-in account still
requires operator repair and a fresh token, never a frontend role fallback.

Any later authorised recovery must privately read the exact owned pool/user,
verify confirmed/verified email and immutable intent, and add only the matching
literal group (missing means attendee). Preserve other memberships. Do not
auto-confirm, change verified email or reset/recreate an account to fake evidence.
Use private project inputs rather than contact/password/code process arguments.

Current topology is five Lambda artifacts/five tables/91 AWS addresses. Project emulator support is retired. Static GET/HEAD `/register` rewrites to the shell,
without slash variants. Publication now binds six invalidation paths. Registration
source/schema and all browser files enter the existing approval fingerprints;
Stage D email/role/physical-scanner acceptance and separately approved removal are historical. Changed bundles require a fresh reviewed artifact/plan set and authorised bounded acceptance, including email, immutable-update denial and both role journeys.

Primary references: [Cognito attributes and permissions](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html),
[public SignUp](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_SignUp.html),
[post-confirmation](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-post-confirmation.html).

## Historical Phase 7B preparation and Phase 7C acceptance

The following records the earlier attendee-only design and checks. Its UI,
attribute permissions, resource count and recovery instructions describe that
historical checkpoint; the current implementation above supersedes them.

This Phase 7B follow-up prepares attendee-only self-registration. It is a chosen
user-facing improvement, not a new assignment requirement or live AWS evidence.
No registration deployment, email sending or account creation ran in this part.

## User flow and identity boundary

In AWS mode a signed-out user can select **Create account**. The explanation says
to choose **Sign up** on the existing Cognito classic hosted page, confirm the
email there, and sign in. Both app actions use the same library-managed redirect;
state, nonce, PKCE verifier/challenge and callback checks remain in `oidc-client-ts`.
There is no hand-built signup URL or managed-login-only `screen_hint` assumption.
Local mode offers no registration action. The app never collects registration
passwords or email confirmation codes, and pending booking/staff-operation session
records survive redirects. The OAuth authorization code remains library-managed.
See [Cognito login endpoints](https://docs.aws.amazon.com/cognito/latest/developerguide/managed-login-endpoints.html).

Usernames remain the sign-in identifier. The prepared pool requires a contact email
at self-sign-up and automatically verifies it with a confirmation code. No username
or alias settings, password policy, public client secret setting, code grant,
localhost callback, LITE tier or classic UI version were changed. Client attribute
permissions are explicit: read `sub`, `email`, `email_verified`; write only `email`.
There is no writable role attribute, role selector or browser-supplied privilege.
OIDC profiles can contain the ordinary email attribute; client logging stays off
and account controls do not display it. Mailboxes must stay out of exported evidence.

The existing five administrator-created synthetic users retain their private
username/password input format. AWS documents an [AdminCreateUser exception to
required attributes](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html):
an administrator can create users without providing required attributes. The
existing helper suppresses invitations and uses [AdminSetUserPassword with a
permanent password](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminSetUserPassword.html).
It does not invoke self-sign-up/confirmation. No email input or fake verified address
is added for those fixtures, and their group setup remains explicit. The final live
session must check that prepared users still sign in without an attribute challenge.
Required schema settings apply to a fresh future pool; this follow-up does not
migrate an existing pool or bypass replacement-plan guards.

## Fixed attendee provisioning

The dedicated private workspace `support/attendee-registration` packages one
Cognito post-confirmation Lambda. It is authentication support, not a fourth core
business API, and imports no service internals or application tables.

`PostConfirmation_ConfirmSignUp` requires a valid region/pool/username/caller
context, verified email (`true` or `"true"`), bounded email and subject fields, and
the normal provider response object. It accepts additional provider-added fields
and returns the same event unchanged. Cognito subject strings are not constrained
to an RFC UUID. The SDK command uses the trusted event's pool and Cognito username
and **only** `GroupName: attendee`. Client metadata and user role attributes are
ignored. Duplicate delivery repeats the idempotent group add and never removes
other memberships. `PostConfirmation_ConfirmForgotPassword` returns the event
unchanged without requiring email attributes or making any membership call.
See [post-confirmation behavior](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-post-confirmation.html).

The runtime uses standard Lambda environment credentials and the normal regional
Cognito HTTPS endpoint. It rejects emulator/endpoint overrides and non-Lambda
fallback, has one SDK attempt, 500 ms connection/2 s request limits and an overall
2.5 s application deadline (no retry sleep loop). The function is Node 24/x86_64,
128 MiB, timeout 4 s, unreserved concurrency -1, with three-day logs. The deadline
is below Cognito's [synchronous five-second limit](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-working-with-lambda-triggers.html).
Failures expose only a fixed setup message; no event, mailbox, username, subject,
password, code, JWT or raw SDK error is logged.

Confirmation can commit before provisioning fails, or a group add can commit
before its response is lost. A user may therefore be confirmed but lack fresh
attendee access. No group is manufactured in React and no backend group/owner
checks were relaxed. A session without a recognised group says **Access is not
ready**, directs the user to the operator, and requires fresh sign-in after repair.

## Email delivery and operator inputs

This pilot uses `COGNITO_DEFAULT`, confirmation codes and no SMS/custom sender/SES
identity or tier upgrade. Current official [quotas](https://docs.aws.amazon.com/cognito/latest/developerguide/quotas.html)
list 50 default-feature emails daily per AWS account (reset 09:00 UTC), five resend
requests per user/hour and 24-hour signup code validity. Recheck limits during
live acceptance; they are not unlimited delivery or a zero-cost guarantee.
[Default delivery](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-email.html)
can also throttle one destination or suppress bounced mail. Use one inbox the
operator controls, check spelling/spam, and use Cognito's resend action when
appropriate rather than repeated account creation. Do not send third-party/bulk
test messages or add a real contact address to source, screenshots or shared logs.

After a fresh reviewed Phase 7C deployment, ensure all resources, attendee group,
invoke permission and provisioning IAM are ready before registering. Keep the
five prepared users, then use one additional synthetic username and the operator's
private inbox. Enter the password and email confirmation code only on Cognito.
Test unconfirmed denial, verified attendee-only group, booking/tickets, another
attendee's ownership denial, organiser/staff denial and unchanged prepared groups.
Record real Hosted UI/email/trigger/IAM results separately from offline fixtures.

## Exact recovery, later and only when authorised

For a confirmed-but-unprovisioned account, use a scoped administrative action
outside public request paths:

1. Use the project's explicit private target/profile and normal STS target check
   under the then-authorised AWS session. Select the exact freshly deployed owned
   pool ID and exact operator-provided username; do not search/list all users.
2. Use `AdminGetUser` on that exact pool/user. Keep its response private because it
   includes contact attributes. Prove the returned username/subject and CONFIRMED
   status correspond to the intended account, and email is present and verified.
   Do not auto-confirm or mark email verified to skip the user's proof.
3. Perform `AdminAddUserToGroup` for the same exact pool/username with the literal
   group `attendee`. Scope the operator action to this target; preserve all other
   group memberships. Private JSON input files under `.local/aws/` avoid putting
   addresses/passwords/codes in command arguments, history or exported logs.
4. Verify that exact user's groups through a scoped read, record only a sanitised
   outcome, and sign out/sign in for new access tokens. Do not delete/recreate the
   user, retry public signup blindly or treat group-less users as attendees.

This procedure is documented only; no recovery call or user lookup ran here.

## Terraform graph, guards and artifacts

AWS preparation now has **81 resources** (75 before registration). Six additions
are the support function, log group, role, two inline policies and invoke permission;
the existing pool has the trigger attachment. Local configuration remains 53
resources and is unchanged; there is no local Cognito/trigger or deployment.

```mermaid
flowchart LR
  Pool[Cognito pool] --> Function[Post-confirmation function]
  Function --> LogsPolicy[Own log policy]
  Function --> Role[Lambda role]
  LogsPolicy --> LogGroup[Own log group]
  GroupPolicy[Exact-pool group-add policy] --> Pool
  GroupPolicy --> Role
  Invoke[Exact-pool/account invoke permission] --> Pool
  Invoke --> Function
```

The function has no pool/client ID environment reference or dependency on the
pool-scoped policy/group/invoke permission. This avoids pool → function → pool.
The invocation service principal/exact pool ARN/source account and SDK IAM grant
to that same exact pool establish the target boundary; runtime validates the
event's configured region and pool-ID shape, not a second pool-ID environment value.
The role grants only `AdminAddUserToGroup` on the owned pool and writes to its own
log group; the handler supplies the fixed group. There is no wildcard-pool,
group-management, list-all-users or application-table grant.

All five independently bundled artifacts are built, packaged and isolated-verified.
The fifth ZIP is included in AWS saved-plan fingerprints, review manifests and
exact name/output/teardown guards. Old four-artifact plans/fingerprints are stale.
`aws:infra -- graph` is a new offline graph-only branch before target authentication;
it does not call plan or AWS. No plan, apply approval or deployment was created in
this follow-up. Full AWS trigger/email/browser acceptance remains deferred.

## Pagination correction

The UI now shares `ownedListSuffix` with the client and uses `?cursor=...` directly
after the canonical base route. The client allowlist and list-response branch
match that form and reject `/?cursor=...`; no global server trailing-slash behavior
was enabled. The offline regression drives the frontend request builder through
the actual AWS-mode Catalogue app with injected verification/storage: first page,
next page, exact URL, cross-owner cursor denial before storage, and the reviewer's
400 response for the old trailing-slash request. Owner/index scoping, bounds and
strict DTO parsing remain intact.

## Phase 7C live result

Real Hosted UI signup and private email-code confirmation passed in the approved AWS pilot. Exact administrative reads verified CONFIRMED, email_verified and attendee-only membership; the new attendee booked/received an automatic ticket and was denied organiser/staff/cross-attendee access. Its booking subject matches the confirmed Cognito subject. All five prepared memberships stayed unchanged. Because the first account was already confirmed before the negative check, a second synthetic signup was preserved as UNCONFIRMED with no groups; the operator observed User is not confirmed at actual sign-in. No account was reset or auto-confirmed to construct evidence. Both accounts are in the owned-pool teardown scope. No contact/password/code/token is in exported evidence. The operator also exercised the actual More owned events control from ten to thirteen rows.
