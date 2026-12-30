/**
 * Outils de publication, utilisés par .github/workflows.
 *   check <tag>              le tag, package.json, Cargo.toml et CHANGELOG.md concordent
 *   verify <dossier> <cible> présence, taille et nature des paquets (cible : all, linux-x64…)
 *   checksums <dossier>      écrit SHA256SUMS.txt
 *   create-key <fichier>     clé de signature des versions ; la clé publique va dans config/
 *   sign <dossier>           signe SHA256SUMS.txt (RELEASE_SIGNING_KEY, RELEASE_SIGNING_PASSPHRASE)
 *   authenticate <dossier>   vérifie la signature, puis l'empreinte de chaque fichier présent
 *   notes <tag>              notes de version tirées de CHANGELOG.md
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { closeSync, copyFileSync, createReadStream, existsSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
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

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const PUBLIC_KEY = path.join(root, 'config/release-key.pub.pem');
const SUMS = 'SHA256SUMS.txt';
const SIGNATURE = 'SHA256SUMS.txt.sig';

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
    lines.push(`${await sha256(path.join(argument, name))}  ${name}`);
  }
  writeFileSync(path.join(argument, SUMS), `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
} else if (command === 'create-key') {
  const passphrase = process.env.RELEASE_SIGNING_PASSPHRASE;
  if (!argument || !passphrase || passphrase.length < 12) fail('Indiquez un fichier et RELEASE_SIGNING_PASSPHRASE (12 caractères au moins).');
  if (path.resolve(argument).startsWith(root + path.sep)) fail('La clé privée doit être rangée hors du dépôt.');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  writeFileSync(argument, privateKey.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase }), { mode: 0o600, flag: 'wx' });
  writeFileSync(PUBLIC_KEY, publicKey.export({ format: 'pem', type: 'spki' }));
  console.log(`Clé privée chiffrée : ${argument}\nClé publique à enregistrer dans le dépôt : config/release-key.pub.pem`);
} else if (command === 'sign') {
  const pem = process.env.RELEASE_SIGNING_KEY;
  if (!pem) {
    // Aucune signature fictive : les notes de version n'en parlent que si le fichier existe.
    console.log('Aucune clé RELEASE_SIGNING_KEY : version publiée sans signature.');
  } else {
    if (!existsSync(PUBLIC_KEY)) fail('config/release-key.pub.pem manque : personne ne pourrait vérifier la signature.');
    const key = createPrivateKey({ key: pem, passphrase: process.env.RELEASE_SIGNING_PASSPHRASE });
    const published = createPublicKey(readFileSync(PUBLIC_KEY));
    if (!createPublicKey(key).equals(published)) fail('La clé privée ne correspond pas à config/release-key.pub.pem.');
    writeFileSync(path.join(argument, SIGNATURE), sign(null, readFileSync(path.join(argument, SUMS)), key));
    copyFileSync(PUBLIC_KEY, path.join(argument, 'rauv-society-release-key.pub.pem'));
    console.log(`${SIGNATURE} créé.`);
  }
} else if (command === 'authenticate') {
  const sums = readFileSync(path.join(argument, SUMS));
  // La clé du dépôt fait foi, jamais celle téléchargée avec les paquets.
  if (!verify(null, sums, createPublicKey(readFileSync(PUBLIC_KEY)), readFileSync(path.join(argument, SIGNATURE)))) fail('Signature invalide.');
  if (!sums.toString().includes(`  ${prefix}-`)) fail(`Cette signature concerne une autre version que ${version}.`);
  let count = 0;
  for (const line of sums.toString().trim().split('\n')) {
    const [expected, name] = line.split('  ');
    const file = path.join(argument, name);
    if (!existsSync(file)) continue;
    if ((await sha256(file)) !== expected) fail(`Fichier modifié : ${name}`);
    count += 1;
  }
  if (count === 0) fail('Aucun paquet à vérifier.');
  console.log(`Signature authentique, ${count} fichier(s) intact(s).`);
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
${
  target && existsSync(path.join(target, SIGNATURE))
    ? `
Vérifier que la liste vient de RAUV SOCIETY (clé publique : \`rauv-society-release-key.pub.pem\`) :

\`\`\`bash
openssl pkeyutl -verify -pubin -inkey rauv-society-release-key.pub.pem -rawin -in ${SUMS} -sigfile ${SIGNATURE}
\`\`\`
`
    : ''
}
© RAUV SOCIETY`);
} else {
  fail('Usage : node scripts/release.mjs check <tag> | verify <dossier> <cible> | checksums | create-key | sign | authenticate <dossier> | notes <tag> [dossier]');
}
