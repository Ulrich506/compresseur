// Développement : Vite avec rechargement à chaud, puis Electron.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startDevServer } from './dev-server.mjs';

const run = (script) =>
  new Promise((resolve, reject) => {
    spawn(process.execPath, [script, '--debug'], { stdio: 'inherit' }).on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${script} a échoué`))
    );
  });
await run('scripts/build-electron.mjs');
const worker = process.platform === 'win32' ? 'archive-worker.exe' : 'archive-worker';
if (!existsSync(`electron/resources/binaries/${process.platform}/${worker}`)) await run('scripts/build-worker.mjs');

const { server, url } = await startDevServer();
const electron = createRequire(import.meta.url)('electron');
const child = spawn(electron, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, PROJECT_ARCHIVE_DEV_URL: url },
});
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
