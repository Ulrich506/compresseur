/** File d'attente, annulation, fermeture et arrêt brutal dans l'application réelle. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { goTo, launch, workspace } from './helpers.mjs';

/** Fichier creux : long à compresser, presque rien sur le disque. */
function sparse(at, name, size = '8G') {
  execFileSync('truncate', ['-s', size, at('sources', name)]);
  return at('sources', name);
}

const start = (page, source, name, destination) =>
  page.evaluate(
    async (request) => {
      const result = await window.projectArchive.startCompression(request);
      if (!result.ok) throw new Error(result.error.message);
      return result.value.id;
    },
    { sourcePaths: [source], archiveName: name, format: 'tar.gz', level: 'maximum', destinationPath: destination, preserveStructure: true, includeHiddenFiles: true }
  );

const statuses = (page) =>
  page.evaluate(async () => {
    const { value } = await window.projectArchive.getJobs();
    return Object.fromEntries(value.map((job) => [job.name, job.status]));
  });

const progressing = (page) =>
  page.waitForFunction(async () => (await window.projectArchive.getJobs()).value.some((job) => job.processedBytes > 0));

test('file d’attente, annulation et fermeture confirmée (BE-07, BE-08)', async (t) => {
  const space = workspace(t);
  const { at } = space;
  const source = sparse(at, 'creux.bin');
  const { app, page } = await launch(space);
  await start(page, source, 'premier', at('sortie'));
  await start(page, source, 'second', at('sortie'));
  await progressing(page);
  assert.equal((await statuses(page))['second.tar.gz'], 'pending');
  await page.getByText('2 opérations actives').click();
  // Une tâche en file n'est pas comptée comme « en cours ».
  await page.getByText('En cours · 1 en attente').waitFor();
  await page.getByText('En file d’attente : aucun traitement n’a encore commencé').waitFor();

  await page.getByRole('button', { name: 'Annuler', exact: true }).last().click();
  await page.getByText('Annulée', { exact: true }).waitFor();
  await page.waitForFunction(async () =>
    (await window.projectArchive.getJobs()).value.some((job) => job.status === 'processing'));
  assert.equal(readdirSync(at('sortie')).filter((name) => !name.startsWith('.')).length, 0, 'aucun partiel visible');

  // Première fermeture : revenir à l'application ; seconde : annuler et quitter.
  await app.evaluate(({ dialog, app: electron }) => {
    globalThis.asked = [];
    dialog.showMessageBox = async (_window, options) => {
      globalThis.asked.push(options.buttons.length);
      return { response: 0 };
    };
    electron.quit();
  });
  await page.waitForTimeout(500);
  assert.deepEqual(await app.evaluate(() => globalThis.asked), [3]);
  assert.ok(Object.values(await statuses(page)).includes('processing'), 'l’opération continue');
  const closed = app.waitForEvent('close');
  await app.evaluate(({ dialog, app: electron }) => {
    dialog.showMessageBox = async () => ({ response: 2 });
    electron.quit();
  });
  await closed;
  assert.deepEqual(readdirSync(at('sortie')), [], 'aucun reste après annulation');
  assert.ok(existsSync(source));
});

test('attendre la fin puis quitter', async (t) => {
  const space = workspace(t);
  const { at } = space;
  const { app, page } = await launch(space);
  await start(page, sparse(at, 'court.bin', '600M'), 'court', at('sortie'));
  const closed = app.waitForEvent('close');
  await app.evaluate(({ dialog, app: electron }) => {
    dialog.showMessageBox = async () => ({ response: 1 });
    electron.quit();
  });
  await closed;
  assert.deepEqual(readdirSync(at('sortie')), ['court.tar.gz']);
});

test('arrêt brutal : reprise d’un état cohérent (FS-04)', async (t) => {
  const space = workspace(t);
  const { at } = space;
  const source = sparse(at, 'creux.bin');
  writeFileSync(at('sortie/.project-archive-perso.partial'), 'à l’utilisateur');
  const first = await launch(space);
  await start(first.page, source, 'coupé', at('sortie'));
  await progressing(first.page);
  const worker = first.app.process();
  // Le moteur est tué en même temps que l'application : personne ne nettoie.
  const children = execFileSync('ps', ['-o', 'pid=,args=', '--ppid', String(worker.pid)], { encoding: 'utf8' })
    .split('\n').filter((line) => line.includes('archive-worker')).map((line) => Number(line.trim().split(/\s+/)[0]));
  assert.ok(children.length >= 1);
  for (const pid of [worker.pid, ...children]) process.kill(pid, 'SIGKILL');
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(readdirSync(at('sortie')).length, 2, 'un partiel caché subsiste après l’arrêt brutal');

  const { page } = await launch(space);
  assert.deepEqual(readdirSync(at('sortie')), ['.project-archive-perso.partial'], 'seul le partiel du job est effacé');
  await goTo(page, 'Historique');
  await page.getByRole('cell', { name: 'Interrompue' }).waitFor();
  await page.getByRole('button', { name: /^Détails de/ }).click();
  await page.getByText(/Opération interrompue par la fermeture/).waitFor();
});
