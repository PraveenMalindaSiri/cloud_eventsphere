# GitHub Actions CI and proposed AWS delivery

GitHub CI is **accepted from the user's supplied green run and package summary**:
main push `3fe5b7c0d26dda3c150762e9e78d64fdd3316071`, run `48963922932`, attempt 1.
This preparation did not independently visit GitHub. Local validation is separate.
[ci.yml](../.github/workflows/ci.yml) remains credential-free and unchanged.
[aws-session.yml](../.github/workflows/aws-session.yml) and the separate bootstrap
are implemented for source review, with **live delivery and cleanup unverified**.
Follow the numbered [manual session runbook](aws-session.md) only after a new
bounded setup/cloud authorisation. GitHub Actions runs CI; AWS hosts the application only during
separately authorised cloud sessions. CI continues with no EventSphere AWS
application or support resources retained.

Local Git metadata identifies `PraveenMalindaSiri/cloud_eventsphere`, branch
`main`, tracking `origin/main`, with `origin/HEAD` pointing to `origin/main`.
This identifies the local configuration, not live GitHub settings or protection.

## Automatic checks and packages

Pushes to `main` and pull requests targeting `main` run one Ubuntu 24.04 x86_64
job. Optional `workflow_dispatch` reruns CI only. The job has a 20-minute timeout,
cancels superseded runs for the same PR/ref, grants only `contents: read` and
disables persisted checkout credentials. There is no PR-target execution, AWS
authentication, OIDC permission, AWS secret or deployment step. Repository Actions
policy, fork approvals and runner/download availability can affect execution;
no settings were inspected or changed during preparation.

Node 26.13.1 and npm 12.2.3 run, in order:

```sh
npm ci
npm run check
npm run package:lambda
npm run verify:lambda
```

The root lockfile, workspace engines, `.npmrc` strict lifecycle policy and
`esbuild@0.28.2` approval remain unchanged. The runner selects npm explicitly;
it does not upgrade project dependencies. There is no matrix or cache setup.
`check` includes lint/format, types, OpenAPI, offline regression suites, builds,
isolated bundles and synthetic frontend configuration checks. Backend build/types
remain Node 24; tooling/frontend use Node 26. Tests inject clients/stores and do
not establish live persistence, Cognito, IAM, email, weather or browser acceptance.
The synthetic frontend build is never uploaded or published.

Only after every preceding step succeeds, one seven-day artifact contains these
five files and `ci-lambda-summary.json`, with service-relative paths intact:

```text
services/catalogue/dist/lambda/function.zip
services/reservation/dist/lambda/function.zip
services/reservation/dist/publisher/function.zip
services/ticketing/dist/lambda/function.zip
support/attendee-registration/dist/lambda/function.zip
```

The summary records checked-out Git revision, event/run/attempt, tool versions,
successful commands, target and each ZIP's size/SHA256. A missing ZIP fails before
upload. On PRs the checked-out revision is normally GitHub's test merge commit;
it must not be mistaken for an accepted `main` release. Artifact names bind SHA,
run and attempt; download before expiry. These are reviewable build outputs, not
deployment approval. Each ZIP contains its service's bundled `handler.cjs` only.

Official action release tags were resolved to full commit pins during preparation:

| Action                                                                            | Version | Commit                                     |
| --------------------------------------------------------------------------------- | ------- | ------------------------------------------ |
| [checkout](https://github.com/actions/checkout/releases/tag/v7.0.1)               | v7.0.1  | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| [setup-node](https://github.com/actions/setup-node/releases/tag/v7.2.0)           | v7.2.0  | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| [upload-artifact](https://github.com/actions/upload-artifact/releases/tag/v7.0.2) | v7.0.2  | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |

Review future pin updates against official release/commit pages; retain full SHAs.
See [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)
and [artifact path preservation](https://github.com/actions/upload-artifact#upload-using-multiple-paths-and-exclusions).

## Manual delivery and removal implementation

Phase 8D implements the design below through one manual-only workflow, existing
`aws:infra` guards, an `aws:session` entrypoint and two focused safety/storage
helpers. Bootstrap is laptop-owned and separate. The partial S3 configuration is
source only: original local state remains untouched and no backend was connected.
The runbook is authoritative for concrete commands, setup, private plan inspection,
backup verification, partial failures and full support cleanup. A new successful
CI revision containing Phase 8D is required before any delivery plan.

A separately requested `workflow_dispatch` selects an accepted
revision and verified backend artifact checksums, prepare a saved Terraform plan,
then stop for exact target/plan/artifact/hosting review. Dispatch itself cannot
approve an unseen plan. Apply must use the same reviewed backend bytes and
saved-plan path, binding revision, account/region/prefix, plan SHA256, source and
artifact fingerprint and state lineage/serial. Recheck them after approval,
reject stale inputs and serialise cloud operations without cancelling an active
apply/destroy. Build/publish web only from fresh validated owned outputs, retaining
the exact asset manifest and resumable publication journal. Bounded acceptance and
separate exact destroy/object-inventory approval follow. Ordinary push/PR never
deploys. Existing [AWS guards](aws-pilot.md) and
[publication recovery](frontend-hosting.md) remain the baseline.

Future access should use short-lived GitHub OIDC credentials and scoped roles,
never human access keys in GitHub secrets or AdministratorAccess. Verify the
actual repository's subject format (including immutable owner/repository IDs
where applicable), audience `sts.amazonaws.com`, and exact repository/branch or
protected environment restrictions before writing trust. Local Git cannot prove
OIDC subjects, repository IDs, environment controls or available approvers. The
current project-profile wrapper and provider intentionally reject credential
fallback; the implemented explicit runner-auth mode and tests retain those guards.
See [GitHub's AWS OIDC guidance](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws).

The retained application state is currently local. Before runners control it,
explicitly migrate/reconnect that preserved state for both laptop and runner.
Prepared temporary session support is a private, encrypted, versioned S3 backend with
native `use_lockfile = true`, separate bootstrap ownership and no additional
DynamoDB lock table. Preserve lineage, backups and a tested migration/recovery
path; never create a second state managing the same prefix. Backend/provider and
state changes require their own review. Local deployment remains the fallback.
See [HashiCorp's S3 backend documentation](https://developer.hashicorp.com/terraform/language/backend/s3).

Default after acceptance is complete removal: all 91 application resources,
exact owned frontend objects, and project-owned temporary state storage and
dedicated deployment trust/roles where applicable. Before removing the backend,
privately preserve and verify the latest empty application state, lineage,
backups, recovery records and publication evidence. Inventory and review exact
versioned objects/delete markers; do not use blanket force-destroy or recursive
cleanup, or delete shared/unrelated resources. A local operator removes final
bootstrap resources after the runner has finished and retained its evidence.
Shared OIDC providers must remain if other projects depend on them.

Next session needs an explicit laptop/operator bootstrap to recreate removed
trust/backend and reconnect the preserved state before manual delivery. A runner
without AWS access cannot recreate its own trust. Credential-free CI continues
throughout. Temporary support is separate from the 91 application addresses: no
AWS CI services, extra application Lambda, VPC/NAT or notification infrastructure
are proposed. No guaranteed bill or free-tier maximum is promised.
