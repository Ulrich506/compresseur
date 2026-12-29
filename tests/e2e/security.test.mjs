/** SEC-03 et SEC-05 : réglages de la section 9.4, constatés dans l'application lancée. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, workspace } from './helpers.mjs';

test('réglages de sécurité Electron', async (t) => {
  const { app, page } = await launch(t, workspace(t));

  await t.test('préférences de la fenêtre', async () => {
    const prefs = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
    assert.equal(prefs.contextIsolation, true);
    assert.equal(prefs.nodeIntegration, false);
    assert.equal(prefs.sandbox, true);
    assert.equal(prefs.webviewTag, false);
    assert.equal(prefs.webSecurity, true);
  });

  await t.test('aucun accès Node ou IPC générique dans le renderer', async () => {
    const seen = await page.evaluate(() => ({
      types: ['require', 'process', 'module', 'Buffer', 'ipcRenderer'].map((name) => typeof globalThis[name]),
      api: Object.keys(window.projectArchive).sort(),
      frozen: Object.isFrozen(window.projectArchive) || !Reflect.set(window.projectArchive, 'x', 1),
    }));
    assert.deepEqual(new Set(seen.types), new Set(['undefined']));
    assert.equal(seen.api.length, 26);
    for (const forbidden of ['invoke', 'send', 'on', 'ipcRenderer']) assert.ok(!seen.api.includes(forbidden));
  });

  await t.test('CSP restrictive : script en ligne, eval et réseau refusés', async () => {
    const outcome = await page.evaluate(async () => {
      const script = document.createElement('script');
      script.textContent = 'window.injected = true';
      document.body.append(script);
      // Hors de l'appel DevTools, qui lève lui-même l'interdiction d'eval.
      const evaluated = await new Promise((resolve) => setTimeout(() => {
        try { resolve(new Function('return true')()); } catch { resolve(false); }
      }, 0));
      const network = await fetch('https://example.org/').then(() => true, () => false);
      return { injected: Boolean(window.injected), evaluated, network };
    });
    assert.deepEqual(outcome, { injected: false, evaluated: false, network: false });
  });

  await t.test('navigation, fenêtres et permissions refusées', async () => {
    const before = page.url();
    const popup = await page.evaluate(() => window.open('https://example.org/') === null);
    assert.equal(popup, true);
    await page.evaluate(() => { location.href = 'https://example.org/'; });
    await page.waitForTimeout(300);
    assert.equal(page.url(), before);
    assert.equal(await page.evaluate(() => Notification.requestPermission()), 'denied');
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  });

  await t.test('arguments IPC validés côté processus principal', async () => {
    const codes = await page.evaluate(async () => {
      const api = window.projectArchive;
      const results = await Promise.all([
        api.openPath('/etc'),
        api.revealPath('/etc/passwd'),
        api.cancelJob('../x'),
        api.updateSettings({ inconnu: true }),
        api.startCompression({}),
        api.startExtraction(null),
        api.inspectArchive(42),
        api.analyzeSources(['relatif']),
        api.deleteHistoryEntry("' OR 1=1"),
      ]);
      return results.map((result) => (result.ok ? 'ACCEPTÉ' : result.error.code));
    });
    assert.deepEqual(codes, ['FORBIDDEN', 'FORBIDDEN', ...Array(7).fill('INVALID_REQUEST')]);
    assert.deepEqual(await app.evaluate(() => globalThis.opened), []);
  });
});
