# Repository guidance

- Work in this repository root. Preserve user files and reference documents.
- Node >=26.13.1 <27, npm >=12.2.3 <13; selected versions 26.13.1/12.2.3.
  npm workspaces and one root lockfile; retain pinned esbuild script approval
  and strict dependency lifecycle policy in .npmrc.
- Install with `npm ci`; preview frontend with `npm run dev`; Ctrl+C stops Vite.
- CI runs `npm run check`, `npm run package:lambda:built`, then credential-free
  `npm run check:terraform`; standalone `package:lambda` builds first.
  Use docs/aws-session.md as the single CI/CD operating guide.
- Run `npm run check` for lint/format, explicit types, OpenAPI validation,
  supported offline regression suites, builds and isolated Lambda bundle verification.
- Each service owns its app, business logic and eventual data. Never import a
  sibling service's internal code or access its tables. Tests may inspect apps.
- Keep packages private and independently buildable. Bundle only each service's
  production dependencies in its Lambda artifact; no shared in-memory integration.
- No secrets in source, logs, evidence or Vite public environment variables.
- Update status/evidence from checks actually run. Health does not prove business,
  security, persistence or cloud requirements. Reference brief is still missing.
- Keep enduring setup/design/status/requirements docs tracked and useful in a
  clean clone. Keep all handoffs, reports, logs, screenshots and phase outputs in
  ignored docs/phases/phase-NN/; historical initialisation documents belong in
  docs/phases/initialisation/ and supplied references in docs/phases/reference/.
- Generate source ZIPs with npm run package:source. When the current handoff names
  a phase/stage exports folder, use that ignored folder via --output-dir; otherwise
  use the default ignored .local/exports/. Exclude the entire docs/phases/ tree from
  ZIP contents even when tracked. Do not stage or untrack files automatically;
  report exact already-tracked private/generated paths and scoped git rm --cached
  commands for the user. Preserve their local copies.
- Terraform infra/aws is the sole application root; infra/bootstrap is separate
  laptop-owned temporary delivery support (eight resources, nine with owned OIDC).
  Its local state must never join the 91-address application state. Project LocalStack
  source/workflows are retired; archived emulator state is history, not proof of
  resource destruction. Do not operate containers or cloud resources without
  the user's current authorisation.
- Backend deployment baseline is Node 24/x86_64 with service-local Node 24 types;
  frontend/tooling keep Node 26. Five artifacts/five exclusive tables/91 AWS
  addresses remain. Keep verified Cognito group/owner checks on protected routes;
  no environment flag may enable test identities or databases.
- Root dev is a frontend-only non-production preview with no account/backend
  actions. aws:infra -- web is the optional localhost frontend against real AWS;
  it requires current cloud authorisation and validated deployed outputs.
- AWS wrappers use explicit .local/aws target/session inputs and STS checks for
  authenticated operations. fmt/validate/graph are non-authenticated paths.
  Local mode retains project-only profile files. GitHub mode accepts only validated
  short-lived OIDC action credentials and the exact expected deployment role.
  The partial S3 application backend needs explicit reviewed migration/connection;
  laptop fallback uses that same locked state, never a second live local state.
  Bootstrap and final exact version cleanup are laptop-only. See docs/aws-session.md.
  Apply and teardown require exact target/plan approval. Never search global
  credentials or put secrets in Terraform, frontend config, arguments or logs.
  See docs/aws-pilot.md. Source-retirement verification authorises no AWS calls,
  including STS/plans, and no Docker/LocalStack operation.
- Preserve empty AWS state/lineage/history and .local/aws inputs; serial 919 is
  historical and the latest locally inspected checkpoint is serial 1103. Do not
  edit state to match a receipt. Phase 8D cleanup is historical; Phase 8E is offline source preparation, not revised live CD acceptance.
  Stage D acceptance/approved removal are historical; new bundles need fresh
  reviewed deployment and bounded acceptance. Keep organiser signup, sticky/date
  UI, individual ticket QR and staff scanner lifecycle/entry protection intact.
- No commits, index changes, remotes, pushes or tags without user authorisation.
