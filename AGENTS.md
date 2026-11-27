# Repository guidance

- Work in this repository root. Preserve user files and reference documents.
- Node 24.18+ within the Node 24 LTS line, npm 11; npm workspaces and one root lockfile.
- Install with `npm ci`; develop with `npm run dev`; Ctrl+C stops the group.
- Run `npm run check` for lint/format, explicit types, OpenAPI validation,
  foundation tests, builds and local Lambda bundle verification.
- Run `npm run smoke:local` against running services for real HTTP liveness.
- Each service owns its app, business logic and eventual data. Never import a
  sibling service's internal code or access its tables. Tests may inspect apps.
- Keep packages private and independently buildable. Bundle only each service's
  production dependencies in its Lambda artifact; no shared in-memory integration.
- No secrets in source, logs, evidence or Vite public environment variables.
- Update status/evidence from checks actually run. Health does not prove business,
  security, persistence or cloud requirements. Reference brief is still missing.
- Cloud work follows the user's then-current task authorisation. This initial
  scaffold task excludes AWS account inspection, deployment and teardown.
- No commits, remotes, pushes or CI/CD activation during initialisation.
