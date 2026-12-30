import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings, CompressionRequest, OperationJob } from '../../shared/contracts';
import type { Feature } from '../../shared/licensing';
import type { WorkerEvent, WorkerJob, WorkerOutcome } from '../../electron/main/archive-process-manager';
import { toHistoryRecord } from '../../electron/main/history-repository';
import { JobManager } from '../../electron/main/job-manager';
import { defaultSettings } from '../../electron/main/settings-repository';

interface FakeRun {
  job: WorkerJob;
  emit: (event: Partial<WorkerEvent>) => void;
  end: (outcome: WorkerOutcome) => Promise<void>;
  cancel: ReturnType<typeof vi.fn>;
}

let directory: string;
let runs: FakeRun[];
let events: OperationJob[];
let saved: OperationJob[];
let settings: AppSettings;
let onCrash: ReturnType<typeof vi.fn<() => Promise<void>>>;
let manager: JobManager;
let requireFeatures: ReturnType<typeof vi.fn<(features: Feature[]) => void>>;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  directory = mkdtempSync(path.join(os.tmpdir(), 'pa-jobs-'));
  writeFileSync(path.join(directory, 'source.txt'), 'contenu');
  runs = [];
  events = [];
  saved = [];
  settings = defaultSettings(directory, path.join(directory, 'temp'));
  requireFeatures = vi.fn();
  onCrash = vi.fn(async () => {});
  manager = new JobManager({
    processes: {
      run: (job, onEvent) => {
        let resolve!: (outcome: WorkerOutcome) => void;
        const outcome = new Promise<WorkerOutcome>((r) => (resolve = r));
        const cancel = vi.fn();
        runs.push({
          job,
          cancel,
          emit: (event) => onEvent({ type: 'progress', jobId: job.jobId, ...event }),
          end: async (result) => {
            resolve(result);
            await flush();
          },
        });
        return { outcome, cancel };
      },
    },
    history: { save: async (job) => void saved.push(job) },
    settings: () => settings,
    requireFeatures,
    logger: { error: () => {}, info: () => {}, debug: () => {} },
    onJob: (job) => events.push(job),
    onCrash,
  });
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const request = (archiveName: string, extra: Partial<CompressionRequest> = {}): CompressionRequest => ({
  sourcePaths: [path.join(directory, 'source.txt')],
  format: 'zip',
  level: 'balanced',
  archiveName,
  destinationPath: directory,
  preserveStructure: true,
  includeHiddenFiles: true,
  ...extra,
});
const completed = (outputPath: string): WorkerOutcome => ({
  kind: 'completed',
  event: { type: 'job_completed', jobId: '', outputPath, originalBytes: 7, finalBytes: 3, elapsedMs: 5, verification: 'passed', fileCount: 1, folderCount: 0 },
});
const failure = (code: string, crashed = false): WorkerOutcome => ({
  kind: 'failed', crashed, error: { code, message: 'échec', retryable: true },
});

describe('file d’attente', () => {
  it('applique réellement la limite de concurrence et l’ordre d’arrivée', async () => {
    // Une demande prend sa place dans la file une fois validée : chacune est attendue.
    const jobs: OperationJob[] = [];
    for (const name of ['a', 'b', 'c']) jobs.push(await manager.startCompression(request(name)));
    expect(runs).toHaveLength(1);
    expect(jobs.map((job) => manager.get(job.id)!.status)).toEqual(['starting', 'pending', 'pending']);
    runs[0].emit({ type: 'analysis_started' });
    expect(manager.get(jobs[0].id)!.status).toBe('analyzing');
    await runs[0].end(completed('/x/a.zip'));
    expect(runs).toHaveLength(2);
    expect(runs[1].job.jobId).toBe(jobs[1].id);

    settings = { ...settings, maxConcurrentJobs: 3 };
    manager.pump();
    expect(runs).toHaveLength(3);
    expect(manager.activeCount()).toBe(2);
  });

  it('annule une tâche en attente sans jamais lancer le moteur', async () => {
    await manager.startCompression(request('a'));
    const waiting = await manager.startCompression(request('b'));
    manager.cancel(waiting.id);
    expect(manager.get(waiting.id)!.status).toBe('cancelled');
    await runs[0].end(completed('/x/a.zip'));
    expect(runs).toHaveLength(1);
    await manager.whenIdle();
  });

  it('demande l’annulation puis attend la confirmation du moteur', async () => {
    const { id } = await manager.startCompression(request('a'));
    runs[0].emit({ status: 'processing', phase: 'compressing', progress: 40, processedBytes: 1, totalBytes: 2 });
    manager.cancel(id);
    manager.cancel(id);
    expect(runs[0].cancel).toHaveBeenCalledTimes(1);
    runs[0].emit({ status: 'processing', phase: 'compressing', progress: 45, processedBytes: 1, totalBytes: 2 });
    expect(manager.get(id)!.status).toBe('cancel_requested');
    await runs[0].end({ kind: 'cancelled' });
    expect(manager.get(id)!.stages.map((stage) => stage.status)).toEqual(['pending', 'starting', 'processing', 'cancel_requested', 'cancelled']);
    expect(manager.get(id)!.progress).toBeLessThan(100);
  });
});

