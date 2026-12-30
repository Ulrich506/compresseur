/**
 * Outils de publication, utilisés par .github/workflows.
 *   check <tag>              le tag, package.json, Cargo.toml et CHANGELOG.md concordent
 *   verify <dossier> <cible> présence, taille et nature des paquets (cible : all, linux-x64…)
 *   checksums <dossier>      écrit SHA256SUMS.txt
 *   notes <tag>              notes de version tirées de CHANGELOG.md
 */
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const prefix = `project-archive-${version}`;

const MO = 1024 * 1024;
const PACKAGES = {
  'linux-x64': [`${prefix}-linux-amd64.deb`, `${prefix}-linux-x86_64.AppImage`],
  'windows-x64': [`${prefix}-windows-x64-setup.exe`, `${prefix}-windows-x64.msi`, `${prefix}-windows-x64-portable.exe`],
  'macos-arm64': [`${prefix}-macos-arm64.dmg`, `${prefix}-macos-arm64.pkg`],
  'macos-x64': [`${prefix}-macos-x64.dmg`, `${prefix}-macos-x64.pkg`],
};
/** Premiers octets attendus ; un DMG se reconnaît à sa fin (« koly »). */
const MAGIC = { '.deb': '213c617263683e', '.AppImage': '7f454c46', '.exe': '4d5a', '.msi': 'd0cf11e0', '.pkg': '78617221' };

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

function changelog(wanted) {
  const text = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const section = text.split(/^## /m).slice(1).find((part) => part.startsWith(`${wanted} `) || part.startsWith(`${wanted}\n`));
  return section?.slice(section.indexOf('\n') + 1).trim();
}

function bytes(file, length, position) {
  const fd = openSync(file, 'r');
  const buffer = Buffer.alloc(length);
  readSync(fd, buffer, 0, length, position);
  closeSync(fd);
  return buffer.toString('hex');
}

const [command, argument, target] = process.argv.slice(2);
const wanted = argument?.replace(/^v/, '');

if (command === 'check') {
  const cargo = /^version = "(.+?)"/m.exec(readFileSync(path.join(root, 'Cargo.toml'), 'utf8'))?.[1];
  if (argument !== `v${version}`) fail(`Le tag ${argument} ne correspond pas à la version ${version} de package.json.`);
  if (cargo !== version) fail(`Cargo.toml annonce ${cargo}, package.json ${version}.`);
  if (!changelog(version)) fail(`CHANGELOG.md n'a pas de section « ${version} ».`);
  console.log(`Version ${version} cohérente.`);
} else if (command === 'verify') {
  const expected = target === 'all' ? Object.values(PACKAGES).flat() : PACKAGES[target];
  if (!expected) fail(`Cible inconnue : ${target}`);
  for (const name of expected) {
    const file = path.join(argument, name);
    const size = statSync(file, { throwIfNoEntry: false })?.size;
    if (size === undefined) fail(`Paquet manquant : ${name}`);
    if (size < 50 * MO) fail(`Paquet anormalement petit : ${name} (${size} octets)`);
    const extension = path.extname(name);
    const valid = extension === '.dmg' ? bytes(file, 4, size - 512) === '6b6f6c79' : bytes(file, 8, 0).startsWith(MAGIC[extension]);
    if (!valid) fail(`Contenu inattendu : ${name}`);
    console.log(`ok - ${name} (${(size / MO).toFixed(1)} Mio)`);
  }
} else if (command === 'checksums') {
  const lines = [];
  for (const name of readdirSync(argument).filter((n) => n.startsWith(prefix)).sort()) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path.join(argument, name))) hash.update(chunk);
    lines.push(`${hash.digest('hex')}  ${name}`);
  }
  writeFileSync(path.join(argument, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
} else if (command === 'notes') {
  const text = changelog(wanted);
  if (!text) fail(`CHANGELOG.md n'a pas de section « ${wanted} ».`);
  console.log(`${text}

## Quel fichier choisir ?

| Système | Fichier |
|---|---|
| Windows 10 et 11 | \`${prefix}-windows-x64-setup.exe\` (conseillé), \`.msi\` pour les entreprises, \`-portable.exe\` sans installation |
| Debian, Ubuntu | \`${prefix}-linux-amd64.deb\` (conseillé), \`-x86_64.AppImage\` pour les autres distributions |
| Mac Apple Silicon | \`${prefix}-macos-arm64.dmg\` ou \`.pkg\` |
| Mac Intel | \`${prefix}-macos-x64.dmg\` ou \`.pkg\` |

Vérifier un téléchargement sous Linux : \`sha256sum --check --ignore-missing SHA256SUMS.txt\`.

© RAUV SOCIETY`);
} else {
  fail('Usage : node scripts/release.mjs check <tag> | verify <dossier> <cible> | checksums <dossier> | notes <tag>');
}
