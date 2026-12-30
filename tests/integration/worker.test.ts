/** Modules du processus principal contre le vrai worker Rust, sans Electron. */
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArchiveInfo, HistoryEntry, OperationJob, SourceAnalysis } from '../../shared/contracts';
import { isFinalStatus } from '../../shared/contracts';
import { ArchiveProcessManager, type WorkerEvent } from '../../electron/main/archive-process-manager';
import { HistoryRepository } from '../../electron/main/history-repository';
import { JobManager } from '../../electron/main/job-manager';
import { defaultSettings, SettingsRepository } from '../../electron/main/settings-repository';
import { StorageClient } from '../../electron/main/storage-client';

const WORKER =
  process.env.ARCHIVE_WORKER ??
  path.resolve('electron/resources/binaries', process.platform, process.platform === 'win32' ? 'archive-worker.exe' : 'archive-worker');
const silent = { error: () => {}, info: () => {}, debug: () => {} };

let root: string;
let storages: StorageClient[];
const at = (...parts: string[]) => path.join(root, ...parts);

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pa-integration-'));
  storages = [];
  mkdirSync(at('out'));
});
afterEach(async () => {
  await Promise.all(storages.map((storage) => storage.close()));
  rmSync(root, { recursive: true, force: true });
});

function open() {
  const storage = new StorageClient(() => WORKER, at('data'), silent);
  storages.push(storage);
  const history = new HistoryRepository(storage);
  const settings = new SettingsRepository(storage, defaultSettings(at('out'), at('temp')));
  const processes = new ArchiveProcessManager(() => WORKER, silent);
  const waiting = new Map<string, (job: OperationJob) => void>();
  const jobs = new JobManager({
    processes, history, requireFeatures: () => {},
    settings: () => settings.get(), logger: silent, onCrash: async () => {},
    onJob: (job) => isFinalStatus(job.status) && waiting.get(job.id)?.(job),
  });
  const settle = (job: OperationJob) => {
    const current = jobs.get(job.id)!;
    return isFinalStatus(current.status) ? current : new Promise<OperationJob>((resolve) => waiting.set(job.id, resolve));
  };
  return { storage, history, settings, processes, jobs, settle };
}

const run = (processes: ArchiveProcessManager, operation: 'inspect' | 'analyze_sources', request: Record<string, unknown>) =>
  ArchiveProcessManager.unwrap(processes.run({ jobId: randomUUID(), operation, request, tempDirectory: at('temp') }));

describe('worker réel', () => {
  it('compresse, inspecte et extrait chaque format, chiffrement et volumes compris', async () => {
    const { jobs, processes, settle, history } = open();
    mkdirSync(at('projet/.git'), { recursive: true });
    mkdirSync(at('projet/vide'));
    writeFileSync(at('projet/été à 日本.txt'), 'bonjour '.repeat(5000));
    writeFileSync(at('projet/.git/config'), '[core]');
    const random = Buffer.alloc(3 * 1024 * 1024);
    for (let i = 0; i < random.length; i += 1) random[i] = (i * 2654435761) >>> 13;
    writeFileSync(at('projet/gros.bin'), random);

    const analysis = (await run(processes, 'analyze_sources', { sourcePaths: [at('projet')] })).analysis as SourceAnalysis;
    expect(analysis.problems).toEqual([]);
    expect(analysis.entries[0]).toMatchObject({ kind: 'folder', fileCount: 3, technicalFolders: ['.git'] });

    const base = { sourcePaths: [at('projet')], level: 'fast' as const, destinationPath: at('out'), preserveStructure: true, includeHiddenFiles: true };
    const variants = [
      { format: 'zip' }, { format: 'tar.zst' }, { format: 'tar.gz' }, { format: '7z' },
      { format: 'zip', password: 'clé', archiveName: 'zip-chiffré' },
      { format: '7z', password: 'clé', volumeBytes: 1024 * 1024, archiveName: '7z-volumes' },
    ] as const;
    for (const variant of variants) {
      const archiveName = 'archiveName' in variant ? variant.archiveName : `archive-${variant.format.replace('.', '-')}`;
      const password = 'password' in variant ? variant.password : undefined;
      const done = await settle(await jobs.startCompression({ ...base, ...variant, archiveName }));
      expect(done.error, archiveName).toBeUndefined();
      expect(done).toMatchObject({ status: 'completed', progress: 100, verification: 'passed', itemCount: 3 });
      const archive = existsSync(done.outputPath) ? done.outputPath : `${done.outputPath}.001`;

      const info = (await run(processes, 'inspect', { archivePath: archive, password })).archive as ArchiveInfo;
      expect(info).toMatchObject({ format: variant.format, fileCount: 3, encrypted: Boolean(password) });

      const destination = at(`extrait-${archiveName}`);
      mkdirSync(destination);
      const extracted = await settle(await jobs.startExtraction({
        archivePath: archive, format: info.format, selectedEntries: null, expectedBytes: info.uncompressedBytes,
        expectedEntries: info.fileCount, destinationPath: destination, conflictPolicy: 'rename', password,
      }));
      expect(extracted.error, archiveName).toBeUndefined();
      expect(extracted.verification).toBe('passed');
      expect(contents(path.join(destination, 'projet')), archiveName).toEqual(contents(at('projet')));
    }
    expect(readdirSync(at('out')).filter((name) => name.startsWith('.project-archive'))).toEqual([]);
    expect(readdirSync(at('temp/jobs'))).toEqual([]);
    const entries = await history.list();
    expect(entries).toHaveLength(variants.length * 2);
    expect(JSON.stringify(entries)).not.toContain('clé');
  }, 60_000);

  it('annule en cours de route sans laisser de fichier', async () => {
    const { jobs, settle } = open();
    writeFileSync(at('creux.bin'), '');
    truncateSync(at('creux.bin'), 3 * 1024 ** 3);
    const job = await jobs.startCompression({
      sourcePaths: [at('creux.bin')], format: 'tar.gz', level: 'maximum', archiveName: 'annulée',
      destinationPath: at('out'), preserveStructure: true, includeHiddenFiles: true,
    });
    await expect.poll(() => jobs.get(job.id)!.processedBytes, { timeout: 15_000 }).toBeGreaterThan(0);
    jobs.cancel(job.id);
    expect((await settle(job)).status).toBe('cancelled');
    expect(readdirSync(at('out'))).toEqual([]);
    expect(existsSync(at('creux.bin'))).toBe(true);
  }, 30_000);

  it('conserve paramètres et historique après un redémarrage', async () => {
    const first = open();
    await first.settings.update({ theme: 'dark', maxConcurrentJobs: 3 });
    const pending: OperationJob = { ...skeleton(), id: randomUUID(), status: 'processing', name: 'coupée.zip' };
    await first.history.save(pending);
    await first.storage.close();

    const second = open();
    expect(await second.settings.load()).toMatchObject({ theme: 'dark', maxConcurrentJobs: 3 });
    expect(await second.history.markInterrupted()).toBe(1);
    const [entry] = await second.history.list();
    expect(entry).toMatchObject({ name: 'coupée.zip', status: 'interrupted' } satisfies Partial<HistoryEntry>);
    expect(entry.errorMessage).toMatch(/interrompue/);
    await second.settings.reset();
    expect(await second.history.list()).toHaveLength(1);
    await second.history.clear();
    expect(await second.history.list()).toEqual([]);
  });
});

