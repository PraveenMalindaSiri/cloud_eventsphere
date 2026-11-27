# EventSphere VS Code Codex Project Initialisation Prompt

Prepared 27 November 2026.

## How to use this file

1. Create an empty folder named `eventsphere` on your computer and open that folder in VS Code.
2. Put this file in that folder, or attach/paste its contents into the Codex extension chat.
3. If available, also place the assignment DOCX and discussion backup under `docs/reference/`. They provide context; this prompt defines the limited initialisation task.
4. Send Codex this instruction:

> Read EventSphere_VSCode_Codex_Project_Initialisation_Prompt.md and carry out the initialisation task inside the currently opened workspace. Create the files, install compatible project dependencies where available, run the checks and local smoke verification, fix issues, and write the completion report. Do not deploy anything to AWS. Use the default TypeScript backend described in the prompt unless this workspace already establishes a different accepted choice.

This prompt uses **TypeScript for the backend as an explicit scaffold default**, alongside React/TypeScript. The earlier discussion left Python versus TypeScript open. If you prefer Python, change that instruction before asking Codex to start; do not build two backend implementations.

---

## Instructions for VS Code Codex

### 1 Goal and scope

Create the initial, working local foundation for **EventSphere Ticketing**, the COMP60010 ECDWA2 assignment. Work in the current VS Code workspace. Implement the scaffold now, not merely a proposed folder structure.

Use one Git repository containing a frontend and three independently packaged backend services. Keep the implementation small and understandable. This task establishes the development foundation, not the complete ticketing application.

For this task, use:

- Frontend: React + TypeScript + Vite.
- Backend: TypeScript on Node.js, with a separate package per service.
- Package management: npm workspaces and one committed root package-lock.json.
- Local backend HTTP: a lightweight Fastify application per service.
- Lambda compatibility: a supported Fastify-to-Lambda adapter such as `@fastify/aws-lambda`, so the local server and Lambda handler use the same application logic.
- Build: a straightforward compatible TypeScript/esbuild setup; avoid a large monorepo framework.
- Development OS: Windows/PowerShell. Use portable npm/Node commands and document Windows-friendly instructions.

Fastify and the Lambda adapter are implementation defaults for this scaffold, not assignment requirements. Verify current official documentation and package compatibility rather than guessing APIs or runtime versions.

Do not introduce Nx, Turborepo, Kubernetes, a dependency-injection framework or a separate shared-platform project just to initialise four packages.

### 2 Inspect before editing

Read applicable AGENTS.md instructions and inspect the current directory and Git status first. Use the current workspace as the repository root; do not create an accidental `eventsphere/eventsphere` nesting.

- Preserve existing files and user changes.
- If a partial project already exists, adapt it and avoid duplicating foundations.
- If its established stack conflicts materially with this prompt, explain the conflict and ask only the missing decision; continue independent inspection where useful.
- Do not search unrelated repositories or planning files outside this workspace.
- Check Node/npm versions and available tools. Select a supported Node LTS compatible with the frontend, dependencies and intended Lambda runtime.
- Do not upgrade system-wide tools or change the user's global Git/AWS configuration.
- You may install project-local dependencies. If network access or a missing prerequisite blocks installation, complete independent work and report exact remaining commands honestly.

### 3 Application context to preserve

EventSphere is a distributed ticketing pilot with three business services:

| Service | Intended ownership |
| --- | --- |
| Catalogue | Event details, organiser ownership, venue/date and publication information |
| Reservation | Authoritative capacity accounting and reservations |
| Ticketing | Issued tickets and entry-validation records |

The eventual application must support attendee, organiser and venue-staff roles; private resource ownership; safe competing reservations; asynchronous ticket issuance; duplicate protection; and prevention of repeated entry.

The eventual AWS direction is S3/CloudFront, Cognito, API Gateway, Lambda, DynamoDB, SQS/DLQ, IAM and CloudWatch, with SAM/CloudFormation for reproducibility. Services should not access another service's internal tables or import its internal business/data code.

