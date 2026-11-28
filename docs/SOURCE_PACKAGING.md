# Source exports

After `npm ci`, run `npm run package:source` from the repository root. The
cross-platform Node script uses the small development dependency `fflate`,
writes a new timestamped ZIP to `.local/exports/` with exclusive creation, then
reopens the ZIP to validate its member list and bytes. It prints every member.
No Git commit or Unix zip program is needed; no index changes are made.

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

Git ignores do not untrack existing files. Two original initialisation files
were already tracked and are preserved under the ignored history folder. Their
old index entries need user cleanup; do not stage the private copies:

```powershell
git rm --cached -- docs/INITIALISATION_REPORT.md docs/EventSphere_VSCode_Codex_Project_Initialisation_Prompt.md
```

This removes only the old index entries. Keep the local historical copies.
Until user cleanup, exclusion is pending for those two paths. Packaging excludes
phase material independently of the index.
