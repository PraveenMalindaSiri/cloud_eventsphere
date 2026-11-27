# Initialisation completion report

Completed locally on **27 November 2026**, scaffold **0.1.0**.

## Starting state and changes

The workspace contained only
`docs/EventSphere_VSCode_Codex_Project_Initialisation_Prompt.md`. No existing Git
repository, applicable AGENTS.md, assignment DOCX or discussion backup was found
inside the workspace. The original prompt was preserved. Git was initialised at
this root on `main`; no nested directory/repository, commit, remote or push was
created. Nothing is staged.

Created `apps/web`, `services/catalogue`, `services/reservation` and
`services/ticketing` as private 0.1.0 npm workspaces with one root lockfile. Each
service has its own app factory, local listener, Lambda adapter, package/build
configuration, environment template and README. The web page checks real health
routes through Vite, validates responses, times out after four seconds and permits
manual refresh without polling.

Added the health-only OpenAPI contract, useful smoke/validation scripts, three
foundation tests, native-local guidance, infrastructure design notes, synthetic
data conventions, future test scope and the requested project documents.
Root tooling includes concurrently, ESLint, Prettier, strict TypeScript settings,
Node declarations, EditorConfig, LF conventions and scoped ignore rules. No
business functionality, AWS SDK/cloud clients, IaC or deploy/destroy scripts were
introduced.

## Selected and verified tools

| Tool                                  | Resolved version          |
| ------------------------------------- | ------------------------- |
| Node / npm                            | 24.18.0 / 11.16.0         |
| React / React DOM                     | 19.3.1 / 19.3.1           |
| Vite / React plugin                   | 8.4.0 / 6.3.0             |
| Fastify / AWS Lambda adapter          | 5.12.8 / 6.4.2            |
| TypeScript / esbuild / tsx            | 5.9.3 / 0.28.2 / 4.23.15  |
| ESLint / typescript-eslint / Prettier | 10.15.0 / 8.74.0 / 3.10.1 |
| concurrently / Swagger Parser         | 9.2.5 / 12.1.0            |