The user will use a personal AWS account, develop locally where useful, deploy for real testing/evidence, tear down project resources, and recreate for the viva. LocalStack and SAM local testing will be evaluated later.

The frontend is confirmed as React/TypeScript. Backend TypeScript is the default for this initialisation task. CI/CD selection remains open between GitHub Actions and CodeBuild/CodePipeline. Do not silently treat an earlier assistant recommendation as a user decision.

The submission year is **2027**, correcting the original brief's printed 2026. The intended date is 29 January 2027, subject to the official university schedule.

### 4 Create the monorepo structure

Create useful source/configuration files in the following locations. Add other small files only where the working setup requires them.

| Location | Purpose |
| --- | --- |
| apps/web/ | React frontend package |
| services/catalogue/ | Catalogue package |
| services/reservation/ | Reservation package |
| services/ticketing/ | Ticketing package |
| contracts/ | Initial API contract and later event-schema location |
| infra/ | Infrastructure design notes and future IaC location |
| local/ | Local environment instructions; later LocalStack/SAM configuration |
| scripts/ | Only scripts actually useful in this initialisation |
| tests/integration/ | README describing planned integration scope |
| tests/e2e/ | README describing planned browser tests |
| tests/performance/ | README describing later performance tests |
| data/ | README defining synthetic-data conventions |
| docs/ | Requirements, architecture, status and initialisation evidence |
| README.md | Main project guide |
| AGENTS.md | Concise repository guidance for subsequent coding tasks |

Do not add empty folders for every possible future architectural layer. Git does not preserve empty directories; use useful short README files for reserved areas instead of decorative placeholders.

For each backend, start with a small structure such as:

- `src/app.ts`: construct the Fastify app without listening or creating cloud clients at import time.
- `src/server.ts`: local listener entry point.
- `src/handler.ts`: Lambda adapter entry point.
- `src/routes/health.ts`: initial service route, if a separate route file is worthwhile.
- Its own `package.json`, TypeScript/build configuration and concise README.

Avoid business-layer, repository/client folders until implementation actually needs them. Every workspace package should be private. Use consistent names such as `@eventsphere/web` and `@eventsphere/reservation`.

### 5 Implement a real local foundation

#### Backend

Each service should start separately and provide a local liveness endpoint:

| Service | Default local port | Route |
| --- | --- | --- |
| Catalogue | 3001 | GET /api/v1/catalogue/health |
| Reservation | 3002 | GET /api/v1/reservation/health |
| Ticketing | 3003 | GET /api/v1/ticketing/health |

Return a consistent JSON shape identifying the service, status and scaffold version. This is process liveness only. Do not claim database readiness, AWS connectivity or business correctness.

- Start only the current service when its workspace command is used.
- Use consistent JSON for unknown routes and unexpected errors.
- Handle process termination cleanly for local listeners.
- Allow port/host configuration with safe local defaults; bind to localhost unless a documented container use requires otherwise.
- Do not log secrets, full headers or request bodies by default.
- Keep any request/correlation identifier handling small and documented; full cross-service tracing is future work.
- Build a separate Lambda artifact per service. Do not include the frontend, unrelated services or development-only dependencies in a service artifact.
- Do not share an in-memory object or import another service's app as a substitute for network integration.

The handler files/build artifacts demonstrate Lambda-compatible packaging; they are **not a deployed AWS system**. Actual API Gateway/Cognito integration and cloud validation remain pending.

#### Frontend

Create a simple readable EventSphere development page that:

- Identifies this as the initial development foundation.
- Lists the three services and their actual local health status.
- Fetches their endpoints with a bounded timeout and displays unavailable/error states honestly.
- Includes a manual refresh action without polling aggressively.
- Uses a small configuration module, not hardcoded production URLs scattered through components.
- Uses Vite development proxies or an equally simple local arrangement so the browser can access all three local services.
- Makes clear that health checks are technical development diagnostics, not the eventual attendee-facing product flow.

