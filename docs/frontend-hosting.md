# Frontend hosting design

Use [the authoritative CI/CD operating guide](aws-session.md) for current
commands, approvals and full removal. The stage command examples below describe
the historical Phase 8A interface; new sessions use the Phase 8E lifecycle.

Phase 8A Stage D completed the approved hosted/auth/email/browser/physical-scanner acceptance scope, then its separately approved teardown removed six exact frontend objects and all 91 owned resources. The retained AWS state owns zero resources/outputs, keeps its original lineage and advanced from serial 827 to 919. These are historical receipts, not a new live absence check. Phase 8B Stage A retires project LocalStack source support; AWS state/history, private operator inputs and earlier evidence are preserved. No application is currently retained live. New bundles require a fresh reviewed plan/artifact set and bounded AWS acceptance before deployment can be treated as verified. GitHub CI is accepted from the supplied Phase 8C run; manual AWS delivery is source-prepared with live acceptance pending.

The AWS root prepares the existing React application for private S3 REST hosting
through an ordinary CloudFront distribution. Development tooling/frontend remain
Node 26; the five backend artifacts remain Node 24/x86_64. Hosting does not alter
service ownership, UI/theme, business operations or backend-to-backend URLs.

## Infrastructure and routing

The root declares 91 resources: the accepted 81 backend/identity resources plus
ten hosting resources. These are one bucket, public-access block, ownership
controls, AES256 encryption configuration, bucket policy, OAC, static cache policy,
response-headers policy, callback function and distribution. The bucket name is
`<prefix>-<accountId>-<region>-web`; conflicts must stop the operation for review.
There is no bucket adoption or alternate-name fallback. `force_destroy=false`
requires separate exact object cleanup. No paid CloudFront plan/subscription,
custom domain/certificate, WAF, extra server, runtime role or pipeline is created.

The default behaviour serves the S3 regional REST endpoint using SigV4 OAC with
`always` signing. All public access is blocked, ownership is BucketOwnerEnforced,
and the sole Allow is GetObject for the CloudFront service with the exact
distribution ARN. A separate Deny rejects insecure transport. The default
certificate and `cloudfront.net` hostname provide HTTPS; static HTTP redirects.
The default CloudFront certificate controls its supported viewer TLS settings;
the API origin explicitly requires TLS 1.2. No custom ACM certificate is needed.

`/api/*` uses the REST API ID/region hostname with origin path `/pilot`. There is
one such behaviour, with HTTPS-only viewer and origin connections. AWS-managed
CachingDisabled (`4135ea2d-6df8-44a3-9df3-4b5a84be39ad`) has all TTLs zero.
AllViewerExceptHostHeader (`b689b0a8-53d0-40ab-baf2-68738e2966ac`) forwards query
strings/cookies and headers including Authorization, Content-Type and
Idempotency-Key while replacing viewer Host with origin Host. Its seven-method
forwarding group adds no API Gateway operation or invocation grant. API JSON/error
statuses are preserved; no distribution-wide error-to-shell mapping exists.
The regional API remains directly reachable with existing JWT/group/owner checks.
OAC protects S3 and does not authenticate API requests.

AWS documents that the managed CachingDisabled policy also prevents caching of
origin error responses. Static missing-object errors are not rewritten to a shell.

The callback function is associated only with the static default behaviour.
Exact GET/HEAD `/auth/callback`, `/organiser`, `/my-bookings` and `/register` rewrite internally to `/index.html`; canonical routes have no trailing slash. The browser retains
its query/state. Other paths/methods stay unchanged. Static cache policy minimum
and default TTLs are zero, maximum one year, with no cookies/viewer headers/query
strings forwarded to S3. The shell is uploaded with no-store/no-cache; hashed
assets use immutable caching. Responses set nosniff and no-referrer. Access logging
is not enabled, avoiding callback query collection in CDN logs.

The distribution depends on the independent REST API resource, bucket, OAC,
policies and callback source. It never depends on API deployment/stage, Cognito
client, application Lambdas or uploads. The client depends on the distribution's
hostname. Bucket policy depends on the distribution separately. This keeps the
graph acyclic and preserves the registration trigger's pool-independent boundary.

## Stage A: preparation and read-only review

Run from the project root with the established project-local profile/target:

```powershell
npm ci
npm run check
npm run package:lambda
npm run aws:infra -- fmt
npm run aws:infra -- validate
npm run aws:infra -- graph
npm run aws:infra -- plan --output-dir docs/phases/phase-08/A/stage-a
npm run package:source -- --output-dir docs/phases/phase-08/A/stage-a/exports
```

Use a new run subdirectory when a saved stage plan already exists. Phase paths
must be project-relative and contain no links, traversal or arbitrary roots.
Private saved plans/operational manifests and sanitised review deliverables stay
in the selected phase/stage; state/history and project credentials retain their
established locations. Source exports always exclude the entire phase tree.

Plan review binds target, every Terraform source/edge file/provider lock, all five
backend ZIPs, frontend source, root lockfile/build configuration and hosting tools.
It records hashes, inventory, drift, cost settings and computed-output references.
`npm run check:frontend` tests a production build using labelled synthetic values;
it does not produce the final deployed public configuration. Offline source retirement runs no apply, upload, invalidation, users or pipeline. Future plan/deployment work requires explicit authorisation.

