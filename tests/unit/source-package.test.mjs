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
    'data/localstack/state.json',
    'data/reservations.sqlite',
    'docs/review.zip',
    'docs/../README.md',
  ])
    assert.equal(sourcePathAllowed(member), false, member);
});

test('source packaging retains reproducible configuration, templates and future IaC', () => {
  for (const member of [
    '.npmrc',
    'package-lock.json',
    'AGENTS.md',
    'services/catalogue/src/app.ts',
    'apps/web/.env.example',
    'infra/main.tf',
    'infra/.terraform.lock.hcl',
    'docs/REQUIREMENTS_CHECKLIST.md',
  ])
    assert.equal(sourcePathAllowed(member), true, member);
});
