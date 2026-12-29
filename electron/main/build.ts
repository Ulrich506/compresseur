/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Build script for Electron main process.
 * Compile TypeScript to JavaScript for Electron.
 */

import { build } from 'esbuild';
import { join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = join(fileURLToPath(import.meta.url), '..');

await build({
  entryPoints: [join(__dirname, 'main.ts')],
  outfile: join(__dirname, 'main.js'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  external: ['electron'],
  sourcemap: true,
  minify: false,
});

console.log('Main process built successfully');