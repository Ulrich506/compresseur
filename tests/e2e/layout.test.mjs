/** Dimensions de référence (5.2, UI-01 à UI-03), affichage réduit et accessibilité (5.12). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goTo, launch, workspace } from './helpers.mjs';

const SPACES = ['Accueil', 'Opérations', 'Historique', 'Paramètres'];

test('mise en page et accessibilité', async (t) => {
  const { page, errors } = await launch(workspace(t));
  const measure = () =>
    page.evaluate(() => {
      const box = (element) => element?.getBoundingClientRect();
      const aside = box([...document.querySelectorAll('aside')].find((e) => e.querySelector('nav')));
      const columns = [...(document.querySelector('main .grid')?.children ?? [])].map(box);
      return {
        sidebar: aside?.width ?? 0,
        header: box(document.querySelector('header')).height,
        columns: columns.map(({ x, y, width }) => ({ x, y, width })),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });

  await t.test('1 440 px : barre de 236 px, en-tête de 56 px, grille 8/4', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const seen = await measure();
    assert.equal(seen.sidebar, 236);
    assert.equal(seen.header, 56);
    const [main, side] = seen.columns;
    assert.equal(main.y, side.y);
    // 8 colonnes et 7 gouttières contre 4 colonnes et 3 gouttières de 24 px.
    assert.ok(Math.abs(main.width - (2 * side.width + 24)) < 1, JSON.stringify(seen.columns));
  });

  await t.test('1 040 px : colonnes empilées ; 700 px : barre en tiroir', async () => {
    await page.setViewportSize({ width: 1040, height: 680 });
    let seen = await measure();
    assert.equal(seen.sidebar, 236);
    assert.ok(seen.columns[1].y > seen.columns[0].y);
    assert.equal(seen.overflow, 0);
    await page.setViewportSize({ width: 700, height: 680 });
    seen = await measure();
    assert.equal(seen.sidebar, 0);
    assert.equal(seen.overflow, 0);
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
