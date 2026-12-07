import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildFrontend } from './frontend-publish.mjs';
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const result = await buildFrontend(
  root,
  {
    ...process.env,
    VITE_PRIVATE_SENTINEL: 'EVENTSPHERE_UNSAFE_AMBIENT_SENTINEL',
  },
  {
    frontend_origin: 'https://dsyntheticoffline.cloudfront.net',
    region: 'ap-south-1',
    pool_id: 'ap-south-1_OfflineOnly',
    client_id: 'offlinepublicclient123',
    cognito_domain:
      'https://eventsphere-offline.auth.ap-south-1.amazoncognito.com',
  },
);
let hostedOriginFound = false;
for (const row of result.files) {
  const text = await readFile(
    path.join(root, 'apps/web/dist', row.key),
    'utf8',
  );
  assert(
    !text.includes('EVENTSPHERE_UNSAFE_AMBIENT_SENTINEL'),
    'Ambient public setting leaked',
  );
  if (row.key.endsWith('.js')) {
    hostedOriginFound ||= text.includes(
      'https://dsyntheticoffline.cloudfront.net',
    );
    assert(!text.includes('http://127.0.0.1:3001'));
    assert(
      !/AWS_ACCESS_KEY_ID|AdminAddUserToGroup/.test(text),
      'Operator/Node credential code in browser bundle',
    );
  }
}
assert(
  hostedOriginFound,
  'Synthetic hosted origin missing from application bundle',
);
console.log(
  JSON.stringify(
    {
      syntheticOfflineOnly: true,
      publicInputSha256: result.publicInputSha256,
      files: result.files,
      totalBytes: result.files.reduce((sum, row) => sum + row.size, 0),
    },
    null,
    2,
  ),
);
