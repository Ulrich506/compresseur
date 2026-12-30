/** Français, anglais et malagasy sur tous les écrans, sans texte oublié ni débordement. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';
import { PROJECT, launch, workspace } from './helpers.mjs';

// Le catalogue est en TypeScript : il est compilé en mémoire.
const compiled = await build({ entryPoints: [`${PROJECT}/shared/locales/ui.ts`], bundle: true, format: 'esm', write: false });
const { UI } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);

const COLUMN = { fr: -1, en: 0, mg: 1 };
const text = (language, key) => (language === 'fr' ? key : UI[key][COLUMN[language]]);

/** Textes propres à une autre langue, sans valeur à insérer. */
function foreign(language) {
  const own = new Set(Object.keys(UI).map((key) => text(language, key).trim()));
  const others = Object.keys(UI).flatMap((key) => Object.keys(COLUMN).filter((l) => l !== language).map((l) => text(l, key).trim()));
  return others.filter((value) => value.length > 2 && !/\{\d\}/.test(value) && !own.has(value));
}

const visibleTexts = () => {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (walker.currentNode.parentElement.checkVisibility()) found.push(walker.currentNode.textContent.trim());
  for (const element of document.querySelectorAll('[aria-label], [placeholder], [title]')) {
    if (!element.checkVisibility()) continue;
    for (const name of ['aria-label', 'placeholder', 'title']) if (element.getAttribute(name)) found.push(element.getAttribute(name).trim());
  }
  return found;
};

test('langues de l’interface', async (t) => {
  const space = workspace(t);
  mkdirSync(space.at('sources/dossier'));
  writeFileSync(space.at('sources/dossier/a.txt'), 'x'.repeat(5000));
  let { app, page, errors } = await launch(space, { env: { LANGUAGE: 'en' } });
  page.setDefaultTimeout(8000);

  await t.test('langue du système au premier lancement', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  });

  // Une réussite et un échec réels : leurs messages viennent du moteur.
  const run = (name, sourcePath) =>
    page.evaluate(
      ([archiveName, source, destinationPath]) =>
        window.projectArchive.startCompression({
          sourcePaths: [source], format: 'zip', level: 'fast', archiveName, destinationPath, preserveStructure: true, includeHiddenFiles: true,
        }),
      [name, sourcePath, space.at('sortie')]
    );
  assert.equal((await run('ok', space.at('sources/dossier'))).ok, true);
  const refused = await run('ok', space.at('absent'));
  assert.equal(refused.ok, false);
  await page.waitForFunction(async () => (await window.projectArchive.getHistory()).value.length === 1);

  const spaces = () => page.getByRole('navigation').getByRole('button');
  const choose = async (language) => {
    await spaces().nth(3).click();
    await page.locator('#language-select').selectOption(language);
    await page.waitForFunction((l) => document.documentElement.lang === l, language);
  };

  for (const language of ['fr', 'mg', 'en']) {
    await t.test(`${language} : écrans complets`, async () => {
      await choose(language);
      const strangers = new Set(foreign(language));
      const check = async (screen) => {
        const left = (await page.evaluate(visibleTexts)).filter((value) => strangers.has(value));
        // « Français », « English » et « Malagasy » gardent leur propre nom.
        assert.deepEqual(left, [], screen);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, screen);
        const clipped = await page.evaluate(() =>
          [...document.querySelectorAll('main button, nav button, main select')]
            .filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.textContent.slice(0, 60))
        );
        assert.deepEqual(clipped, [], `${screen} : boutons tronqués`);
      };
      for (const width of [1040, 1360]) {
        await page.setViewportSize({ width, height: 820 });
        for (const [index, title] of ['Accueil', 'Opérations', 'Historique', 'Paramètres'].entries()) {
          await spaces().nth(index).click();
          await page.getByRole('heading', { level: 1, name: text(language, title), exact: true }).waitFor();
          await check(`${language} ${title} ${width}`);
        }
      }
      await spaces().nth(0).click();
      await page.getByRole('tab').nth(1).click();
      await check(`${language} extraction`);
      await page.getByRole('tab').nth(0).click();

      await spaces().nth(1).click();
      await page.getByRole('main').getByRole('button', { name: text(language, 'Détails'), exact: true }).first().click();
      await page.getByRole('dialog').getByText(text(language, 'Contrôles d’intégrité réussis')).waitFor();
      await check(`${language} détails`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: new RegExp(`^${text(language, 'À propos{0}').replace('{0}', '')} · v`) }).click();
      await page.getByRole('dialog').getByText('RAUV SOCIETY').first().waitFor();
      await check(`${language} à propos`);
      await page.keyboard.press('Escape');
    });

    await t.test(`${language} : dialogues natifs`, async () => {
      await app.evaluate(({ dialog }) => {
        dialog.showOpenDialog = async (...args) => ((globalThis.lastDialog = args.at(-1).title), { canceled: true, filePaths: [] });
      });
      await page.evaluate(() => window.projectArchive.selectFiles());
      assert.equal(await app.evaluate(() => globalThis.lastDialog), text(language, 'Ajouter des fichiers'));
    });
  }

  await t.test('langue conservée après redémarrage', async () => {
    await choose('mg');
    await app.close();
    ({ app, page } = await launch(space, { env: { LANGUAGE: 'fr' } }));
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'mg');
    await page.getByRole('heading', { level: 1, name: 'Fandraisana' }).waitFor();
  });
  assert.deepEqual(errors, []);
});