describe.skipIf(process.platform === 'win32')('worker défaillant', () => {
  const fake = (body: string) => {
    writeFileSync(at('worker.mjs'), `#!${process.execPath}\n${body}`);
    chmodSync(at('worker.mjs'), 0o755);
    return new ArchiveProcessManager(() => at('worker.mjs'), silent, 300);
  };
  const start = (processes: ArchiveProcessManager, onEvent?: (event: WorkerEvent) => void) =>
    processes.run({ jobId: 'job', operation: 'compress', request: {}, tempDirectory: at('temp') }, onEvent);

  it.each([
    ['arrêt brutal', 'process.kill(process.pid, "SIGKILL")'],
    ['sortie sans résultat', 'process.exit(0)'],
    ['JSON illisible', 'console.log("bonjour"); setInterval(() => {}, 1000)'],
    ['autre version', 'console.log(JSON.stringify({ protocolVersion: 2, type: "job_completed", jobId: "job" })); setInterval(() => {}, 1000)'],
    ['autre opération', 'console.log(JSON.stringify({ protocolVersion: 1, type: "job_completed", jobId: "x" })); setInterval(() => {}, 1000)'],
  ])('signale : %s', async (_name, body) => {
    expect(await start(fake(body)).outcome).toMatchObject({ kind: 'failed', crashed: true, error: { code: 'WORKER_CRASHED' } });
  });

  it('signale un exécutable absent', async () => {
    const outcome = await start(new ArchiveProcessManager(() => at('absent'), silent)).outcome;
    expect(outcome).toMatchObject({ kind: 'failed', crashed: true });
  });

  it('arrête de force un moteur sourd à l’annulation', async () => {
    const job = start(fake('process.stdin.resume(); setInterval(() => {}, 1000)'));
    job.cancel();
    expect(await job.outcome).toMatchObject({ kind: 'failed', crashed: true });
  });

  it('supporte un flux stdout et stderr volumineux', async () => {
    let count = 0;
    const body = `
      const line = JSON.stringify({ protocolVersion: 1, type: "progress", jobId: "job", currentItem: "x".repeat(500) }) + "\\n";
      for (let i = 0; i < 20000; i++) { process.stdout.write(line); if (i % 4 === 0) process.stderr.write("y".repeat(500)); }
      process.stdout.write(JSON.stringify({ protocolVersion: 1, type: "job_completed", jobId: "job" }) + "\\n");`;
    expect((await start(fake(body), () => (count += 1)).outcome).kind).toBe('completed');
    expect(count).toBe(20_000);
  }, 20_000);
});

/** Dossiers et empreintes des fichiers, sans dépendre d'un outil du système. */
function contents(directory: string): Record<string, string> {
  return Object.fromEntries(readdirSync(directory, { recursive: true, withFileTypes: true }).map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    const digest = entry.isDirectory() ? 'dossier' : createHash('sha256').update(readFileSync(file)).digest('hex');
    return [path.relative(directory, file), digest];
  }));
}

function skeleton(): OperationJob {
  return {
    id: '', name: '', type: 'compress', format: 'zip', status: 'pending', phase: null, progress: 0, processedBytes: 0, totalBytes: null,
    processedEntries: 0, totalEntries: null, speedBytesPerSec: 0, elapsedMs: 0, etaMs: null, currentItem: '', sourcePaths: [],
    destinationPath: '', outputPath: '', itemCount: 0, folderCount: 0, createdAt: new Date().toISOString(), warnings: [],
    encrypted: false, tempDirectory: '', stages: [],
  };
}
