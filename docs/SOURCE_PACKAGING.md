# Source exports

After `npm ci`, run `npm run package:source` from the repository root. The
cross-platform Node script uses the small development dependency `fflate`,
writes a new timestamped ZIP with exclusive creation, then
reopens the ZIP to validate its member list and bytes. It reports the verified member count.
No Git commit or Unix zip program is needed; no index changes are made.

Use the current handoff's ignored phase/stage exports folder via `--output-dir`.
Only when no handoff names a folder does the default `.local/exports/` apply.
For Phase 8D, the command is:

```powershell
npm run package:source -- --output-dir docs/phases/phase-08/D/exports
```

The same exclusions and written-archive
verification apply. The destination is validated as a project-relative phase path
without traversal or links. Hosting Terraform/edge source, tools, tests and the
enduring frontend-hosting guide are required archive members.

The allowlist includes root manifests/lockfile/tool configuration, AGENTS/README,
and source/text configuration under apps, services, contracts, scripts, tests,
docs, infra/aws and data; retired local/infra-local source is excluded. Safe `.env.example` templates and future Terraform
source/`.terraform.lock.hcl` are included. Extend the explicit policy deliberately
when introducing new source file formats or roots; arbitrary files are not
automatically copied.

The hidden GitHub root has a narrow exception: only `.github/workflows/ci.yml`
and `.github/workflows/aws-session.yml`
is exported, with only its parent directories traversed. Other GitHub files and
workflows remain excluded until explicitly reviewed. The CI workflow and permanent
`docs/ci-cd.md`, status and packaging guides are required archive members; all
phase plans/completions/evidence remain excluded. Policy tests retain private-file
exclusions and verify this restricted traversal.

Exclusions apply regardless of Git tracking: the entire `docs/phases/` tree,
`.git`, `.local`, nested node_modules/dist/build, coverage/caches/test outputs,
private environment and token/credential/secret files, local databases/container
state, `.terraform`, state/backups/plans, logs and existing archives. Symlinks and
junctions are not followed. Review member names and source contents before public
sharing; filename rules cannot guarantee no secrets embedded in valid source.

Keep enduring project guides tracked and self-contained. Put all phase handoffs,
reports, screenshots and evidence under ignored `docs/phases/phase-NN/`, historic
initialisation material under `docs/phases/initialisation/`, and supplied reference
documents under `docs/phases/reference/`. These are excluded from source/submission
ZIPs. Submission evidence is a separate later deliverable.

Git ignores do not untrack existing files. Current tracking review confirms the
old prompt/report entries were already removed; no untracking action is pending.
Keep historical local copies under ignored docs/phases/initialisation/. If new
private/generated files are ever found tracked, report their exact paths and a
scoped user-only cleanup command; never change the index automatically.

Terraform source, its provider lockfile, reusable AWS deployment/recovery commands and
safe AWS examples belong in the source ZIP. State/backups, .terraform/, plans,
Lambda deployment ZIPs, private variable/environment files and all phase evidence
are excluded. Keep the source review ZIP distinct from the Lambda artifact.

Export guards require the event schema, publisher/recovery code, independent
consumer/verifier, entry/organiser/registration/weather source and their permanent
tests. Five Lambda artifacts are defined separately: Catalogue, Reservation,
publisher, Ticketing and attendee registration. The UI header and useful frontend
tests are also included. Lambda ZIPs/build output never enter the source archive.
Masked plan reviews and completion reports remain ignored phase evidence.
