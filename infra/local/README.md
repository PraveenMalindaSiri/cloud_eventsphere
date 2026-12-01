# Local Catalogue Terraform root

This isolated root owns 16 resources: the existing Catalogue Node 24/x86_64
Lambda, role/log policy, three-day log group and REST gateway integration/stage,
plus one on-demand event table/GSI and a separate read policy.
Only Catalogue is deployed. Existing stack/state were extended in place.

On 1 December 2026 the reviewed plan added table/read policy and updated Lambda
code/environment in place (2 add, 1 change, 0 destroy). Existing API/stage/role
identities were preserved. Empty deployed list before seeding, two seeds,
published list/detail/errors/pagination, direct Lambda, independent native reads
and Vite proxy passed. The final plan had 16 no-op actions. Stack/data/state remain.

## Repository-root workflow

Prerequisites: Node 26.13.1/npm 12.2.3, Terraform >=1.16.3 <2 and existing running
`localstack-aws`. Preserve all configuration, loopback gateway 4566, external
4510–4559, mounts and networks. Leave exited `localstack-manual` untouched.
Do not restart/recreate either container.

```powershell
npm ci
npm run check
npm run package:lambda
npm run check:localstack
npm run local:infra -- init
npm run local:infra -- fmt
npm run local:infra -- validate
npm run local:infra -- plan
# Review the saved plan's resource actions:
npm run local:infra -- apply
npm run local:infra -- seed
npm run local:infra -- seed
npm run local:infra -- smoke
npm run local:infra -- smoke:events
npm run local:infra -- dev:web
# In another terminal while Vite is running:
npm run local:infra -- smoke:proxy
# After Ctrl+C stops Vite:
npm run local:infra -- plan
```

Rebuild/package after Catalogue source changes. The deterministic deployment ZIP
contains only handler.cjs; handler.handler is configured. Seed/server executables
and metadata are not deployed. The wrapper discovers changing REST IDs via
validated `gateway_base_url`, `health_url`, `table_name` and `index_name` outputs.
Use `npm run local:infra -- output` to inspect them. For independent native reads,
`npm run local:infra -- dev:catalogue` starts the built listener on port 3001.

## Ownership, credentials and storage

Always use the wrapper: it fixes this root/default workspace/local backend,
clears inherited AWS credentials/endpoints and Terraform argument/config overrides,
uses dummy test/test/us-east-1, disables metadata discovery and redirects config
files to controlled `.local/terraform/` paths. Provider STS/IAM/Logs/Lambda/REST/
DynamoDB endpoints are explicitly http://127.0.0.1:4566. No real AWS mode.

Preflight verifies selected container/socket/bindings and gateway. Allowed resource
addresses, distinct inline-policy names, owned names, configuration/provider-lock/
artifact fingerprint and saved-plan hash are checked. Regular plans reject
replacement/deletion. A table-name ownership conflict is checked even when prior
state already contains the older stack; investigate instead of importing/deleting.
No target flags, arbitrary AWS/table targets or provisioner shells.

The table `eventsphere-local-catalogue-events` has UUID eventId primary key;
GSI `published-by-start` has publicationStatus HASH/listingKey RANGE, projection
ALL, canonical `startsAt#eventId`. Lambda gets GetItem on table and Query on
that index only. Logging remains separate; no Scan/write/admin grant. Policy
declaration is not evidence of IAM-denial enforcement by the emulator.

Native/seed SDK uses explicit loopback 4566. Terraform supplies Lambda
`DYNAMODB_ENDPOINT=http://localhost.localstack.cloud:4566` and the exact
`CATALOGUE_TABLE_NAME`. Actual executor reads and redacted location/host/port logs
verified this DNS endpoint; no container IP/network changes. The client has
explicit dummy credentials/region, no discovery, at most two attempts and a
3-second total read deadline. Health does not call DynamoDB.

Seed validates all eight fixtures, conditionally inserts absent IDs, leaves exact
matches, reports conflicts/partial failures and bounds GSI propagation polling.
It never resets data. Query listing is eventually consistent; a status partition
is a small-pilot trade-off with unproven production scaling.

State is `infra/local/terraform.tfstate`; retain it while resources exist.
Scratch plans/config are under `.local/terraform/`. Keep provider lock
`.terraform.lock.hcl` (AWS 6.74.0) in source; state/backups/cache/plans/private
tfvars/environment/build ZIPs stay ignored. Future AWS needs another root/state.

## Deliberate removal only

Do not run removal as an ordinary check or to add storage. If explicitly intended
later, removal deletes the event table and its data:

```powershell
npm run local:infra -- destroy-plan
# Review exactly this stack's removals:
npm run local:infra -- destroy
```

The wrapper checks absence of API, Lambda, role, both inline policies, managed
log group and table. DynamoDB absence requires structured ResourceNotFoundException
(HTTP 400 or 404), never an arbitrary 400. Offline guards test this expanded
path. The earlier 14-resource stack completed actual destroy/absence/recreation;
the expanded 16-resource stack has deliberately not been destroyed.

`smoke` waits at most 120 seconds for Lambda and checks direct/gateway health,
headers and safe application 404. `smoke:events` checks published pagination/detail/
errors and a direct Lambda data read. `smoke:proxy` repeats public checks through
Vite. HTTP probes refuse redirects and use bounded responses/deadlines.

Persistence remains disabled. An emulator restart/recovery or backup restore has
not been tested. After any future external restart, preserve state, inspect a
fresh refresh/plan and reconcile only owned resources. Do not remove state or
unrelated resources to force a pass.