The app should run on port 5173 by default. Keep the UI modest; no authentication screens, fake reservation workflow, charts, state-management framework or elaborate styling system is needed yet.

Use environment-variable examples for local/public configuration. Explain that Vite-exposed configuration is public and must never contain AWS credentials or other secrets.

### 6 Root development commands

Provide and verify a coherent root command interface. Aim for:

```text
npm ci
npm run dev
npm run dev:web
npm run dev:catalogue
npm run dev:reservation
npm run dev:ticketing
npm run lint
npm run typecheck
npm run build
npm run check
npm run smoke:local
```

During the first creation, `npm install` can generate the root lockfile; subsequent clean installs should use `npm ci`.

`npm run dev` must start all four development processes concurrently and stop them cleanly. npm workspace commands that run sequentially must not prevent the second server from starting. Prefer a small established local dev-process utility over complex custom orchestration.

`npm run check` should run the checks actually available at this stage. Do not fabricate green unit-test coverage or hide an absent test suite with a success-only placeholder. Document future test work explicitly. A test runner may be configured where useful, but do not write artificial tests just to raise a test count.

Provide a local smoke command that makes real HTTP requests to the three running service endpoints, checks service identity/status and reports nonzero on failure. Document that the services must be running, or make the script own/start/stop only the processes it creates. Do not kill unrelated user processes or claim all assignment testing is complete from these checks.

`npm run build` should produce the frontend production build and separate backend artifacts. Keep TypeScript type checking explicit; transpilation alone is not a type check.

Do not add working deploy/teardown scripts that can mutate AWS during this phase. Record their future command design in documentation, not misleading no-op commands named deploy or destroy.

### 7 Contracts and future infrastructure

Add an initial valid OpenAPI document for the implemented health routes only, with schemas/examples. Keep service boundaries clear. Do not document reservations/tickets as implemented endpoints; list planned contracts in prose separately.

In `infra/README.md`, describe the intended cloud hosting and independent service deployment approach, including ownership of tables/queues/permissions and the frontend's S3/CloudFront hosting. Explicitly state that actual IaC and cloud deployment validation are future tasks.

One shared public API Gateway entry point remains a candidate. Three separate local ports do not force three separate public AWS APIs. Do not silently finalise the cloud routing/stack topology during this scaffold task.

In `local/README.md`, describe current native local commands and the planned evaluation of LocalStack/SAM. Do not require AWS credentials, Docker or a paid LocalStack plan merely to start this health-only foundation. Do not claim those emulators have been tested if not configured.

### 8 Git and versioning

- If this directory is not inside an existing Git repository, initialise Git locally with `main` as the intended main branch where supported.
- If it is already in a repository, preserve its history, remote and current branch. Do not initialise a nested repository.
- Do not create a GitHub repository, configure a remote, push, tag a release or make a commit in this task. Provide a suggested initial commit message after verification.
- Start with one project-wide scaffold version such as 0.1.0. Explain that later release tags identify repository checkpoints, while component deployments can record separate commit IDs.
- Each service remains separately buildable/deployable; a root lockfile does not mean a single deployment artifact.
- Add an appropriate `.gitignore` for dependencies, builds, coverage, temporary local state and private environment files; keep `.env.example` templates tracked.
- Track dependency lockfiles. Add `.editorconfig`, a supported Node-version declaration and consistent formatting/linting configuration.
- Do not ignore useful source, schemas, redacted evidence or deployment definitions accidentally.

### 9 Documentation to create

Create concise, usable files rather than repeating the same narrative across many documents:

