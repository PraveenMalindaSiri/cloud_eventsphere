# Local Catalogue and Reservation Terraform root

This isolated local root defines 28 resources: the original Catalogue REST/Lambda/
table/index and 12 Reservation additions (two tables, Lambda/role/two policies/log
group/invoke permission and GET-only gateway resources/method/integration).
Both use nodejs24.x/x86_64; Ticketing is not deployed. State remains
infra/local/terraform.tfstate. Actual deployment findings are in project status.
Lambda configuration explicitly selects `DEPLOYMENT_ENV=local`; AWS preparation
uses separate `infra/aws` state/commands and never reuses these local resources.

## Repository-root workflow

Use Node 26.13.1/npm 12.2.3, Terraform>=1.16.3<2 and existing localstack-aws.
Preserve configuration, gateway loopback 4566/external 4510–4559, all additional
bindings, mounts and networks. Leave localstack-manual untouched. No container
restart/recreation or persistence changes.

```powershell
npm ci
npm run check
npm run package:lambda
npm run check:localstack
npm run local:infra -- init
npm run local:infra -- fmt
npm run local:infra -- validate
npm run local:infra -- plan
# Review exact owned actions before applying:
npm run local:infra -- apply
npm run local:infra -- seed
npm run local:infra -- seed:reservation
npm run local:infra -- seed:reservation
npm run local:infra -- smoke
npm run local:infra -- smoke:events
npm run local:infra -- smoke:reservation
npm run local:infra -- test:reservation
npm run local:infra -- dev:web
# Another terminal while Vite runs:
npm run local:infra -- smoke:proxy
# Stop Vite with Ctrl+C, then:
npm run local:infra -- plan
```

Do not apply unexpectedly missing baseline resources without reviewing the actual
recovery scope. Persistence is disabled; preserved state is not evidence that a
replacement emulator retained resources/data. Never delete state to force a pass.
The final unchanged plan should have28 no-op actions when deployment is verified.

package:lambda builds and packages both services independently; each ZIP contains
only its own handler.cjs. Seeds/server/metadata stay out. Fingerprinting covers
both ZIPs, Terraform configuration and pinned provider lock (AWS 6.74.0).
The wrapper fixes root/default workspace/local backend and strips inherited AWS/TF
credentials/endpoints/arguments/proxies. All six provider endpoints explicitly use
127.0.0.1:4566, dummy test/test and us-east-1; no real AWS mode/profile discovery.

## Ownership and safe changes

Allowlisted 28 addresses/names include each policy's distinct name, all three owned
tables and both services. Unowned table/Lambda/role/log names are checked even with
nonempty Catalogue state. Output validation covers both services, table names and
the exact gateway/stage URL. No imports, arbitrary targets or provisioning shells.

Regular plans reject deletions/replacements except exactly the existing REST
deployment snapshot's create-before-destroy replacement on the same API. The
deterministic trigger includes both services' paths/methods/integrations; stage
updates in place. Other API/Lambda/roles/tables cannot be replaced by that exception.
No full teardown/recreation is required for adding Reservation.

Catalogue keeps its public event reads, Query index and own read/log policies.
Reservation has GetItem on its capacity table and separate scoped logs only.
Its public GET-only /api/v1/reservation/{proxy+} integration exposes liveness and
advisory availability. Invoke permission is GET/stage/path-scoped. No booking POST,
Catalogue-table permissions, queues, extra service or fake auth.

Native/seed/local domain tests use explicit loopback SDK settings; Lambda uses
verified localhost.localstack.cloud endpoints. Catalogue gateway base is derived
from the current REST ID. `local:infra -- output` shows validated outputs.
`dev:catalogue` and `dev:reservation` start separate built native readers using those
outputs. `dev:web` sets both private proxy targets and scoped diagnostics for
Catalogue+Reservation; Ticketing stays Not enabled. Normal npm run dev checks all three.

Reservation seed preserves consumed counters; integration tests use random
isolated IDs and clean only exact owned test rows. Catalogue's six published/two
draft fixtures stay separate. A test-double Catalogue dependency in the database
race test is not real service-to-service evidence; smoke:reservation exercises
that HTTP boundary through the deployed service.

## State and deliberate removal

Keep state/backup/backend metadata, both deterministic deployment artifacts,
controlled .local/terraform config files and provider cache while resources exist.
Plans are disposable; regenerate/review before apply or removal. Keep provider/
dependency locks in source; state/plans/cache/private env/tfvars/ZIPs stay ignored.
Future AWS needs separate root/state.

Only for explicitly intended later removal (deletes owned data):

```powershell
npm run local:infra -- destroy-plan
# Review the owned removals:
npm run local:infra -- destroy
```

Absence checks cover both Lambdas/roles, all four inline policies, both managed
log groups, REST API and three tables. Table absence requires exact structured
ResourceNotFoundException, including HTTP 400, not any 400. Expanded teardown is
not part of normal verification. No backup restore or emulator restart/persistence
recovery claim is made. Real AWS/IAM/Cognito enforcement remain unverified.
