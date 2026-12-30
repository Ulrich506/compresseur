/** Dimensions de référence (5.2, UI-01 à UI-03), affichage réduit et accessibilité (5.12). */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { answerDialog, goTo, launch, workspace } from './helpers.mjs';

const SPACES = ['Accueil', 'Opérations', 'Historique', 'Paramètres'];

test('mise en page et accessibilité', async (t) => {
  const space = workspace(t);
  writeFileSync(space.at('sources/un nom de fichier assez long pour gêner la mise en page.pdf'), 'x');
  const { app, page, errors } = await launch(space);
  const measure = () =>
    page.evaluate(() => {
      const box = (element) => element?.getBoundingClientRect();
      const aside = box([...document.querySelectorAll('aside')].find((e) => e.querySelector('nav')));
      return {
        sidebar: aside?.width ?? 0,
        header: box(document.querySelector('header')).height,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });

  const show = (name) => page.getByRole('tab', { name, exact: true }).click();
  /** Repères de la page affichée : dépôt, panneau et bouton de lancement. */
  const split = async (mode, launchName) => {
    await show(mode);
    return page.evaluate((label) => {
      const grid = [...document.querySelectorAll('main .grid')].find((e) => e.querySelector(':scope > aside'));
      const box = (e) => { const { x, y, width, bottom } = e.getBoundingClientRect(); return { x, y, width, bottom }; };
      const panel = grid.querySelector(':scope > aside');
      const button = [...panel.querySelectorAll('button')].find((e) => e.textContent.trim() === label);
      return { drop: box(grid.firstElementChild.firstElementChild), panel: box(panel), launchInPanel: Boolean(button), overflowY: getComputedStyle(panel).overflowY, title: panel.querySelector('h2').textContent };
    }, launchName);
  };

  await t.test('Compresser et Décompresser : même disposition, panneau à droite', async () => {
    for (const [width, height] of [[1440, 900], [1360, 860], [1280, 800], [1040, 680]]) {
      await page.setViewportSize({ width, height });
      const compress = await split('Compresser', 'Lancer la compression');
      const extract = await split('Décompresser', 'Lancer l’extraction');
      for (const seen of [compress, extract]) {
        const where = `${width} px, ${seen.title}`;
        assert.ok(seen.panel.x >= seen.drop.x + seen.drop.width, `${where} : panneau à droite`);
        assert.equal(seen.panel.y, seen.drop.y, `${where} : hauts alignés`);
        assert.ok(seen.panel.bottom <= height, `${where} : panneau entièrement visible (${seen.panel.bottom})`);
        assert.equal(seen.overflowY, 'auto', `${where} : défilement propre`);
        assert.ok(seen.launchInPanel, where);
      }
      for (const key of ['x', 'y', 'width']) {
        assert.equal(compress.panel[key], extract.panel[key]);
        assert.equal(compress.drop[key], extract.drop[key]);
      }
      t.diagnostic(`${width} px : dépôt x=${compress.drop.x} l=${compress.drop.width} ; panneau x=${compress.panel.x} l=${compress.panel.width}`);
      assert.equal((await measure()).overflow, 0);
    }
  });

  await t.test('avec une sélection, rien ne déborde sous le panneau', async () => {
    await show('Compresser');
    await answerDialog(app, [space.at('sources/un nom de fichier assez long pour gêner la mise en page.pdf')]);
    await page.getByRole('button', { name: 'Ajouter des fichiers', exact: true }).click();
    await page.getByText('1 élément(s) sélectionné(s)').waitFor();
    for (const width of [1040, 1100, 1280, 1440, 700]) {
      await page.setViewportSize({ width, height: 800 });
      const outside = await page.evaluate(() => {
        const column = document.querySelector('main aside').parentElement.firstElementChild;
        const limit = column.getBoundingClientRect().right + 0.5;
        return [...column.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > limit).map((e) => e.textContent.trim().slice(0, 40));
      });
      assert.deepEqual(outside, [], `${width} px`);
    }
    await page.setViewportSize({ width: 1040, height: 680 });
  });

  await t.test('arborescence d’archive : le filtre reste utilisable dans la colonne', async () => {
    execFileSync('zip', ['-q', '-r', space.at('mise en page.zip'), '.'], { cwd: space.at('sources') });
    await show('Décompresser');
    await answerDialog(app, [space.at('mise en page.zip')]);
    await page.getByRole('button', { name: 'Parcourir une archive', exact: true }).click();
    const filter = page.getByLabel('Filtrer dans l’archive');
    await filter.waitFor();
    for (const width of [1040, 1100, 1280, 1360, 1440, 700]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok((await filter.boundingBox()).width >= 150, `${width} px`);
    }
    await page.setViewportSize({ width: 1040, height: 680 });
  });

  await t.test('défilement du panneau sans déplacer la zone de dépôt', async () => {
    await show('Compresser');
    const seen = await page.evaluate(() => {
      const panel = document.querySelector('main aside');
      const drop = panel.parentElement.firstElementChild;
      const before = drop.getBoundingClientRect().y;
      panel.scrollTop = panel.scrollHeight;
      const button = [...panel.querySelectorAll('button')].at(-1).getBoundingClientRect();
      return { scrolled: panel.scrollTop, moved: drop.getBoundingClientRect().y - before, visible: button.bottom <= panel.getBoundingClientRect().bottom };
    });
    assert.ok(seen.scrolled > 0);
    assert.equal(seen.moved, 0);
    assert.equal(seen.visible, true, 'le bouton de lancement est atteint');
  });

  await t.test('barre de 236 px, en-tête de 56 px, proportions 8/4', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const seen = await measure();
    assert.equal(seen.sidebar, 236);
    assert.equal(seen.header, 56);
    const { drop, panel } = await split('Compresser', 'Lancer la compression');
    // 8 colonnes et 7 gouttières contre 4 colonnes et 3 gouttières de 24 px.
    assert.ok(Math.abs(drop.width - (2 * panel.width + 24)) < 1);
  });

  await t.test('700 px : colonnes empilées et barre en tiroir', async () => {
    await page.setViewportSize({ width: 700, height: 680 });
    const seen = await measure();
    assert.equal(seen.sidebar, 0);
    assert.equal(seen.overflow, 0);
    const { drop, panel } = await split('Compresser', 'Lancer la compression');
    assert.ok(panel.y > drop.y);
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await t.test('commandes nommées, focus visible, animations réduites', async () => {
    for (const name of SPACES) {
      await goTo(page, name);
      const unnamed = await page.evaluate(() =>
        [...document.querySelectorAll('button, input, select, [role=checkbox]')]
          .filter((e) => e.checkVisibility())
          .filter((e) => !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.labels?.length || e.title || e.textContent.trim()))
          .map((e) => e.outerHTML.slice(0, 160))
      );
      assert.deepEqual(unnamed, [], name);
    }
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
    });
    assert.equal(focus, true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const longest = await page.evaluate(() =>
      Math.max(...[...document.querySelectorAll('*')].map((e) => parseFloat(getComputedStyle(e).transitionDuration) || 0))
    );
    assert.ok(longest <= 0.01, `transition de ${longest} s`);
    assert.deepEqual(errors, []);
  });
});
