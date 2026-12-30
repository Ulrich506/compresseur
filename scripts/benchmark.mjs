// Mesures reproductibles du moteur (cahier des charges, 7.4 et 14.5).
// Usage : node scripts/benchmark.mjs [--scenario nom] [--dir dossier] [--size Mio]
// Chaque scénario lance le worker réel et relève son pic de mémoire (VmHWM).
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    scenario: { type: 'string', default: 'levels' },
    dir: { type: 'string', default: os.tmpdir() },
    size: { type: 'string', default: '1024' },
    files: { type: 'string', default: '50000' },
    format: { type: 'string' },
    level: { type: 'string', default: 'balanced' },
    parallel: { type: 'boolean', default: false },
    jobs: { type: 'string', default: '3' },
  },
});
const worker = process.env.ARCHIVE_WORKER ?? path.resolve(import.meta.dirname, '../electron/resources/binaries', process.platform, 'archive-worker');
const root = mkdtempSync(path.join(values.dir, 'pa-bench-'));
const MIO = 1024 * 1024;

/** Mélange réaliste : texte répétitif et données peu compressibles, à parts égales. */
function bigFile(name, mio) {
  const file = path.join(root, name);
  const words = 'le traitement par flux garde une mémoire bornée quelle que soit la taille du fichier '.split(' ');
  const noise = randomBytes(8 * MIO);
  const text = Buffer.alloc(8 * MIO);
  for (let at = 0, i = 1; at < text.length; i = (i * 48271) % 2147483647) at += text.write(`${words[i % words.length]}${i % 997} `, at);
  const fd = openSync(file, 'w');
  for (let written = 0; written < mio; written += 16) {
    noise.writeUInt32LE(written, (written * 4099) % (noise.length - 4));
    writeSync(fd, noise);
    text.writeUInt32LE(written, (written * 4099) % (text.length - 4));
    writeSync(fd, text);
  }
  closeSync(fd);
  return file;
}

function manyFiles(name, count) {
  const folder = path.join(root, name);
  for (let i = 0; i < count; i += 1) {
    const parent = path.join(folder, `d${Math.floor(i / 500)}`);
    if (i % 500 === 0) mkdirSync(parent, { recursive: true });
    writeFileSync(path.join(parent, `fichier-${i}.txt`), `contenu ${i} `.repeat(1 + (i % 100)));
  }
  return folder;
}

function run(operation, request) {
  return new Promise((resolve, reject) => {
    const started = process.hrtime.bigint();
    const child = spawn(worker, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    let peak = 0;
    let output = '';
    let analysisMs = null;
    let finalizingMs = null;
    const elapsed = () => Number(process.hrtime.bigint() - started) / 1e6;
    const sample = () => {
      try {
        peak = Math.max(peak, Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, 'utf8'))?.[1] ?? 0));
      } catch { /* processus terminé */ }
    };
    const timer = setInterval(sample, 20);
    let last;
    child.stdout.on('data', (chunk) => {
      sample();
      output += chunk;
      const lines = output.split('\n');
      output = lines.pop();
      for (const line of lines) {
        last = JSON.parse(line);
        if (last.type === 'analysis_completed') analysisMs = elapsed();
        if (last.type === 'progress' && last.phase === 'verifying' && finalizingMs === null) finalizingMs = elapsed();
      }
    });
    child.on('close', () => {
      clearInterval(timer);
      const total = elapsed();
      if (last?.type !== 'job_completed') return reject(new Error(JSON.stringify(last)));
      resolve({ result: last, seconds: total / 1000, peakMio: peak / 1024, analysisMs, verifySeconds: finalizingMs === null ? null : (total - finalizingMs) / 1000 });
    });
    child.stdin.write(`${JSON.stringify({ protocolVersion: 1, type: 'start_job', jobId: randomUUID(), operation, request, tempDirectory: path.join(root, 'temp') })}\n`);
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    rmSync(root, { recursive: true, force: true });
    process.exit(1);
  });
}

