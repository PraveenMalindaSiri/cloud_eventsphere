# Frontend hosting design

Use [the authoritative CI/CD operating guide](aws-session.md) for current
commands, confirmation and full removal.

Historical acceptance and removal receipts remain under ignored phase evidence. Current delivery is scripted manual PowerShell operation with automated CI; see [the operator guide](aws-session.md). New live deployment/recreation/teardown acceptance remains pending.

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

## Publication and teardown

Deploy.ps1 applies the reviewed native Terraform plan, obtains current outputs,
checks the actual distribution, bucket protections and Cognito callbacks, then
builds and publishes only validated frontend assets. Hashed assets precede the
shell; each object is verified by SHA256, length and cache/content metadata.
CloudFront invalidates the six application routes after publication. Hosted
builds discard ambient private environment settings and disable Vite .env loading.

Destroy.ps1 inventories exact state-owned runtime objects before confirmation.
It rejects foreign schedules, unrecognized object keys and versioned buckets.
After confirmation it rechecks the inventory, removes only reviewed objects and
applies the saved Terraform destroy plan. Full data-loss and failure instructions
are in the operator guide. Historical approvals remain phase evidence only.

The optional `npm run aws:infra -- web` retains the localhost:5173 proxy against
validated current AWS outputs. It is separate from the frontend-only root preview.
Neither path changes group/owner authorization or transfers hosted login state.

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
