// Résume en annotations GitHub les échecs trouvés dans les journaux des étapes.
// `node scripts/ci-failures.mjs <dossier contenant 1-rust.log, 2-parcours.log…>`
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FAILURE = /^\s*not ok |✖|FAILED|panicked at|\berror\b.*:|\bError\b|⨯/;
const CONTEXT = 6;
const MAX_CHARACTERS = 3500;

const directory = process.argv[2];
for (const name of readdirSync(directory).filter((file) => /^\d-.*\.log$/.test(file)).sort()) {
  const lines = readFileSync(path.join(directory, name), 'utf8').split(/\r?\n/);
  const kept = new Set();
  lines.forEach((line, index) => {
    if (FAILURE.test(line) && !/\.\.\. ok$|^ok /.test(line)) for (let i = index; i <= index + CONTEXT && i < lines.length; i += 1) kept.add(i);
  });
  if (kept.size === 0) continue;
  const text = [...kept].sort((a, b) => a - b).map((i) => lines[i].slice(0, 300)).join('\n').slice(0, MAX_CHARACTERS);
  const escaped = text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=${name}::${escaped}`);
}
