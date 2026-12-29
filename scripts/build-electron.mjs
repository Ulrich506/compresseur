// Regroupe le processus principal (ESM) et le preload (CommonJS, exigé par le bac à sable).
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

const outdir = 'electron/dist';
rmSync(outdir, { recursive: true, force: true });
const common = { bundle: true, platform: 'node', target: 'node22', external: ['electron'], logLevel: 'warning', legalComments: 'none' };
await Promise.all([
  build({ ...common, entryPoints: ['electron/main/main.ts'], format: 'esm', outfile: `${outdir}/main.mjs` }),
  build({ ...common, entryPoints: ['electron/preload/index.ts'], format: 'cjs', outfile: `${outdir}/preload.cjs` }),
]);
