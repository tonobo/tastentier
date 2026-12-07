// Bundles the server into dist/server/index.js (and the user CLI into dist/server/cli.js) and ships the SQL migrations next to it.
// npm dependencies stay external: the runtime image needs `npm ci --omit=dev`
// (the Agent SDK brings a native Claude binary as an optional dependency).
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist/server', { recursive: true, force: true });
await mkdir('dist/server', { recursive: true });
await build({
  entryPoints: ['src/server/index.ts', 'src/server/cli.ts'],
  outdir: 'dist/server',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
});
await cp('src/server/migrations', 'dist/server/migrations', { recursive: true });
