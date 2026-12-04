# Repository guidance

- Work in this repository root. Preserve user files and reference documents.
- Node >=26.13.1 <27, npm >=12.2.3 <13; selected versions 26.13.1/12.2.3.
  npm workspaces and one root lockfile; retain pinned esbuild script approval
  and strict dependency lifecycle policy in .npmrc.
- Install with `npm ci`; develop with `npm run dev`; Ctrl+C stops the group.
- Run `npm run check` for lint/format, explicit types, OpenAPI validation,
  foundation/Catalogue/Reservation/diagnostic/tooling tests, builds and local Lambda bundle verification.
- Run `npm run smoke:local` against running services for real HTTP liveness.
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
- Terraform is the chosen IaC direction; LocalStack first, real AWS later.
  npm run check:localstack is a separate read-only local probe, not part of check.
  Reuse the authorised running localstack-aws with loopback 4566 and external
  range 4510-4559. Leave exited localstack-manual untouched. Do not
  restart/recreate it, enable persistence, or touch unrelated containers.
- Cloud work follows the user's then-current task authorisation. Baseline work
  excludes real AWS account inspection, resource creation, apply/destroy and
  pipeline activation. Local Node 26 bundles do not prove Lambda runtime support.
- Backend deployment baseline is Node 24/x86_64 with service-local Node 24 types;
  development tooling/frontend keep Node 26. The isolated infra/local stack owns
  Catalogue/Reservation REST/Lambdas and their exclusive tables. Reservation
  confirmation/own lookup remain private trusted-principal domain methods locally.
  AWS mode alone adds Cognito-protected attendee routes, with no identity bypass.
  Use local:infra wrappers for local deployment,
  seed, deployed smoke and gateway-backed web development. Retain state/data;
  destruction is an explicit separate action, not part of ordinary verification.
  Real database correctness tests use test:reservation via the local wrapper,
  dedicated random rows and verified exact cleanup; offline check stays Docker-free.
- The separate infra/aws root uses aws:infra wrappers, explicit project-local
  .local/aws target/profile files and STS account checks. Stage A permits preparation
  and read-only planning only; apply and teardown require exact target/plan approval.
  Never search global credentials or put secrets in Terraform, frontend config,
  process arguments, logs or source. See docs/aws-pilot.md.
- No commits, index changes, remotes, pushes or tags without user authorisation.
