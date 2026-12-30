/** Licence et intégrité dans l'application lancée. Clé et serveur créés pour le test. */
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { createLicence, createRevocations, describeKey } from '../../licence-server/documents.mjs';
import { answerDialog, goTo, launch, workspace } from './helpers.mjs';

const compress = (page, space, extra) =>
  page.evaluate((request) => window.projectArchive.startCompression(request), {
    sourcePaths: [space.at('sources')], format: 'zip', level: 'fast', archiveName: 'essai', destinationPath: space.at('sortie'),
    preserveStructure: true, includeHiddenFiles: true, ...extra,
  });

test('licence : fonction fermée, installation, révocation hors service, retrait', async (t) => {
  const space = workspace(t);
  const key = generateKeyPairSync('ed25519').privateKey;
  const { kid, publicKey } = describeKey(key);
  // Adresse sans serveur : la vérification échoue, comme lors d'une coupure du réseau.
  writeFileSync(space.at('produit.json'), JSON.stringify({
    downloadUrl: 'https://example.org/',
    licensing: { publicKeys: { [kid]: publicKey }, revocationUrl: 'https://127.0.0.1:9/v1/revocations', paidFeatures: ['create-7z'] },
  }));
  const env = { PROJECT_ARCHIVE_PRODUCT_CONFIG: space.at('produit.json') };
  let { app, page } = await launch(space, { env });

  assert.equal((await compress(page, space)).ok, true, 'le ZIP reste gratuit');
  const refused = await compress(page, space, { format: '7z', archiveName: 'reserve' });
  assert.equal(refused.error.code, 'LICENCE_REQUIRED');

  await goTo(page, 'Paramètres');
  const section = page.getByRole('region', { name: 'Licence' });
  await section.getByText('Version gratuite').waitFor();
  await section.getByText('Fonctions soumises à licence : création 7Z.').waitFor();

  writeFileSync(space.at('faux.key'), createLicence({ type: 'permanent', features: ['create-7z'] }, generateKeyPairSync('ed25519').privateKey).document);
  await answerDialog(app, [space.at('faux.key')]);
  await section.getByRole('button', { name: 'Installer une licence…' }).click();
  await page.getByText('Ce fichier n’est pas une licence authentique de RAUV SOCIETY.').waitFor();

  const licence = createLicence({ type: 'demo', durationHours: 24, features: ['create-7z'] }, key);
  writeFileSync(space.at('vraie.key'), licence.document);
  await answerDialog(app, [space.at('vraie.key')]);
  await section.getByRole('button', { name: 'Installer une licence…' }).click();
  await section.getByText('Licence de démonstration · Active').waitFor();
  assert.equal((await compress(page, space, { format: '7z', archiveName: 'ouvert' })).ok, true);

  await app.close();
  ({ app, page } = await launch(space, { env }));
  await goTo(page, 'Paramètres');
  const again = page.getByRole('region', { name: 'Licence' });
  await again.getByText('Licence de démonstration · Active').waitFor();
  await app.close();

  // La liste signée arrive : la licence est révoquée au lancement suivant.
  writeFileSync(space.at('profil/data/revocations.txt'), createRevocations([licence.id], key));
  ({ app, page } = await launch(space, { env }));
  await goTo(page, 'Paramètres');
  const last = page.getByRole('region', { name: 'Licence' });
  await last.getByText('Licence de démonstration · Révoquée').waitFor();
  assert.equal((await compress(page, space, { format: '7z', archiveName: 'revoque' })).error.code, 'LICENCE_REQUIRED');
  await last.getByRole('button', { name: 'Retirer' }).click();
  await last.getByRole('button', { name: 'Confirmer' }).click();
  await last.getByText('Version gratuite').waitFor();
});

test('configuration du dépôt : tout est gratuit, aucune licence demandée', async (t) => {
  const space = workspace(t);
  const { page } = await launch(space);
  await goTo(page, 'Paramètres');
  const section = page.getByRole('region', { name: 'Licence' });
  await section.getByText('Toutes les fonctions sont incluses gratuitement.').waitFor();
  assert.equal(await section.getByRole('button').count(), 0);
  assert.equal((await compress(page, space, { format: '7z', password: 'secret', archiveName: 'libre' })).ok, true);
});

test('moteur différent de son empreinte : refusé, signalé, journalisé, rien n’est effacé', async (t) => {
  const space = workspace(t);
  writeFileSync(space.at('integrity.json'), JSON.stringify({ engineSha256: '0'.repeat(64) }));
  const { app, page } = await launch(space, { env: { PROJECT_ARCHIVE_INTEGRITY: space.at('integrity.json') } });
  const info = await page.evaluate(() => window.projectArchive.getAppInfo());
  assert.match(info.value.engineError, /modifié ou endommagé/);
  await app.evaluate(({ shell }) => { shell.openExternal = async (url) => void globalThis.opened.push(url); });
  const alert = page.getByRole('alert').filter({ hasText: 'n’est pas utilisé' });
  await alert.getByRole('button', { name: 'Ouvrir la page officielle' }).click();
  assert.deepEqual(await app.evaluate(() => globalThis.opened), [JSON.parse(readFileSync('config/product.json', 'utf8')).downloadUrl]);
  const started = await compress(page, space);
  assert.equal(started.ok, true, 'la demande est acceptée, puis échoue avec un motif clair');
  await page.waitForFunction(async (id) => (await window.projectArchive.getJob(id)).value.status === 'error', started.value.id);
  const job = await page.evaluate((id) => window.projectArchive.getJob(id), started.value.id);
  assert.equal(job.value.error.code, 'ENGINE_ALTERED');
  assert.match(readFileSync(space.at('profil/logs/project-archive.log'), 'utf8'), /ERROR intégrité : empreinte du moteur/);
  assert.ok(existsSync(space.at('sources')));
});
