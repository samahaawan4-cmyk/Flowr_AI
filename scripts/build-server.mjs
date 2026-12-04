import {build} from 'esbuild';

await build({
  entryPoints: ['server.ts'],
  outfile: 'server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
});
console.log('Built server.mjs');
