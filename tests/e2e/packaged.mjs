/**
 * Contrôle d'une application empaquetée (DIST-01).
 * Usage : node tests/e2e/packaged.mjs <exécutable> [arguments…]
 * Les fusibles du paquet interdisent l'inspection Node : le test passe par le
 * protocole DevTools de la page, et donc par la seule API du preload.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [executable, ...extra] = process.argv.slice(2);
if (!executable) throw new Error('Usage : node tests/e2e/packaged.mjs <exécutable>');
const root = mkdtempSync(path.join(os.tmpdir(), 'pa-paquet-'));
const at = (...parts) => path.join(root, ...parts);
for (const name of ['profil', 'tmp', 'sources/projet/.git', 'sources/projet/vide', 'sortie']) mkdirSync(at(name), { recursive: true });
writeFileSync(at('sources/projet/.git/config'), '[core]');
writeFileSync(at('sources/projet/été.txt'), 'bonjour '.repeat(5000));

async function start() {
  const headless = process.platform === 'linux' ? ['--ozone-platform=headless', '--disable-gpu'] : [];
  const child = spawn(path.resolve(executable), [...extra, ...headless, `--user-data-dir=${at('profil')}`, '--remote-debugging-port=0'], {
    env: { ...process.env, TMPDIR: at('tmp') },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let log = '';
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Démarrage trop long.\n${log}`)), 60_000);
    child.stderr.on('data', (chunk) => {
      log += chunk;
      const found = /DevTools listening on (ws:\S+)/.exec(log);
      if (found) { clearTimeout(timer); resolve(found[1]); }
    });
    child.on('exit', (code) => reject(new Error(`Arrêt au démarrage (${code}).\n${log}`)));
  });
  const browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.getByRole('navigation').waitFor();
  const stop = async () => {
    const closed = child.exitCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve));
    await page.close().catch(() => {});
    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
    await closed;
    clearTimeout(timer);
    await browser.close().catch(() => {});
    assert.equal(child.signalCode, null, 'l’application doit se fermer d’elle-même');
  };
  return { page, stop, child };
}

const unwrap = (result) => (assert.ok(result.ok, JSON.stringify(result.error)), result.value);
async function runJob(page, method, request) {
  let job = unwrap(await page.evaluate(([name, value]) => window.projectArchive[name](value), [method, request]));
  while (!['completed', 'error', 'cancelled'].includes(job.status)) {
    await page.waitForTimeout(50);
    job = unwrap(await page.evaluate((id) => window.projectArchive.getJob(id), job.id));
  }
  assert.equal(job.status, 'completed', JSON.stringify(job.error));
  assert.equal(job.progress, 100);
  return job;
}

try {
  let session = await start();
  const info = unwrap(await session.page.evaluate(() => window.projectArchive.getAppInfo()));
  console.log('ok - démarrage', JSON.stringify(info));
  // Par position : la langue dépend du système.
  const spaces = session.page.getByRole('navigation').getByRole('button');
  assert.equal(await spaces.count(), 4);
  for (const index of [1, 2, 3, 0]) await spaces.nth(index).click();
  console.log('ok - quatre espaces');
  for (const format of ['zip', 'tar.zst', 'tar.gz', '7z']) {
    const made = await runJob(session.page, 'startCompression', {
      sourcePaths: [at('sources/projet')], format, level: 'balanced', archiveName: 'essai', destinationPath: at('sortie'),
      preserveStructure: true, includeHiddenFiles: true,
    });
    const seen = unwrap(await session.page.evaluate((file) => window.projectArchive.inspectArchive(file), made.outputPath));
    assert.equal(seen.fileCount, 2);
    const target = at(`extrait-${format}`);
    mkdirSync(target);
    await runJob(session.page, 'startExtraction', {
      archivePath: made.outputPath, format, selectedEntries: null, expectedBytes: seen.uncompressedBytes, expectedEntries: 4,
      destinationPath: target, conflictPolicy: 'rename',
    });
    for (const file of ['projet/.git/config', 'projet/été.txt']) {
      assert.deepEqual(readFileSync(path.join(target, file)), readFileSync(at('sources', file)));
    }
    assert.deepEqual(readdirSync(path.join(target, 'projet/vide')), []);
    console.log(`ok - ${format} : création, inspection, extraction identique`);
  }
  await session.stop();
  session = await start();
  const history = unwrap(await session.page.evaluate(() => window.projectArchive.getHistory()));
  assert.equal(history.length, 8);
  await session.stop();
  console.log('ok - historique conservé après redémarrage, fermeture normale');
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
