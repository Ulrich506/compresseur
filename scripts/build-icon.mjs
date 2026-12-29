// Régénère icon.png (1024 × 1024) et icons/<taille>.png depuis icon.svg.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const root = path.resolve(import.meta.dirname, '..');
const profile = mkdtempSync(path.join(os.tmpdir(), 'pa-icon-'));
const headless = process.platform === 'linux' ? ['--ozone-platform=headless', '--disable-gpu'] : [];
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: [root, ...headless, `--user-data-dir=${profile}`],
});
try {
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1024, height: 1024 });
  await page.evaluate((svg) => {
    document.documentElement.replaceChildren(document.createElement('body'));
    for (const element of [document.documentElement, document.body]) {
      element.style.cssText = 'margin:0;background:transparent;overflow:hidden';
    }
    document.body.innerHTML = svg;
    document.querySelector('svg').style.cssText = 'display:block;width:1024px;height:1024px';
  }, readFileSync(path.join(root, 'electron/resources/icon.svg'), 'utf8'));
  await page.screenshot({ path: path.join(root, 'electron/resources/icon.png'), omitBackground: true });
  // Tailles attendues par les menus et barres des tâches Linux.
  const sizes = path.join(root, 'electron/resources/icons');
  mkdirSync(sizes, { recursive: true });
  for (const size of [16, 32, 48, 64, 128, 256, 512]) {
    await page.setViewportSize({ width: size, height: size });
    await page.evaluate((px) => {
      document.querySelector('svg').style.cssText = `display:block;width:${px}px;height:${px}px`;
    }, size);
    await page.screenshot({ path: path.join(sizes, `${size}x${size}.png`), omitBackground: true });
  }
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}
