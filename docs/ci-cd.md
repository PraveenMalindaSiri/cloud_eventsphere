# CI and manual deployment

The [operator guide](aws-session.md) is the practical runbook (also maintained at `docs/phases/phase-08/G/OPERATOR_GUIDE.md`).

GitHub CI runs on main pushes and pull requests; optional manual CI checks are also available. It performs locked installation, lint/types/contracts, meaningful local application/security tests, builds and isolated Lambda verification, packages five functions, then validates the application Terraform configuration with the backend disabled and credentials isolated. Artifacts contain only checked handler ZIPs and a revision/checksum summary. CI needs no AWS hosting, private local state or cloud credentials. Permissions are contents-read only.

Deploy.ps1 and Destroy.ps1 are single-operator laptop commands, using the sole local application state and explicit project-local profile. They display native Terraform plans and require confirmation before mutation. This is automated CI with scripted manual deployment, not continuous deployment.

The former cloud delivery support was removed during Phase 8F. Its source controller/workflow, delivery bootstrap and remote storage dependencies are retired in Phase 8G. Historical evidence/private recovery material is preserved. Remove the unused hosted `EVENTSPHERE_TARGET` and `EVENTSPHERE_SESSION` variables separately after review; this implementation does not change GitHub settings. A separately authorized live rehearsal is still required.
