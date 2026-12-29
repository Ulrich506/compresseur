// Développement : Vite avec rechargement à chaud, puis Electron.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const run = (script) =>
  new Promise((resolve, reject) => {
    spawn(process.execPath, [script, '--debug'], { stdio: 'inherit' }).on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${script} a échoué`))
    );
  });
await run('scripts/build-electron.mjs');
if (!existsSync('electron/resources/binaries')) await run('scripts/build-worker.mjs');

const server = await createServer({ server: { host: '127.0.0.1' } });
await server.listen();
const electron = createRequire(import.meta.url)('electron');
const child = spawn(electron, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, PROJECT_ARCHIVE_DEV_URL: server.resolvedUrls.local[0] },
});
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
