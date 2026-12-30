/** Mode développement : Vite et son rechargement à chaud respectent la CSP, sans `unsafe-inline`. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startDevServer } from '../../scripts/dev-server.mjs';
import { goTo, launch, workspace } from './helpers.mjs';

test('CSP de développement', async (t) => {
  const { server, url } = await startDevServer();
  t.after(() => server.close());
  const { page, errors } = await launch(workspace(t), { env: { PROJECT_ARCHIVE_DEV_URL: url } });

  const policy = (await fetch(url)).headers.get('content-security-policy');
  assert.match(policy, /style-src 'self' 'nonce-/);
  assert.doesNotMatch(policy, /unsafe-/);

  await page.evaluate(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (event) => window.violations.push(`${event.violatedDirective} ${event.sourceFile}:${event.lineNumber}`));
  });
  for (const name of ['Opérations', 'Historique', 'Paramètres', 'Accueil']) await goTo(page, name);
  const display = () => page.evaluate(() => getComputedStyle(document.querySelector('header')).display);
  assert.equal(await display(), 'flex', 'les styles sont appliqués');

  // Même mécanisme qu'à l'enregistrement d'un fichier CSS.
  const module = await server.moduleGraph.getModuleByUrl('/src/index.css');
  assert.ok(module);
  await page.evaluate(() => { window.marker = true; });
  await server.reloadModule(module);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.marker), true, 'mise à jour à chaud, sans rechargement de page');
  assert.equal(await display(), 'flex');

  // Un style ou un script non autorisé reste refusé.
  const blocked = await page.evaluate(async () => {
    const style = document.createElement('style');
    style.textContent = 'header { display: none }';
    document.head.append(style);
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { display: getComputedStyle(document.querySelector('header')).display, count: window.violations.length };
  });
  assert.deepEqual(blocked, { display: 'flex', count: 1 });
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /inline style/);
});