1. `README.md`: project purpose, prerequisites, exact install/dev/check/build/smoke commands, local ports, stopping servers and current limits.
2. `docs/PROJECT_STATUS.md`: implemented now, checks actually run, pending work, open decisions and next step.
3. `docs/ARCHITECTURE.md`: monorepo, service/data ownership, local execution and intended AWS hosting; distinguish proposed from implemented.
4. `docs/REQUIREMENTS_CHECKLIST.md`: assignment requirements and their current status. Default business/security/cloud requirements to not implemented; health scaffolding does not satisfy them.
5. `docs/INITIALISATION_REPORT.md`: changed files/structure summary, selected tool versions, actual verification commands/outcomes, blocked checks, assumptions and suggested commit message.
6. `AGENTS.md`: local repo boundaries, build/check commands, independent-service rule, no cross-service internal data access, no committed secrets and honest evidence/status updates. Future cloud actions should follow the user's then-current task authorisation; do not create a blanket approval rule for ordinary reversible coding.

If the assignment DOCX/backup is present, use it to make the checklist accurate. If absent, preserve at least the known requirements: three services/browser journey, persistence/ownership, API/OpenAPI/integration, roles/security/TLS, async/duplicates/concurrency/repeated entry/recovery, resilience/restore, three load levels, logs/correlation/metrics, four test levels, cloud verification/reproducibility and final deliverables. State the source brief still needs checking.

The previous backup predates later monorepo/versioning discussion; do not let its provisional wording override the explicit instructions in this file.

### 10 Boundaries for this initial task

Do not:

- Create, modify, inspect private data in, or delete resources in the user's AWS account.
- Run deploy, sync-to-cloud, teardown or account/billing commands.
- Create/push a remote repository or publish source.
- Implement Cognito, databases, queues, reservations, ticket issuance, payments or the full assignment yet.
- Finalise or activate CodePipeline, CodeBuild or GitHub Actions deployment workflows.
- Force installation of Docker/LocalStack or purchase/activate paid services.
- Store credentials, secrets or live tokens in files or output.
- Claim production readiness, AWS deployment, backup restore or comprehensive business testing.
- Delete the user's reference documents or overwrite unrelated files.

### 11 Verification and completion

Complete all verification possible with the available local environment:

1. Install compatible dependencies and generate/retain one reproducible root lockfile.
2. Run lint, explicit type checks and production builds for all four packages; resolve real failures rather than disabling checks broadly.
3. Start the local services, run real HTTP smoke checks, verify each identifies itself correctly, and confirm an unavailable service results in a failed check.
4. Start/check the frontend; inspect actual service-status requests. If browser tools are unavailable, report that visual/browser verification was not performed rather than claiming it.
5. Verify each backend can build independently and produces an artifact containing the handler/dependencies it needs. If feasible, invoke the Lambda adapter locally with a representative API Gateway event; distinguish this from AWS verification.
6. Stop only the temporary processes you started. Preserve any pre-existing user development sessions.
7. Review Git diff/status and check that no credentials, dependency folders or build outputs are staged/tracked accidentally.
8. Write the initialisation report/status from actual outcomes.

If a tool/network/prerequisite blocks a check, fix it within project scope when possible; otherwise record the exact limitation and complete remaining independent work. Do not repeatedly ask permission for routine choices already covered by these instructions.

The final response should explain simply what was created, how I run it in PowerShell, which checks passed/failed/were not run, the suggested commit message, and the next sensible implementation step. Stop after the initial scaffold is complete and reviewable.

## Reference documentation

Use current official documentation when implementing; these sources informed this prompt:

- [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces/).
- [Vite React TypeScript scaffolding](https://vite.dev/guide/).
- [Fastify documentation](https://fastify.dev/docs/latest/).
- [Fastify AWS Lambda adapter](https://github.com/fastify/aws-lambda-fastify).
- [Lambda with TypeScript](https://docs.aws.amazon.com/lambda/latest/dg/lambda-typescript.html).
- [SAM TypeScript/esbuild build support](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-using-build-typescript.html).

This file is an execution prompt. It does not itself contain generated project source or prove that any checks have run.
