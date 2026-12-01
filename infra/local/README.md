# Local Catalogue Terraform root

This root owns only eventsphere-local-catalogue: Node 24/x86_64 Lambda, its
execution role/scoped inline log policy and three-day log group, plus a regional
API Gateway REST API, ANY /api/v1/catalogue/{proxy+}, proxy integration,
deployment, local stage and scoped invoke permission.

Verified on 1 December 2026: the real Catalogue bundle ran directly on Node 24
and through REST gateway health/404 routes. An unchanged plan had no changes;
all 14 resources were destroyed with separate API absence checks, recreated,
smoke-tested again, and a final no-change plan passed. The recreated stack and
state are retained for review.

## Repeatable workflow from the repository root

Prerequisites: Node 26.13.1/npm 12.2.3, Terraform >=1.16.3 <2 and the existing
running localstack-aws. Preserve its gateway 4566, external range 4510-4559,
other current bindings, volumes and networks. Leave exited localstack-manual
untouched. Do not restart/recreate either container.

```powershell
npm ci
npm run check
npm run package:lambda
npm run check:localstack
npm run local:infra -- init
npm run local:infra -- fmt
npm run local:infra -- validate
npm run local:infra -- plan
# Review the printed resource actions:
npm run local:infra -- apply
npm run local:infra -- smoke
npm run local:infra -- plan
```

The final plan should be no-change. Rebuild/package after source changes.
The deterministic ZIP contains only handler.cjs, with handler.handler configured;
metadata stays available for local bundle checks but is not deployed.

Always use the wrapper. It fixes this root/default workspace/local backend,
clears inherited AWS credentials/endpoints and Terraform argument/config overrides,
uses dummy test/test and us-east-1, disables metadata discovery and redirects
configuration files to controlled .local/terraform files. Provider REST/Lambda/
IAM/Logs/STS endpoints are explicitly http://127.0.0.1:4566. No real AWS mode.

Preflight checks the selected container/socket/bindings and gateway. Plan addresses,
resource names, configuration/provider-lock/artifact fingerprint and saved-plan
hash are checked before apply. Unowned name conflicts require investigation.
No imports, broad deletion, target flags or provisioning shell commands are used.

State is retained at infra/local/terraform.tfstate; plans/config scratch are under
.local/terraform. Never delete state while resources exist. Keep the generated
.terraform.lock.hcl as source (AWS 6.74.0); exclude state, .terraform/, plans,
private tfvars/environment files and generated ZIPs. Future AWS uses another root.

```powershell
npm run local:infra -- output
npm run local:infra -- destroy-plan
# Review only this root's resources before removal:
npm run local:infra -- destroy
# To recreate: plan, apply, smoke, plan
```

Destroy checks the exact API, Lambda, role, inline policy and managed log group
for absence. Smoke waits at most 120 seconds for Lambda, directly invokes the
real bundle and verifies gateway health/headers/application 404. HTTP requests
are bounded and refuse redirects. These checks passed before and after recreation.

Persistence is disabled. After an eventual emulator restart, retain state,
inspect a fresh local refresh/plan and reconcile only this root before reapplying.
Investigate name conflicts; do not delete state/unrelated resources to force a
pass. No restart/persistence or assignment backup/restore test was performed.
