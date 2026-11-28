# Project status

Updated **28 November 2026**. Scaffold version **0.1.0**. Compatibility work is
ready for review with the limitations below; acceptance remains with the user.

## Implemented

- React/TypeScript/Vite diagnostics and three independently bundled private npm
  service workspaces with Fastify/TypeScript, intended for public Git.
- Development Node 26.13.1/npm 12.2.3, Node 26 typings/build targets, one lockfile,
  pinned esbuild lifecycle approval and strict install-script policy.
- Independent service-version reporting, bounded/cancellable health requests,
  explicit response/network failure states, OpenAPI health contracts, safe logs
  and request UUIDs. No business workflow or independent release automation.
- Foundation/diagnostic/tooling regressions, isolated adapters, native HTTP smoke,
  guarded read-only LocalStack readiness, and verified clean source packaging.
- Lasting local/infra guides distinguish the development baseline from the
  recommended Node 24 deployment runtime and document a startup/persistence
  proposal. No Terraform definitions or application infrastructure yet.

## Current compatibility verification

The following were executed for this compatibility task, rather than copied
from the preceding reviewed baseline:

- `npm run check` passed: lint/format, four explicit type checks, three-path OpenAPI,
  3 foundation + 9 diagnostic + 8 tooling tests, four builds and 12 isolated
  adapter invocations. Two additional tests cover safe licence-failure diagnostics
  and keeping unknown response bodies hidden. All 20 tests passed.
- Read-only LocalStack health: 2026.11.1/pro, persistence disabled. STS identity,
  DynamoDB/SQS/Lambda lists pass. Both native and isolated standard AWS CLI calls
  fail for Cognito/API Gateway v2 with `InternalFailure`: the emulator explicitly
  reports those services are not included in the active licence. Readiness retains
  exit 1. No request defect or alternative architecture was introduced.
- AWS currently lists Node 26/24/22 managed runtimes. This emulator rejects
  `nodejs26.x` at CreateFunction as outside its supported runtime enum. One
  disposable `nodejs24.x` function executed successfully: expected fixed marker,
  actual Node **v24.22.3**, HTTP 200, no FunctionError. Function/log group removed
  and absence verified; no IAM role needed/created. A tiny probe does not establish
  compatibility of the real Fastify bundle or API/auth/data integrations.
- Existing container image digest and loopback bindings were inspected safely;
  ports 4566 and 5100-5149, socket/storage mounts and persistence remain unchanged.
  Startup/persistence proposal was not applied; no restart recovery was tested.

The prior review passed clean install/native dev HTTP/proxies; these were not
rerun in this compatibility task because no dependencies or app behaviour changed.
Browser layout/manual refresh remain unverified; see local/README.md checklist.

## Limitations and next actions

Recommend **nodejs24.x** for the first local Terraform service deployment;
keep installed development Node/npm unchanged. The next authorised task must
adjust backend esbuild targets and service-local Node API typings as described in
infra/README.md, then invoke the real artifacts. Cognito/API Gateway v2 provisioning
is blocked by the emulator's explicit licence exclusion; confirm required access
privately before depending on these services. Exact account plan/duration is not
established. No purchase, activation/config change or emulator replacement occurred.

Business/security/ownership/persistence/consistency/recovery/observability,
performance at three loads, diagrams and real AWS evidence remain pending.
CI/CD, exact public API/stack topology and queue ownership remain open. Source
brief absent; requirements use the supplied summary. Intended submission remains
**29 January 2027**, subject to the official schedule/timezone.

No real AWS was accessed, Terraform initialised/applied/destroyed, or unrelated
container modified. No index changes, commits or pushes. Current Git review found
no tracked phase/export files or old historical prompt/report paths; no new
untracking action is needed. All task evidence remains ignored under docs/phases/
and generated source ZIPs under .local/exports/.
