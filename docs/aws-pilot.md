# AWS pilot safety and design

Follow [the authoritative CI/CD operating guide](aws-session.md) for setup,
GitHub plan/apply/destroy, laptop fallback and complete removal. This document
records the underlying safety boundaries; historical Phase 8A/8D operational
commands and receipts remain in ignored phase history.

`infra/aws` is the sole application Terraform root: 91 addresses, five Node
24/x86_64 Lambda artifacts and five exclusively owned DynamoDB tables. Backend
state is explicitly connected to the reviewed private S3 bucket with native
locking. `infra/bootstrap` is separate laptop-owned temporary support, with eight
resources or nine when owning the OIDC provider. Never combine those states or
create a second live application state.

Every authenticated operator command validates explicit project-local inputs and
STS account; runner mode additionally checks the dedicated assumed role and
verified repository/main OIDC context. Credentials never enter Terraform
variables, frontend configuration, public artifacts or logs. The scoped runner
role cannot change its own trust, remove support, seed business data or manage
users. Review the actual IAM plan; do not broaden permissions to bypass failures.

Application plans bind configuration, source and package fingerprints, the exact
saved plan hash and remote state object version/checksum. Application and
frontend removal require separately reviewed resource/object scope. Publication
uses fresh validated outputs; the synthetic frontend build is never published.
Partial first apply is removable using the originating review/plan and actual
owned state, without inventing successful outputs.

Retain original empty state/lineage, private inputs, exact-version backups and
phase evidence. The latest locally inspected application checkpoint is serial
1103; serial 919 is historical Stage D evidence. Phase 8D's 16 December 2026
cleanup receipt records application/support absence within its checked scope.
Phase 8E is offline preparation, with revised live CI/CD acceptance pending.
Health alone proves neither business behaviour nor persistence/security acceptance.

See [frontend ownership/publication design](frontend-hosting.md),
[architecture](ARCHITECTURE.md), [status](PROJECT_STATUS.md) and service-specific
acceptance documents for the retained application behaviour.
