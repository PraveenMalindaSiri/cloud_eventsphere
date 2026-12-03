import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
await mkdir('dist/lambda', { recursive: true });
const result = await build({
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  legalComments: 'none',
  metafile: true,
  entryPoints: ['src/handler.ts'],
  outfile: 'dist/lambda/handler.cjs',
});
await writeFile(
  'dist/lambda/meta.json',
  JSON.stringify(result.metafile, null, 2),
);
console.log(
  'attendee-registration: built independent Cognito support artifact',
);
