import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';

await mkdir('dist/lambda', { recursive: true });
await mkdir('dist/publisher', { recursive: true });
const options = {
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  legalComments: 'none',
  metafile: true,
};
const lambda = await build({
  ...options,
  entryPoints: ['src/handler.ts'],
  outfile: 'dist/lambda/handler.cjs',
});
const publisher = await build({
  ...options,
  entryPoints: ['src/publisher-handler.ts'],
  outfile: 'dist/publisher/handler.cjs',
});
await writeFile(
  'dist/publisher/meta.json',
  JSON.stringify(publisher.metafile, null, 2),
);
await writeFile(
  'dist/lambda/meta.json',
  JSON.stringify(lambda.metafile, null, 2),
);
await build({
  ...options,
  metafile: false,
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.cjs',
});
console.log('reservation: built dist/lambda/handler.cjs and dist/server.cjs');
await build({
  ...options,
  metafile: false,
  entryPoints: ['src/seed-cli.ts'],
  outfile: 'dist/seed.cjs',
});
await build({
  ...options,
  metafile: false,
  entryPoints: ['src/publication-cli.ts'],
  outfile: 'dist/publication.cjs',
});
