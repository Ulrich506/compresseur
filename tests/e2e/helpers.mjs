import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const require = createRequire(import.meta.url);
export const PROJECT = path.resolve(import.meta.dirname, '../..');

/** Dossier de travail propre au test, effacé à la fin. */
export function workspace(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pa-e2e-'));
  for (const name of ['profil', 'sources', 'sortie', 'tmp']) mkdirSync(path.join(root, name));
  const apps = [];
  t.after(async () => {
    await Promise.all(apps.map((app) => app.close().catch(() => {})));
    rmSync(root, { recursive: true, force: true });
  });
  return { root, apps, at: (...parts) => path.join(root, ...parts) };
}

/**
 * Lance la vraie application sur un profil isolé. Sous Linux, l'affichage est
 * virtuel (ozone headless) : aucune fenêtre n'apparaît à l'écran.
 */
export async function launch({ at, apps }, { env = {}, executablePath } = {}) {
  const args = [`--user-data-dir=${at('profil')}`];
  if (process.platform === 'linux') args.unshift('--ozone-platform=headless', '--disable-gpu');
  const app = await _electron.launch({
    executablePath: executablePath ?? require('electron'),
    args: executablePath ? args : [PROJECT, ...args],
    // Les parcours cherchent les textes français ; `i18n.test.mjs` choisit d'autres langues.
    env: { ...process.env, LANGUAGE: 'fr', TMPDIR: at('tmp'), ...env },
  });
  apps.push(app);
  const errors = [];
  const page = await app.firstWindow();
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(String(error)));
  // Aucune interaction de test ne doit ouvrir le gestionnaire de fichiers.
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openPath = async (target) => (globalThis.opened.push(['open', target]), '');
    shell.showItemInFolder = (target) => void globalThis.opened.push(['reveal', target]);
  });
  await page.getByRole('navigation').waitFor();
  return { app, page, errors };
}

/** Réponse du prochain dialogue natif de sélection. */
export const answerDialog = (app, filePaths) =>
  app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: paths.length === 0, filePaths: paths });
  }, filePaths);

export const goTo = (page, name) =>
  page.getByRole('navigation').getByRole('button', { name: new RegExp(`^${name}`) }).click();
