import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { zipSync, unzipSync } from 'fflate';

const service = process.argv[2];
if (
  ![
    'catalogue',
    'reservation',
    'ticketing',
    'publisher',
    'attendee-registration',
  ].includes(service)
)
  throw new Error(
    'Specify catalogue, reservation, ticketing, publisher or attendee-registration',
  );
const directory = new URL(
  `../${service === 'attendee-registration' ? 'support' : 'services'}/${service === 'publisher' ? 'reservation' : service}/dist/${service === 'publisher' ? 'publisher' : 'lambda'}/`,
  import.meta.url,
);
const handler = new Uint8Array(
  await readFile(new URL('handler.cjs', directory)),
);
const zip = zipSync(
  {
    'handler.cjs': [
      handler,
      { mtime: new Date(1980, 0, 1), os: 3, attrs: 0o100644 << 16 },
    ],
  },
  { level: 9 },
);
const members = unzipSync(zip);
if (
  Object.keys(members).join() !== 'handler.cjs' ||
  !Buffer.from(members['handler.cjs']).equals(handler)
)
  throw new Error('Lambda archive verification failed');
await writeFile(new URL('function.zip', directory), zip);
console.log(
  `${service}: function.zip contains only handler.cjs; sha256 ${createHash('sha256').update(zip).digest('hex')}`,
);
