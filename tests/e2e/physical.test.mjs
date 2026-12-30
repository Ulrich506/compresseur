/**
 * Preuves physiques : tout part des boutons de l'interface, puis le disque est
 * contrôlé avec des outils extérieurs à l'application.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { answerDialog, goTo, launch, workspace } from './helpers.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const card = (page, name) => page.getByRole('article').filter({ hasText: name });

/** Empreinte SHA-256 de chaque fichier, par chemin relatif. */
function hashes(root) {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort()
      .map((file) => [path.relative(root, file), createHash('sha256').update(readFileSync(file)).digest('hex')])
  );
}

/** Processus moteurs enfants de l'application. */
const engines = (app) =>
  execFileSync('ps', ['-o', 'pid=,args=', '--ppid', String(app.process().pid)], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.includes('archive-worker') && !line.includes('--service'))
    .map((line) => Number(line.trim().split(/\s+/)[0]));

for (const { label, extension, mio, list } of [
  { label: 'ZIP', extension: 'zip', mio: 48, list: (file) => execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }) },
  { label: 'TAR.ZST', extension: 'tar.zst', mio: 384, list: (file) => execFileSync('tar', ['--zstd', '-tf', file], { encoding: 'utf8' }) },
]) {
  test(`${label} : compression, contenu, extraction et SHA-256`, async (t) => {
    const space = workspace(t);
    const { at } = space;
    mkdirSync(at('sources/dossier/sous dossier'), { recursive: true });
    writeFileSync(at('sources/dossier/texte.txt'), 'Bonjour à tous\n'.repeat(50_000));
    writeFileSync(at('sources/dossier/.cache'), 'visible');
    writeFileSync(at('sources/dossier/vide.dat'), '');
    writeFileSync(at('sources/dossier/sous dossier/aléa.bin'), randomBytes(mio * 1024 * 1024));
    const before = hashes(at('sources'));
    const { app, page, errors } = await launch(space);

    // Tout ce que l'interface affiche pendant l'opération est relevé.
    await page.evaluate(() => {
      window.seen = [];
      window.projectArchive.subscribeToJobEvents((job) => window.seen.push(job));
    });
    await answerDialog(app, [at('sources/dossier')]);
    await button(page, 'Ajouter un dossier').click();
    await page.getByText('1 élément(s) sélectionné(s)').waitFor();
    await page.getByRole('button', { name: new RegExp(`^${label.replace('.', '\\.')}`) }).click();
    await page.getByRole('textbox', { name: 'Dossier de destination' }).fill(at('sortie'));
    await button(page, 'Lancer la compression').click();
    await goTo(page, 'Opérations');
    await card(page, `dossier.${extension}`).getByText('Terminée', { exact: true }).waitFor();

    const archive = at(`sortie/dossier.${extension}`);
    assert.ok(statSync(archive).size > mio * 1024 * 1024);
    const names = list(archive);
    for (const name of Object.keys(before)) assert.ok(names.includes(name) || /[^\x20-\x7e]/.test(name), name);

    // Mesures du moteur : croissantes, bornées, 100 % seulement à la fin.
    const seen = await page.evaluate(() => window.seen);
    const statuses = [...new Set(seen.map((job) => job.status))];
    assert.deepEqual(statuses, ['pending', 'starting', 'analyzing', 'processing', 'verifying', 'completed']);
    const processing = seen.filter((job) => job.status === 'processing');
    const volumes = processing.map((job) => job.processedBytes);
    // Le moteur mesure toutes les 120 ms : une machine rapide en donne moins.
    const duration = processing.at(-1).elapsedMs - processing[0].elapsedMs;
    const expected = Math.min(3, Math.floor(duration / 300));
    assert.ok(new Set(volumes).size >= expected, `mesures en ${duration} ms : ${volumes}`);
    assert.deepEqual(volumes, [...volumes].sort((a, b) => a - b));
    // Le débit n'est donné qu'après 400 ms de mesure.
    if (duration >= 600) assert.ok(seen.some((job) => job.speedBytesPerSec > 0));
    assert.ok(seen.every((job) => (job.progress === 100) === (job.status === 'completed')));
    await page.getByRole('button', { name: 'Terminées (1)' }).waitFor();

    await goTo(page, 'Accueil');
    await page.getByRole('tab', { name: 'Décompresser' }).click();
    await answerDialog(app, [archive]);
    await button(page, 'Parcourir une archive').click();
    await page.getByText('4 / 4 élément(s) sélectionné(s)').waitFor();
    mkdirSync(at('extrait'));
    await page.getByRole('textbox', { name: 'Dossier de destination' }).fill(at('extrait'));
    await button(page, 'Lancer l’extraction').click();
    await page.getByText('Extraction terminée').waitFor();
    assert.deepEqual(hashes(at('extrait')), before, 'extraits identiques aux originaux');
    assert.deepEqual(hashes(at('sources')), before, 'originaux intacts');
    for (const [name, hash] of Object.entries(before)) t.diagnostic(`SHA-256 identique : ${hash}  ${name}`);
    assert.deepEqual(errors, []);
  });
}

test('annulation : le processus moteur s’arrête et ne laisse rien', async (t) => {
  const space = workspace(t);
  const { at } = space;
  execFileSync('truncate', ['-s', '20G', at('sources/long.bin')]);
  const { app, page } = await launch(space);
  await answerDialog(app, [at('sources/long.bin')]);
  await button(page, 'Ajouter des fichiers').click();
  await page.getByText('1 élément(s) sélectionné(s)').waitFor();
  await page.getByRole('button', { name: /^ZIP/ }).click();
  await page.getByRole('textbox', { name: 'Dossier de destination' }).fill(at('sortie'));
  await button(page, 'Lancer la compression').click();
  await goTo(page, 'Opérations');
  const row = page.getByRole('article');
  await row.getByText('En cours', { exact: true }).waitFor();
  await page.waitForFunction(() => Number(document.querySelector('progress')?.value) >= 1);

  const [pid] = engines(app);
  assert.ok(pid, 'un moteur travaille');
  // Le noyau confirme que ce processus lit réellement la source.
  const read = () => Number(/rchar: (\d+)/.exec(readFileSync(`/proc/${pid}/io`, 'utf8'))[1]);
  const first = read();
  await page.waitForTimeout(400);
  assert.ok(read() > first, 'le moteur lit la source');
  assert.equal(readdirSync(at('sortie')).length, 1, 'un fichier partiel est en cours d’écriture');

  const asked = Date.now();
  await row.getByRole('button', { name: 'Annuler' }).click();
  await row.getByText('Annulée', { exact: true }).waitFor();
  const delay = Date.now() - asked;
  assert.ok(!existsSync(`/proc/${pid}`), 'le processus a disparu');
  assert.deepEqual(engines(app), []);
  assert.deepEqual(readdirSync(at('sortie')), []);
  assert.ok(delay < 3000, `${delay} ms`);
  t.diagnostic(`moteur ${pid} arrêté ${delay} ms après le clic`);
});
