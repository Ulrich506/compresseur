/**
 * Étape electron-builder : refuse un paquet dont le moteur n'est pas celui du
 * système visé ou diffère de l'empreinte embarquée, et retire l'application de démonstration d'Electron.
 */
import { closeSync, openSync, readdirSync, readSync, rmSync } from 'node:fs';
import path from 'node:path';
import { extractFile } from '@electron/asar';
import { sha256 } from './seal-engine.mjs';

const TARGETS = {
  linux: { file: 'archive-worker', magic: ['7f454c46'] },
  win32: { file: 'archive-worker.exe', magic: ['4d5a'] },
  darwin: { file: 'archive-worker', magic: ['cffaedfe', 'cafebabe'] },
};

export default async function checkPackage({ appOutDir, electronPlatformName, packager }) {
  const target = TARGETS[electronPlatformName];
  if (!target) throw new Error(`Système non prévu : ${electronPlatformName}`);
  const resources = packager.getResourcesDir(appOutDir);
  rmSync(path.join(resources, 'default_app.asar'), { force: true });
  const folder = path.join(resources, 'binaries');
  const found = readdirSync(folder);
  if (found.length !== 1 || found[0] !== target.file) {
    throw new Error(`Moteur attendu : ${target.file} ; trouvé : ${found.join(', ') || 'aucun'}`);
  }
  const head = Buffer.alloc(4);
  const fd = openSync(path.join(folder, target.file), 'r');
  readSync(fd, head);
  closeSync(fd);
  if (!target.magic.some((magic) => head.toString('hex').startsWith(magic))) {
    throw new Error(`${target.file} n'est pas un exécutable ${electronPlatformName}`);
  }
  const { engineSha256 } = JSON.parse(extractFile(path.join(resources, 'app.asar'), path.join('electron', 'dist', 'integrity.json')));
  if (engineSha256 !== null && engineSha256 !== sha256(path.join(folder, target.file))) {
    throw new Error('Le moteur empaqueté ne correspond pas à son empreinte : l’application le refuserait.');
  }
}
