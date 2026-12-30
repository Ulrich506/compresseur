/** Parcours complets dans l'application réelle, avec le moteur réel. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { answerDialog, goTo, launch, workspace } from './helpers.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function setDestination(page, value) {
  await page.getByRole('textbox', { name: 'Dossier de destination' }).fill(value);
}

test('compresser, inspecter, extraire, retrouver après redémarrage', async (t) => {
  const space = workspace(t);
  const { at } = space;
  mkdirSync(at('sources/projet/.git'), { recursive: true });
  mkdirSync(at('sources/projet/docs/vide'), { recursive: true });
  writeFileSync(at('sources/projet/.git/config'), '[core]');
  writeFileSync(at('sources/projet/docs/été.txt'), 'bonjour '.repeat(2000));
  writeFileSync(at('sources/projet/lisez-moi.md'), '# Projet');
  writeFileSync(at('sources/.caché'), 'x');
  let session = await launch(space);

  await t.test('sélection réelle : compteurs, doublons, retrait, vidage (UI-04, UI-05)', async () => {
    const { app, page } = session;
    assert.equal(await button(page, 'Lancer la compression').isDisabled(), true);
    await answerDialog(app, [at('sources/projet')]);
    await button(page, 'Ajouter un dossier').click();
    await page.getByText('1 élément(s) sélectionné(s)').waitFor();
    await page.getByText('3 fichier(s)', { exact: true }).waitFor();
    await page.getByText('Détectés dans la sélection : .git.').waitFor();
    await button(page, 'Ajouter un dossier').click();
    await page.getByText('Élément déjà sélectionné').waitFor();

    await answerDialog(app, [at('sources/.caché')]);
    await button(page, 'Ajouter des fichiers').click();
    await page.getByText('2 élément(s) sélectionné(s)').waitFor();
    await page.getByText('Fichier caché inclus').waitFor();
    await button(page, 'Retirer .caché').click();
    await page.getByText('1 élément(s) sélectionné(s)').waitFor();
    await button(page, 'Vider la sélection').click();
    await page.getByText('Déposez vos fichiers ou dossiers ici').waitFor();
    assert.equal(await page.getByText('élément(s) sélectionné(s)').count(), 0);
  });

  await t.test('nom de l’archive : suit l’élément déposé, respecte le nom saisi', async () => {
    const { app, page } = session;
    const name = page.getByLabel('Nom de l’archive');
    const named = (value) => page.waitForFunction((v) => document.querySelector('#archive-name-input').value === v, value);
    const add = async (label, file) => {
      await answerDialog(app, [at(file)]);
      await button(page, label).click();
    };
    await add('Ajouter un dossier', 'sources/projet');
    await named('projet');
    await add('Ajouter des fichiers', 'sources/.caché');
    await button(page, 'Retirer projet').click();
    await named('.caché');
    await button(page, 'Retirer .caché').click();
    await named('');
    await add('Ajouter un dossier', 'sources/projet/docs');
    await named('docs');

    await name.fill('Mon choix');
    await add('Ajouter un dossier', 'sources/projet');
    await page.getByText('2 élément(s) sélectionné(s)').waitFor();
    await button(page, 'Retirer docs').click();
    assert.equal(await name.inputValue(), 'Mon choix');
    await name.fill('');
    await name.blur();
    await named('projet');
    await button(page, 'Vider la sélection').click();
    await named('');
  });

  await t.test('configuration appliquée et progression jusqu’au résultat (UI-06, UI-09)', async () => {
    const { app, page } = session;
    await answerDialog(app, [at('sources/projet')]);
    await button(page, 'Ajouter un dossier').click();
    const name = page.getByLabel('Nom de l’archive');
    await page.waitForFunction(() => document.querySelector('#archive-name-input').value === 'projet');
    await name.fill('a/b');
    await page.getByText('Caractères interdits').waitFor();
    assert.equal(await button(page, 'Lancer la compression').isDisabled(), true);
    await name.fill('Sauvegarde été');
    await page.getByRole('button', { name: /^ZIP/ }).click();
    assert.equal(await page.getByRole('button', { name: /^RAR/ }).isDisabled(), true);
    await setDestination(page, at('sortie'));
    await button(page, 'Lancer la compression').click();
    await page.getByText('Compression terminée').waitFor();
    assert.deepEqual(readdirSync(at('sortie')), ['Sauvegarde été.zip']);
    const listing = execFileSync('unzip', ['-l', at('sortie/Sauvegarde été.zip')], { encoding: 'utf8' });
    assert.match(listing, /projet\/\.git\/config/);
    assert.match(listing, /projet\/docs\/vide\//);

    await button(page, 'Lancer la compression').click();
    await page.getByText(/existe déjà dans la destination/).waitFor();

    await goTo(page, 'Opérations');
    await page.getByRole('progressbar', { name: 'Progression de Sauvegarde été.zip' }).waitFor();
    await page.getByText('100%').waitFor();
    await button(page, 'Détails').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Contrôles d’intégrité réussis').waitFor();
    await dialog.getByText(at('sources/projet'), { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(), 0);
    await page.getByRole('main').getByRole('button', { name: 'Ouvrir le dossier', exact: true }).click();
    await assert.doesNotReject(async () => {
      for (let i = 0; i < 50 && (await app.evaluate(() => globalThis.opened.length)) === 0; i += 1) await page.waitForTimeout(50);
    });
    assert.deepEqual(await app.evaluate(() => globalThis.opened), [['reveal', at('sortie/Sauvegarde été.zip')]]);
  });

  await t.test('inspection réelle et extraction sélective (UI-07, UI-08)', async () => {
    const { app, page } = session;
    await goTo(page, 'Accueil');
    await page.getByRole('tab', { name: 'Décompresser' }).click();
    await answerDialog(app, [at('sortie/Sauvegarde été.zip')]);
    await button(page, 'Parcourir une archive').click();
    await page.getByText('4 / 4 élément(s) sélectionné(s)').waitFor();
    const box = (name) => page.getByRole('checkbox', { name: `Sélectionner ${name}`, exact: true });
    await box('.git').click();
    assert.equal(await box('projet').getAttribute('aria-checked'), 'mixed');
    await page.getByLabel('Filtrer dans l’archive').fill('lisez');
    assert.equal(await box('docs').count(), 0);
    await box('lisez-moi.md').click();
    await page.getByLabel('Filtrer dans l’archive').fill('');
    await page.getByText('2 / 4 élément(s) sélectionné(s)').waitFor();
    mkdirSync(at('extrait'));
    await setDestination(page, at('extrait'));
    await button(page, 'Extraire la sélection (2)').click();
    await page.getByText('Extraction terminée').waitFor();
    assert.deepEqual(readdirSync(at('extrait/projet')), ['docs']);
    assert.deepEqual(readdirSync(at('extrait/projet/docs')).sort(), ['vide', 'été.txt']);
    assert.equal(readFileSync(at('extrait/projet/docs/été.txt'), 'utf8'), 'bonjour '.repeat(2000));
  });

  await t.test('erreurs réelles affichées clairement', async () => {
    const { app, page } = session;
    writeFileSync(at('sortie/fausse.zip'), 'ceci n’est pas une archive');
    await answerDialog(app, [at('sortie/fausse.zip')]);
    await button(page, 'Parcourir une archive').click();
    await page.getByText('Impossible d’inspecter l’archive').waitFor();
  });

  await t.test('paramètres et historique survivent au redémarrage (UI-10, UI-11)', async () => {
    let { page, app, errors } = session;
    await goTo(page, 'Paramètres');
    await page.getByRole('button', { name: 'Sombre', exact: true }).click();
    await page.getByLabel('Opérations simultanées maximales').selectOption('3');
    await page.getByLabel('Volume décompressé').fill('0');
    await page.getByLabel('Volume décompressé').press('Enter');
    assert.equal(await page.getByLabel('Volume décompressé').inputValue(), '1024');
    await page.getByText(/^Project Archive 1\.0\.0/).waitFor();
    assert.deepEqual(errors, []);
    await app.close();

    session = await launch(space);
    ({ page, app, errors } = session);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true);
    await goTo(page, 'Paramètres');
    assert.equal(await page.getByLabel('Opérations simultanées maximales').inputValue(), '3');
    await goTo(page, 'Historique');
    const rows = page.locator('tbody tr');
    assert.equal(await rows.count(), 2);
    await page.getByRole('button', { name: 'Nom', exact: true }).click();
    await page.getByLabel('Filtrer par type').selectOption('extract');
    assert.equal(await rows.count(), 1);
    await button(page, 'Réinitialiser les filtres').click();
    await page.getByRole('button', { name: /^Supprimer l’entrée/ }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
    await button(page, 'Vider l’historique').click();
    await button(page, 'Oui, vider').click();
    await page.getByText('Aucun historique disponible').waitFor();
    assert.ok(existsSync(at('sortie/Sauvegarde été.zip')), 'l’archive reste sur le disque');
    assert.deepEqual(errors, []);
  });
});

test('glisser-déposer natif (UI-04)', async (t) => {
  const space = workspace(t);
  const { at } = space;
  writeFileSync(at('sources/un.txt'), 'un');
  mkdirSync(at('sources/dossier'));
  writeFileSync(at('sources/dossier/deux.txt'), 'deux');
  const { page } = await launch(space);
  const cdp = await page.context().newCDPSession(page);
  const box = await page.getByText('Déposez vos fichiers ou dossiers ici').boundingBox();
  const drop = async (files) => {
    const event = { x: box.x + 5, y: box.y + 5, data: { items: [], files, dragOperationsMask: 1 } };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...event });
  };
  await drop([at('sources/un.txt'), at('sources/dossier')]);
  await page.getByText('2 élément(s) sélectionné(s)').waitFor();
  await page.getByText('Dossier · 1 fichier(s) · 0 sous-dossier(s)').waitFor();
  await page.getByRole('tab', { name: 'Décompresser' }).click();
  await drop([at('sources/un.txt'), at('sources/dossier')]);
  await page.getByText('Une seule archive à la fois').waitFor();
});

test('archive chiffrée : mot de passe demandé, jamais conservé', async (t) => {
  const space = workspace(t);
  const { at } = space;
  writeFileSync(at('sources/secret.txt'), 'confidentiel');
  const { app, page } = await launch(space);
  await answerDialog(app, [at('sources/secret.txt')]);
  await button(page, 'Ajouter des fichiers').click();
  await page.getByRole('button', { name: /^7Z/ }).click();
  await page.getByLabel('Mot de passe (facultatif)').fill('Tr0ub4dor');
  await setDestination(page, at('sortie'));
  await button(page, 'Lancer la compression').click();
  await page.getByText('Compression terminée').waitFor();

  await page.getByRole('tab', { name: 'Décompresser' }).click();
  await answerDialog(app, [at('sortie/secret.txt.7z')]);
  await button(page, 'Parcourir une archive').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Mot de passe', { exact: true }).fill('faux');
  await dialog.getByRole('button', { name: 'Ouvrir' }).click();
  await dialog.getByText('Ce mot de passe est incorrect').waitFor();
  await dialog.getByLabel('Mot de passe', { exact: true }).fill('Tr0ub4dor');
  await dialog.getByRole('button', { name: 'Ouvrir' }).click();
  await page.getByText('1 / 1 élément(s) sélectionné(s)').waitFor();
  mkdirSync(at('extrait'));
  await setDestination(page, at('extrait'));
  await button(page, 'Lancer l’extraction').click();
  await page.getByText('Extraction terminée').waitFor();
  assert.equal(readFileSync(at('extrait/secret.txt'), 'utf8'), 'confidentiel');
  await app.close();
  const leak = execFileSync('sh', ['-c', 'grep -rlaF Tr0ub4dor "$1" || true', 'sh', at('profil')], { encoding: 'utf8' });
  assert.equal(leak, '', 'SEC-04 : aucun secret sur le disque');
});
