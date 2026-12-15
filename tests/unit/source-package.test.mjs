import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourcePathAllowed } from '../../scripts/source-policy.mjs';

test('source packaging excludes private and generated files regardless of tracking', () => {
  for (const member of [
    'docs/phases/phase-01/COMPLETION.md',
    'docs/PHASES/reference/brief.md',
    'apps/web/node_modules/a/index.js',
    'services/catalogue/dist/handler.cjs',
    'infra/.terraform/providers/a',
    'infra/terraform.tfstate.backup',
    'infra/saved.tfplan',
    'infra/saved.plan',
    'infra/production.tfvars.json',
    'apps/web/.env',
    'services/ticketing/.env.local',
    'docs/token.json',
    '.git/config',
    '.local/exports/review.zip',
    '.local/aws/target.json',
    '.local/aws/credentials',
    '.local/aws/users.json',
    'data/localstack/state.json',
    'infra/local/main.tf',
    'local/README.md',
    'data/reservations.sqlite',
    'docs/review.zip',
    'docs/../README.md',
    '.github/workflows/deploy.yml',
    '.github/workflows/private.json',
    '.github/workflows/ci.yml.backup',
    '.github/workflows/nested/ci.yml',
    '.github/actions/action.yml',
    '.github/credentials',
    '.github/../.local/aws/target.json',
    '.hidden/README.md',
  ])
    assert.equal(sourcePathAllowed(member), false, member);
});

test('source packaging retains reproducible configuration, templates and future IaC', () => {
  for (const member of [
    '.github/workflows/ci.yml',
    '.github/workflows/aws-session.yml',
    'infra/bootstrap/main.tf',
    'infra/bootstrap/tests/support-policy.tftest.hcl',
    'infra/bootstrap/.terraform.lock.hcl',
    'docs/aws-session.md',
    'docs/ci-cd.md',
    '.npmrc',
    'package-lock.json',
    'AGENTS.md',
    'services/catalogue/src/app.ts',
    'apps/web/.env.example',
    'infra/main.tf',
    'infra/.terraform.lock.hcl',
    'docs/REQUIREMENTS_CHECKLIST.md',
    'services/reservation/src/access.ts',
    'apps/web/src/lib/auth.ts',
    'apps/web/src/lib/booking.ts',
    'apps/web/src/components/BookingPanel.tsx',
    'apps/web/src/lib/useSession.ts',
    'scripts/aws-deploy.mjs',
    'scripts/aws-safety.mjs',
    'tests/unit/access.test.mjs',
    'tests/unit/pilot-browser.test.mjs',
    'tests/unit/aws-deploy.test.mjs',
    'docs/aws-pilot.md',
    'infra/aws/main.tf',
    'infra/aws/.terraform.lock.hcl',
    'infra/aws/access.example.txt',
    'infra/aws/target.example.json',
    'contracts/events/reservation-confirmed-v1.json',
    'services/reservation/src/publisher.ts',
    'services/reservation/src/publication-cli.ts',
    'services/ticketing/src/consumer.ts',
    'services/ticketing/src/access.ts',
    'apps/web/src/components/TicketsPanel.tsx',
    'tests/unit/issuance.test.mjs',
    'tests/unit/issuance.test.mjs',
  ])
    assert.equal(sourcePathAllowed(member), true, member);
});

test('source packaging traverses only the reviewed GitHub workflow directories', () => {
  assert.equal(sourcePathAllowed('.github', true), true);
  assert.equal(sourcePathAllowed('.github/workflows', true), true);
  assert.equal(sourcePathAllowed('.github/actions', true), false);
  assert.equal(sourcePathAllowed('.github/workflows/nested', true), false);
  assert.equal(sourcePathAllowed('.github/workflows', false), false);
});
