# Source exports

After `npm ci`, run `npm run package:source` from the repository root. The
cross-platform Node script uses the small development dependency `fflate`,
writes a new timestamped ZIP to `.local/exports/` with exclusive creation, then
reopens the ZIP to validate its member list and bytes. It prints every member.
No Git commit or Unix zip program is needed; no index changes are made.

For stage-specific review packages, use:

```powershell
npm run package:source -- --output-dir docs/phases/phase-08/A/stage-a/exports
# Stage C preparation uses its own folder:
npm run package:source -- --output-dir docs/phases/phase-08/A/stage-c/preparation/exports
# Stage B historical delivery used its own folder:
npm run package:source -- --output-dir docs/phases/phase-08/A/stage-b/exports
```

The same exclusions and written-archive
verification apply. The destination is validated as a project-relative phase path
without traversal or links. Hosting Terraform/edge source, tools, tests and the
enduring frontend-hosting guide are required archive members.

The allowlist includes root manifests/lockfile/tool configuration, AGENTS/README,
and source/text configuration under apps, services, contracts, scripts, tests,
docs, infra, local and data. Safe `.env.example` templates and future Terraform
source/`.terraform.lock.hcl` are included. Extend the explicit policy deliberately
when introducing new source file formats or roots; arbitrary files are not
automatically copied.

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

Terraform source, its provider lockfile, reusable deployment/smoke commands and
safe examples belong in the source ZIP. State/backups, .terraform/, plans,
Lambda deployment ZIPs, private variable/environment files and all phase evidence
are excluded. Keep the source review ZIP distinct from the Lambda artifact.

Export guards require the event schema, publisher/recovery code, independent
consumer/verifier, entry/organiser/registration/weather source and their permanent
tests. Five Lambda artifacts are defined separately: Catalogue, Reservation,
publisher, Ticketing and attendee registration. The UI header and useful frontend
tests are also included. Lambda ZIPs/build output never enter the source archive.
Masked plan reviews and completion reports remain ignored phase evidence.
