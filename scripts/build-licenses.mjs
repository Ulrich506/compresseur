// Produit THIRD_PARTY_LICENSES.txt : composants distribués et textes de licence.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;

const metadata = JSON.parse(
  execFileSync('cargo', ['metadata', '--format-version', '1', '--locked'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
);
// Uniquement ce que le worker embarque : ni dépendances de test ni outils de compilation.
const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
const shipped = new Set();
const visit = (id) => {
  if (shipped.has(id)) return;
  shipped.add(id);
  for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps) if (kinds.some(({ kind }) => kind === null)) visit(pkg);
};
visit(metadata.packages.find((p) => p.name === 'archive-worker').id);
const crates = metadata.packages
  .filter((p) => shipped.has(p.id) && p.source)
  .map((p) => ({ name: p.name, version: p.version, license: p.license ?? 'voir texte', directory: path.dirname(p.manifest_path) }));

const npm = ['react', 'react-dom', 'scheduler', 'lucide-react', 'tailwindcss', '@fontsource/ibm-plex-mono', '@fontsource-variable/plus-jakarta-sans', 'electron'].map(
  (name) => {
    const directory = path.join(root, 'node_modules', name);
    const { version, license } = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
    return { name, version, license, directory };
  }
);

const texts = new Map();
const missing = [];
const describe = (item) => {
  const directories = [item.directory, path.join(item.directory, 'vendor/unrar')].filter(existsSync);
  const files = directories.flatMap((d) => readdirSync(d).filter((f) => LICENSE_FILE.test(f)).map((f) => path.join(d, f)));
  if (files.length === 0) missing.push(item.name);
  for (const file of files) {
    let text;
    try { text = readFileSync(file, 'utf8').trim(); } catch { continue; }
    const key = text.replace(/\s+/g, ' ');
    if (!texts.has(key)) texts.set(key, { text, users: [] });
    texts.get(key).users.push(`${item.name} ${item.version}`);
  }
  return `${item.name} ${item.version} — ${item.license}`;
};

const byName = (a, b) => a.name.localeCompare(b.name);
const list = [...npm, ...crates.sort(byName)].map(describe);
const line = '='.repeat(78);
writeFileSync(
  path.join(root, 'THIRD_PARTY_LICENSES.txt'),
  `Composants tiers distribués avec Project Archive\n\n${list.join('\n')}\n\n` +
    'Les licences de Chromium et de Node.js accompagnent Electron (LICENSES.chromium.html).\n\n' +
    [...texts.values()].map(({ text, users }) => `${line}\n${users.join(', ')}\n${line}\n\n${text}\n`).join('\n')
);
console.log(`${list.length} composants, ${texts.size} textes.${missing.length ? ` Sans fichier de licence : ${missing.join(', ')}` : ''}`);
