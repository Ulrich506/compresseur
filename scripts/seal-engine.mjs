/**
 * Étape electron-builder `beforePack` : signe le moteur Windows si un certificat
 * est configuré, puis range son empreinte dans `app.asar`, où l'application la
 * relit avant chaque lancement (electron/main/engine-integrity.ts).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

export default async function sealEngine({ electronPlatformName, packager }) {
  const name = electronPlatformName === 'win32' ? 'archive-worker.exe' : 'archive-worker';
  const engine = path.join(root, 'electron/resources/binaries', electronPlatformName, name);
  if (electronPlatformName === 'win32') {
    const options = packager.platformSpecificBuildOptions;
    if (!options.signExts?.includes(`!${name}`)) {
      await packager.signIf(engine);
      // Une seconde signature pendant la copie changerait l'empreinte.
      options.signExts = [...(options.signExts ?? []), `!${name}`];
    }
  }
  // Sur Mac, codesign récrit le moteur après cette étape : la signature du système le protège.
  const engineSha256 = electronPlatformName === 'darwin' ? null : sha256(engine);
  writeFileSync(path.join(root, 'electron/dist/integrity.json'), JSON.stringify({ engineSha256 }));
}
