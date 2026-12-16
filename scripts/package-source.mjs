import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, unzipSync } from 'fflate';
import { sourcePathAllowed } from './source-policy.mjs';
import { projectOutput, outputArguments } from './project-output.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = Object.create(null);
async function collect(relative = '') {
  for (const entry of await readdir(path.join(root, relative), {
    withFileTypes: true,
  })) {
    const member = relative ? `${relative}/${entry.name}` : entry.name;
    // Do not traverse symlinks/junctions or special files outside the source tree.
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory() && sourcePathAllowed(member, true))
      await collect(member);
    else if (entry.isFile() && sourcePathAllowed(member))
      files[member] = new Uint8Array(await readFile(path.join(root, member)));
  }
}
await collect();
for (const required of [
  '.github/workflows/ci.yml',
  '.github/workflows/aws-session.yml',
  'docs/aws-session.md',
  'infra/bootstrap/main.tf',
  'infra/bootstrap/.terraform.lock.hcl',
  'infra/bootstrap/session.example.json',
  'infra/bootstrap/tests/support-policy.tftest.hcl',
  'scripts/aws-session.mjs',
  'scripts/delivery-setup.mjs',
  'scripts/check-terraform.mjs',
  'scripts/session-safety.mjs',
  'scripts/session-store.mjs',
  'scripts/session-diagnostics.mjs',
  'tests/unit/aws-session.test.mjs',
  'docs/ci-cd.md',
  'docs/SOURCE_PACKAGING.md',
  'docs/PROJECT_STATUS.md',
  'package.json',
  'package-lock.json',
  'AGENTS.md',
  'README.md',
  'apps/web/src/App.tsx',
  'apps/web/src/main.tsx',
  'apps/web/src/styles.css',
  'apps/web/src/components/AccountControls.tsx',
  'apps/web/src/components/BookingPanel.tsx',
  'apps/web/src/lib/auth.ts',
  'apps/web/src/lib/useSession.ts',
  'apps/web/src/lib/health.ts',
  'apps/web/src/lib/eventTime.ts',
  'apps/web/src/components/OwnedEventDates.tsx',
  'apps/web/src/pages/RegistrationPage.tsx',
  'apps/web/src/lib/registration.ts',
  'apps/web/src/components/TicketCode.tsx',
  'apps/web/src/lib/ticketQr.ts',
  'apps/web/src/components/TicketScanner.tsx',
  'apps/web/src/lib/camera.ts',
  'tests/unit/stage-d.test.mjs',
  'tests/unit/compiler.test.mjs',
  'tests/unit/frontend-dev.test.mjs',
  'services/reservation/src/history.ts',
  'apps/web/src/components/AppLink.tsx',
  'apps/web/src/lib/router.ts',
  'apps/web/src/pages/BrowsePage.tsx',
  'apps/web/src/pages/BookingsPage.tsx',
  'apps/web/src/components/ProtectedPage.tsx',
  'apps/web/src/lib/bookings.ts',
  'apps/web/src/lib/organiserChanges.ts',
  'tests/unit/history.test.mjs',
  'tests/unit/pages.test.mjs',
  'docs/booking-history.md',
  'contracts/openapi.json',
  'services/catalogue/src/app.ts',
  'services/reservation/src/app.ts',
  'services/ticketing/src/app.ts',
  'services/reservation/src/publisher-handler.ts',
  'services/reservation/src/publication-cli.ts',
  'services/ticketing/src/consumer.ts',
  'contracts/events/reservation-confirmed-v1.json',
  'tests/unit/entry.test.mjs',
  'tests/unit/entry-client.test.mjs',
  'services/ticketing/src/entry.ts',
  'apps/web/src/lib/entry.ts',
  'apps/web/src/components/StaffEntryPanel.tsx',
  'docs/ticket-entry.md',
  'docs/organiser-management.md',
  'services/catalogue/src/management.ts',
  'services/catalogue/src/management-store.ts',
  'services/catalogue/src/private-client.ts',
  'services/catalogue/src/access.ts',
  'services/reservation/src/capacity-management.ts',
  'services/reservation/src/private-client.ts',
  'apps/web/src/lib/organiser.ts',
  'apps/web/src/components/OrganiserPanel.tsx',
  'tests/unit/management.test.mjs',
  'tests/unit/management-http.test.mjs',
  'tests/unit/management-client.test.mjs',
  'scripts/aws-user-input.mjs',
  'support/attendee-registration/package.json',
  'support/attendee-registration/src/handler.ts',
  'support/attendee-registration/build.mjs',
  'support/attendee-registration/tsconfig.json',
  'tests/unit/registration.test.mjs',
  'tests/unit/registration-browser.test.mjs',
  'tests/unit/organiser-pagination.test.mjs',
  'docs/attendee-registration.md',
  'docs/external-weather.md',
  'infra/aws/frontend.tf',
  'infra/aws/callback.js',
  'scripts/frontend-safety.mjs',
  'scripts/frontend-publish.mjs',
  'scripts/check-frontend.mjs',
  'scripts/project-output.mjs',
  'scripts/terraform-graph.mjs',
  'tests/unit/frontend-hosting.test.mjs',
  'docs/frontend-hosting.md',
  'services/catalogue/src/weather.ts',
  'apps/web/src/lib/weather.ts',
  'apps/web/src/components/WeatherPanel.tsx',
  'tests/unit/weather.test.mjs',
  'tests/unit/weather-client.test.mjs',
])
  assert(files[required], `Missing required source: ${required}`);
const destination = await projectOutput(
  root,
  outputArguments(process.argv.slice(2), '.local/exports'),
);
await mkdir(destination, { recursive: true });
const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
const output = path.join(destination, `eventsphere-source-${stamp}.zip`);
await writeFile(output, zipSync(files, { level: 6 }), { flag: 'wx' });
// Re-open the actual written archive and verify members and bytes, not only the
// candidate file list. A source-policy scan is not a guarantee of no secrets.
const extracted = unzipSync(new Uint8Array(await readFile(output)));
const members = Object.keys(extracted).sort();
assert.deepEqual(members, Object.keys(files).sort());
for (const member of members) {
  assert(sourcePathAllowed(member), `Forbidden archive member: ${member}`);
  assert.deepEqual(
    extracted[member],
    files[member],
    `Archive data mismatch: ${member}`,
  );
}
console.log(`Source ZIP: ${path.relative(root, output)}`);
console.log(
  `Verified ${members.length} members and their bytes; ${Math.round((await readFile(output)).length / 1024)} KiB`,
);
console.log(
  'Excludes docs/phases, .local, .git, nested dependencies/builds, private env/token/state/plan files and archives. Review source contents before public sharing.',
);
console.log(members.join('\n'));
