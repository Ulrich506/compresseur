/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Build script for Electron preload script.
 * Compile TypeScript to JavaScript for Electron.
 */

import { build } from 'esbuild';
import { join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = join(fileURLToPath(import.meta.url), '..');

await build({
  entryPoints: [join(__dirname, 'index.ts')],
  outfile: join(__dirname, 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['electron'],
  sourcemap: true,
  minify: false,
});

console.log('Preload script built successfully');