describe('états et progression', () => {
  it('n’atteint 100 % qu’avec l’état terminé', async () => {
    const { id } = await manager.startCompression(request('a'));
    runs[0].emit({ status: 'verifying', phase: 'verifying', progress: 100, processedBytes: 7, totalBytes: 7 });
    expect(manager.get(id)!.progress).toBe(99);
    runs[0].emit({ status: 'verifying', phase: 'publishing', progress: 99, processedBytes: 7, totalBytes: 7 });
    expect(manager.get(id)!.stages.at(-1)!.status).toBe('publishing');
    await runs[0].end(completed('/x/a.zip'));
    expect(manager.get(id)).toMatchObject({ status: 'completed', progress: 100, verification: 'passed', finalBytes: 3 });
    expect(events.filter((job) => job.progress === 100).every((job) => job.status === 'completed')).toBe(true);
  });

  it('écrit l’historique au lancement puis à la fin', async () => {
    const { id } = await manager.startCompression(request('a'));
    await runs[0].end(failure('DISK_FULL'));
    expect(saved.map((job) => [job.id, job.status])).toEqual([[id, 'pending'], [id, 'error']]);
    expect(toHistoryRecord(saved[1])).toMatchObject({ jobId: id, status: 'error', errorMessage: 'échec' });
    expect(manager.clearFinished()).toEqual([]);
  });

  it('efface les restes après un arrêt anormal, puis continue la file', async () => {
    await manager.startCompression(request('a'));
    await manager.startCompression(request('b'));
    await runs[0].end(failure('WORKER_CRASHED', true));
    expect(onCrash).toHaveBeenCalledOnce();
    expect(runs).toHaveLength(2);
  });
});

describe('validation et relance', () => {
  it('refuse avant lancement une demande devenue invalide', async () => {
    await expect(manager.startCompression(request('a', { sourcePaths: [path.join(directory, 'absent')] }))).rejects.toMatchObject({ code: 'SOURCE_NOT_FOUND' });
    await expect(manager.startCompression(request('a', { destinationPath: path.join(directory, 'absent') }))).rejects.toMatchObject({ code: 'DESTINATION_INVALID' });
    writeFileSync(path.join(directory, 'pris.zip'), '');
    await expect(manager.startCompression(request('pris'))).rejects.toMatchObject({ code: 'FILE_EXISTS' });
    expect(runs).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('revalide tout au moment de recommencer', async () => {
    const { id } = await manager.startCompression(request('a'));
    expect(() => manager.retry(id)).toThrow();
    await runs[0].end(failure('IO_ERROR'));
    const again = await manager.retry(id);
    expect(again.id).not.toBe(id);
    expect(runs[1].job.request).toEqual(runs[0].job.request);
    await runs[1].end(failure('IO_ERROR'));
    rmSync(path.join(directory, 'source.txt'));
    await expect(manager.retry(again.id)).rejects.toMatchObject({ code: 'SOURCE_NOT_FOUND' });
  });

  it('ne conserve jamais le mot de passe', async () => {
    const { id } = await manager.startCompression(request('a', { password: 'S3cret!' }));
    expect(runs[0].job.request.password).toBe('S3cret!');
    await runs[0].end(failure('IO_ERROR'));
    expect(JSON.stringify([events, saved, saved.map(toHistoryRecord), manager.list()])).not.toContain('S3cret!');
    expect(JSON.stringify([...(manager as unknown as { records: Map<string, object> }).records.values()])).not.toContain('S3cret!');
    expect(() => manager.retry(id)).toThrow(/mot de passe/);
    await manager.retry(id, 'S3cret!');
    expect(runs[1].job.request.password).toBe('S3cret!');
  });

  it('n’ouvre ni ne relance une fonction sous licence sans autorisation', async () => {
    requireFeatures.mockImplementation((features) => {
      if (features.length > 0) throw new Error('licence');
    });
    await manager.startCompression(request('libre'));
    await expect(manager.startCompression(request('a', { format: '7z' }))).rejects.toThrow('licence');
    await expect(manager.startCompression(request('b', { password: 'x', volumeBytes: 2 ** 20 }))).rejects.toThrow('licence');
    expect(requireFeatures).toHaveBeenLastCalledWith(['encryption', 'multipart']);
    expect(runs).toHaveLength(1);
  });
});
