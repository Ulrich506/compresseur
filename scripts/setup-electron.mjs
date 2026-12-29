// Installe le binaire Electron. L'extracteur natif fourni par Electron plante
// (« instruction non permise ») sur les processeurs sans AVX : dans ce cas on
// extrait l'archive, déjà vérifiée par somme de contrôle, avec unzip.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve('electron/package.json'));
const { version } = require('electron/package.json');
const binary = { linux: 'electron', win32: 'electron.exe', darwin: 'Electron.app/Contents/MacOS/Electron' }[process.platform];
const dist = path.join(root, 'dist');

if (existsSync(path.join(dist, binary)) && existsSync(path.join(root, 'path.txt'))) process.exit(0);

const official = spawnSync(process.execPath, [path.join(root, 'install.js')], { stdio: 'inherit' });
if (official.status === 0) process.exit(0);
if (process.platform !== 'linux') process.exit(official.status ?? 1);

console.log('Extracteur Electron indisponible sur ce processeur : extraction avec unzip.');
const { downloadArtifact } = createRequire(path.join(root, 'install.js'))('@electron/get');
const zip = await downloadArtifact({
  version,
  artifactName: 'electron',
  checksums: JSON.parse(readFileSync(path.join(root, 'checksums.json'), 'utf8')),
});
rmSync(dist, { recursive: true, force: true });
execFileSync('unzip', ['-q', zip, '-d', dist], { stdio: 'inherit' });
rmSync(path.join(dist, 'electron.d.ts'), { force: true });
writeFileSync(path.join(root, 'path.txt'), binary);
console.log(`Electron ${version} installé.`);