## Stage B: only after exact infrastructure and hosting approval

The approval file extends the existing exact target/plan fields with the exact
`hostingScope` object from the reviewed operational manifest. Never reuse an older
approval. Apply selects the reviewed stage directory:

```powershell
npm run aws:infra -- apply --output-dir docs/phases/phase-08/A/stage-a
# Only after full readiness and the approved preparation/user steps:
npm run aws:infra -- frontend:publish --output-dir docs/phases/phase-08/A/stage-b
```

The wrapper revalidates STS, target, saved plan, complete fingerprint and owned
outputs. The deployment marker binds the reviewed hosting scope and source. The
publisher checks distribution deployment, origins, bucket ownership/access policy
and Cognito callbacks, then builds only web using newly validated owned outputs.
`VITE_APP_ORIGIN` is exactly that HTTPS CloudFront origin; API base stays relative.
The existing `aws:infra -- web` still uses localhost:5173 and its Vite proxy.
Hosted/local callbacks and logout pairs are both registered. Actual browser origin
must match configuration. PKCE/state/nonce/single redemption and tab-local pending
operations remain intact; no session transfer or query-selected return URL exists.

Hosted builds discard ambient VITE/AWS/Terraform values and disable Vite .env
loading. Only eight validated public settings enter the bundle: origin, relative
API base, deployment mode, region, pool/client IDs, Cognito domain, health services.
The manifest records these public inputs plus each relative key, size, SHA256,
content type and cache metadata. Limits are 200 files, 30 MiB total and 10 MiB/file;
only index.html and recognised flat assets are accepted, with links/traversal and
unexpected roots/types rejected. Source and backend ZIP hashes are rechecked.

Assets upload before index.html. PutObject requests explicit SHA256 and HeadObject
verifies checksum/size/content/cache metadata; ETags are not used as SHA256. Older
hashed assets remain. The private journal survives failures. One six-path
invalidation (`/`, `/index.html`, `/auth/callback`, `/organiser`, `/my-bookings`, `/register`) is recorded before submission;
retrying the exact build reuses the journal. An uncertain invalidation response
requires inspection, never a fresh invalidation loop. A pending invalidation is
reported incomplete and can be checked again with the same command/journal.

Hosted acceptance must still prove CDN/OAC, callback/auth, forwarding/headers,
two-user cache isolation, complete booking/issuance/entry, registration, pagination,
weather and actual mobile/desktop keyboard/200% zoom behaviour. Offline checks
cannot establish these results. [GitHub CI](ci-cd.md) is prepared in Phase 8C;
manual AWS delivery is source-prepared with live acceptance pending.

## Separate teardown approval

`destroy-plan --output-dir <teardown-folder>` reads the retained publication
history and bounded exact bucket inventory. Every actual object must match a
retained manifest's SHA256/size/content/cache metadata. Unknown/changed objects or
pagination beyond 1,000 objects stop review. The destroy manifest includes the
exact sorted object list and `frontendCleanupSha256`; the destroy approval must
include that digest as well as the exact target/plan fields. Infrastructure
approval never authorises object deletion.

`destroy --output-dir <reviewed-teardown-folder>` validates STS, target, source/
artifacts, plan, approval and unchanged owned outputs before any object deletion.
It validates the full live object list against the reviewed list, then deletes
only those exact keys with owner checks and a retained partial-results journal.
There is no recursive bucket clear or sync --delete. `force_destroy=false` rejects
unexpected objects. Terraform disables/deletes the exact CloudFront distribution
and waits, with retain-on-delete disabled. The wrapper verifies the distribution,
OAC, function, custom policies, bucket and backend resources absent. A bounded
failure preserves plan/state/journal for review; do not hide remaining resources
by deleting state. Preserve operator identity, private inputs, AWS/archived emulator history and unrelated
resources. Partial object cleanup needs a fresh exact review before further work.

## Cost and official references

PriceClass_100 uses the lower-cost subset of edge locations and may give Sri Lanka
higher latency than a wider price class. This is a usage-based pilot, without a
paid flat-rate plan or commitments. S3 storage/requests, CDN HTTPS requests/transfer,
edge invocations and invalidations can incur charges. Existing one-minute Scheduler,
Lambda/SQS polling, on-demand tables, Cognito email limits and three-day logs remain.
No zero bill or maximum spend is promised; review current account eligibility and
actual usage before deployment.

Verified against official documentation on 4 December 2026:

- [S3 OAC, signing and exact distribution policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)
- [AllViewerExceptHostHeader ID/settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html)
- [CachingDisabled ID and positive minimum-TTL caveat](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html)
- [CachingDisabled and origin-error caching](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HTTPStatusCodes.html)
- [Pinned AWS provider 6.74.0 distribution syntax](https://github.com/hashicorp/terraform-provider-aws/blob/v6.74.0/website/docs/r/cloudfront_distribution.html.markdown)
- [CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/)

No claim about runtime forwarding or costs follows solely from a saved plan.