Node 24 was already installed and is declared as the selected LTS line, matching
the future `nodejs24.x` target listed in the official
[Node release table](https://nodejs.org/en/about/previous-releases) and
[Lambda runtime table](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html).
Compatibility and APIs were checked against current npm metadata, the
[Vite guide](https://vite.dev/guide/),
[Fastify server documentation](https://fastify.dev/docs/latest/Reference/Server/),
[adapter README](https://github.com/fastify/aws-lambda-fastify) and
[npm workspace documentation](https://docs.npmjs.com/cli/using-npm/workspaces/).
The lockfile is the exact reproducible dependency record. No global tools or
Git/AWS configuration were changed. npm's esbuild install-script approval is
limited to the pinned `esbuild@0.28.2` entry in root `package.json`.

## Verification outcomes

| Command / check                                            | Actual outcome                                                                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm install --offline=false --cache .cache/npm --no-fund` | Installed final compatible dependencies; root lockfile generated/updated                                                                   |
| `npm ci`                                                   | Passed exact documented command after final update; 252 packages installed, zero reported vulnerabilities                                  |
| `npm audit --json`                                         | Exit 0; zero findings at verification time                                                                                                 |
| `npm run lint` (within final `check`)                      | ESLint zero warnings/errors; Prettier passed                                                                                               |
| `npm run typecheck` (within final `check`)                 | Explicit TypeScript checks passed for all four packages                                                                                    |
| `npm run check:contracts`                                  | Valid OpenAPI 3.0.3, exactly three implemented health paths                                                                                |
| `npm run test:foundation`                                  | Three tests passed: health/version, generated IDs, 404 and redacted unexpected-error responses                                             |
| `npm run build`                                            | Production frontend and three independent backend packages built successfully                                                              |
| `npm run build --workspace @eventsphere/catalogue`         | Passed independently                                                                                                                       |
| `npm run build --workspace @eventsphere/reservation`       | Passed independently                                                                                                                       |
| `npm run build --workspace @eventsphere/ticketing`         | Passed independently                                                                                                                       |
| `npm run verify:lambda`                                    | All three isolated bundles passed API Gateway v1/v2 health and 404 checks: 12 local invocations                                            |
| `npm run check`                                            | Final complete run passed after the patched dependency was installed with `npm ci`                                                         |
| `npm run dev`                                              | All four development commands ran concurrently at the documented loopback ports                                                            |
| `npm run smoke:local` with dev services running            | All three returned expected identity, `ok` and `0.1.0`; exit 0                                                                             |
| Frontend HTTP checks                                       | GET `/` and transformed `/src/App.tsx` returned 200; all three requests through port 5173 proxies returned correct JSON                    |
| Built listeners / partial outage                           | All three built listeners passed; stopping only owned Ticketing returned smoke exit 1 with Catalogue/Reservation still passing             |
| Full unavailable-service check                             | With development group stopped, smoke returned exit 1 and reported each unreachable service                                                |
| Shutdown                                                   | Ctrl+C stopped owned dev group; temporary built listeners stopped; HTTP connection checks confirmed ports 3001, 3002, 3003 and 5173 closed |
| Git review                                                 | No tracked/staged build outputs, dependencies or credentials; environment templates/contracts/docs remain eligible for Git                 |

The Lambda verification copies each `handler.cjs` to an isolated temporary
directory, verifies bundle metadata permits only Node built-ins as external
imports and invokes it without project-local runtime packages. Temporary copies
are removed. Each `dist/lambda/` contains its handler bundle and metadata; the
frontend and local listener are separate artifacts. This proves local packaging
and adapter behaviour, **not an AWS deployment or API Gateway/Cognito integration**.

## Issues resolved and limits

- Initial sandbox npm queries were cache-only and Node test workers could not
  spawn (`EPERM`). Network/cache access and local child-process permission allowed
  installation and checks to finish; no check was disabled to conceal these limits.
- Replaced the initially selected unsupported ESLint line with supported ESLint 10
  and compatible plugins. Fixed the React effect's synchronous state update rather
  than suppressing its lint rule.
- Replaced Fastify's deprecated top-level request-logging option with its documented
  `LogController` API. Request logs exclude headers, bodies, raw URLs and raw errors.
- Exact clean installation exposed one low-severity esbuild advisory. Updated all
  service builders to 0.28.2, deduplicated the dependency, regenerated the lockfile,
  repeated `npm ci`, audit and the full check suite; final audit had zero findings.
- A one-off PowerShell inline JavaScript quoting failure was corrected using a
  literal here-string; the frontend HTTP checks then passed.
- Computer Use browser inventory was empty; an in-app browser open attempt returned
  `Browser is not available: iab`. **Visual/browser verification was not performed.**
  Rendered layout, refresh interactions and actual in-browser fetch execution
  remain to be checked manually. HTTP proxy requests were verified independently.
- No AWS account was inspected or modified. Cloud validation, authentication,
  persistence, business correctness, backup/restore and comprehensive assignment
  testing were not attempted. Docker/LocalStack/SAM are not configured or tested.

## Assumptions and next step

Used TypeScript as explicitly requested by the initialisation prompt. Missing
reference documents mean the requirements checklist uses only the known brief
summary and must be checked against the source assignment. The submission year
is 2027; the intended 29 January 2027 date still needs official confirmation.
Cloud API/stack/queue topology, local emulation and CI/CD selection remain open.

Obtain/check the source brief, review this scaffold and manually open the page,
then implement the first Catalogue event/publication slice with ownership and
contract acceptance checks. Future release tags may identify repository checkpoints;
component deployments can record separate commits despite the shared lockfile.

Suggested initial commit message (not executed):

```text
chore: initialise EventSphere local monorepo scaffold
```