let sequence = 0;
const compress = (source, format, level, parallel = values.parallel) =>
  run('compress', {
    sourcePaths: [source], format, level, parallel, destinationPath: root, archiveName: `a${(sequence += 1)}.${format}`,
    preserveStructure: true, includeHiddenFiles: true,
  });
const extract = (archivePath) => {
  const destinationPath = path.join(root, `x${(sequence += 1)}`);
  mkdirSync(destinationPath);
  return run('extract', { archivePath, destinationPath }).finally(() => rmSync(destinationPath, { recursive: true, force: true }));
};
const inspect = (archivePath) => run('inspect', { archivePath });

const n = (value, digits = 1) => (value === null ? '—' : value.toFixed(digits));
function row(label, bytes, measure) {
  const final = measure.result.finalBytes;
  console.log(`| ${label} | ${n(bytes / MIO, 0)} | ${final ? n(final / MIO) : '—'} | ${n(measure.seconds, 2)} | ${n(bytes / MIO / measure.seconds, 0)} | ${n(measure.peakMio)} | ${n(measure.analysisMs, 0)} | ${n(measure.verifySeconds, 2)} |`);
}

try {
  const cpu = os.cpus()[0].model.trim();
  console.log(`${process.platform} ${os.release()} · ${cpu} × ${os.cpus().length} · ${n(os.totalmem() / 1024 ** 3, 0)} Gio RAM · ${new Date().toISOString().slice(0, 10)}`);
  console.log('\n| Mesure | Source (Mio) | Final (Mio) | Durée (s) | Débit (Mio/s) | Pic RAM (Mio) | Analyse (ms) | Vérification et publication (s) |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|');
  const formats = values.format ? values.format.split(',') : ['zip', 'tar.zst', 'tar.gz', '7z'];
  if (values.scenario === 'levels') {
    const source = bigFile('source.bin', Number(values.size));
    for (const format of formats) {
      for (const level of values.level.split(',')) row(`${format} ${level}`, statSync(source).size, await compress(source, format, level));
    }
  } else if (values.scenario === 'big') {
    const source = bigFile('source.bin', Number(values.size));
    const bytes = statSync(source).size;
    for (const format of formats) {
      const made = await compress(source, format, values.level);
      row(`compression ${format} ${values.level}`, bytes, made);
      row(`inspection ${format}`, bytes, await inspect(made.result.outputPath));
      row(`extraction ${format}`, bytes, await extract(made.result.outputPath));
      rmSync(made.result.outputPath);
    }
  } else if (values.scenario === 'many') {
    const source = manyFiles('petits', Number(values.files));
    for (const format of formats) {
      const made = await compress(source, format, values.level);
      const bytes = made.result.originalBytes;
      row(`compression ${format}, ${values.files} fichiers`, bytes, made);
      row(`inspection ${format}`, bytes, await inspect(made.result.outputPath));
      row(`extraction ${format}`, bytes, await extract(made.result.outputPath));
    }
  } else if (values.scenario === 'concurrency') {
    const source = bigFile('source.bin', Number(values.size));
    const bytes = statSync(source).size;
    const count = Number(values.jobs);
    for (const format of formats) {
      row(`${format} seul`, bytes, await compress(source, format, values.level));
      const all = await Promise.all(Array.from({ length: count }, () => compress(source, format, values.level)));
      const slowest = Math.max(...all.map((m) => m.seconds));
      const memory = all.reduce((sum, m) => sum + m.peakMio, 0);
      console.log(`| ${format} × ${count} en parallèle (mémoire cumulée) | ${n((bytes * count) / MIO, 0)} | — | ${n(slowest, 2)} | ${n((bytes * count) / MIO / slowest, 0)} | ${n(memory)} | — | — |`);
    }
  } else {
    throw new Error(`Scénario inconnu : ${values.scenario}`);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
