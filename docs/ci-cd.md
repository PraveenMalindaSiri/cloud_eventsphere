# GitHub Actions CI/CD overview

The authoritative operating instructions are in [aws-session.md](aws-session.md).
Phase 8E simplifies the source implementation; revised real CI/CD and latest-UI
browser acceptance remain pending. Phase 8D cleanup is historical evidence, not a
new AWS check. CI works while application and temporary AWS support are removed.

| Workflow                                                   | Trigger                                                | Result                                                                                                                                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CI](../.github/workflows/ci.yml)                          | Push to main, PR targeting main, optional manual check | Install once; full `npm run check`; package five already-built functions; credential-free backend-disabled Terraform checks for both roots; upload packages and revision/checksum summary for seven days |
| [Manual AWS session](../.github/workflows/aws-session.yml) | Explicit dispatch from main only                       | `plan`, `apply`, `destroy-plan`, `destroy`, with separate exact saved-plan approval                                                                                                                      |

CI has only read access to source, with no AWS credentials or OIDC permission.
Only successful main-push CI run/attempts enter delivery. Actions remain pinned;
Node/npm 26.13.1/12.2.3 and Terraform 1.16.3/provider 6.74.0 remain selected.
The synthetic frontend check is separate from publication.

Manual delivery checks out the recorded Git commit and validates accepted Lambda
bytes. Private storage retains saved plans, small target/revision records,
deployment packages and frontend ownership/journals; there are no full-source
snapshots or nested delivery controllers. Apply uses the reviewed native plan,
then fresh validated outputs for the production web build. Destroy uses the
deployed commit and retained packages, including after CI artifact expiry or a
partial apply. One non-cancelling concurrency group, a small conditional operation
lease and native Terraform locking support the single-operator model.

Temporary OIDC/state support setup and final exact-version cleanup remain laptop
operations using separate bootstrap state. The application root remains
`infra/aws`, with five functions, five exclusive tables and 91 resource addresses.
No automatic push deployment, continuously hosted app or extra cloud service is
required. Use the operating guide for GitHub clicks/inputs, setup, approval,
acceptance, fallback and complete removal; this overview is not a second runbook.
