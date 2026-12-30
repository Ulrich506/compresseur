import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  FORMAT_EXTENSIONS,
  isFinalStatus,
  type AppErrorData,
  type AppSettings,
  type CompressionRequest,
  type ExtractionRequest,
  type JobPhase,
  type JobStatus,
  type OperationJob,
  type StageTimestamp,
  type Verification,
} from '../../shared/contracts';
import { requiredFeatures, type Feature } from '../../shared/licensing';
import type { WorkerEvent, WorkerJob, WorkerOutcome, WorkerRun } from './archive-process-manager';
import { AppError } from './errors';
import type { Logger } from './logger';
import { requireAbsent, requireReadable, requireWritableDirectory } from './validation';

type JobRequest =
  | { type: 'compress'; request: CompressionRequest }
  | { type: 'extract'; request: ExtractionRequest };

interface JobRecord {
  job: OperationJob;
  /** Conservée pour « Recommencer », toujours sans mot de passe. */
  demand: JobRequest;
  /** Gardé uniquement entre la demande et le lancement du worker. */
  password?: string;
  run?: WorkerRun;
}

export interface JobManagerDeps {
  processes: { run(job: WorkerJob, onEvent: (event: WorkerEvent) => void): WorkerRun };
  history: { save(job: OperationJob): Promise<void> };
  settings: () => AppSettings;
  /** Lève une erreur si la licence n'ouvre pas ces fonctions. */
  requireFeatures: (features: Feature[]) => void;
  logger: Logger;
  onJob: (job: OperationJob) => void;
  /** Appelé après un arrêt anormal du worker, pour effacer ses restes. */
  onCrash: () => Promise<unknown>;
}

/** Propriétaire de l'état des opérations : file d'attente et limite de concurrence. */
export class JobManager {
  private readonly records = new Map<string, JobRecord>();
  private readonly queue: string[] = [];
  private readonly running = new Set<string>();
  private idleWaiters: Array<() => void> = [];

  constructor(private readonly deps: JobManagerDeps) {}

  list(): OperationJob[] {
    return [...this.records.values()].map((record) => record.job).reverse();
  }

  get(id: string): OperationJob | null {
    return this.records.get(id)?.job ?? null;
  }

  activeCount(): number {
    return this.running.size + this.queue.length;
  }

  runningIds(): string[] {
    return [...this.running];
  }

  async startCompression(request: CompressionRequest): Promise<OperationJob> {
    this.deps.requireFeatures(requiredFeatures(request));
    const name = `${request.archiveName}${FORMAT_EXTENSIONS[request.format]}`;
    const output = path.join(request.destinationPath, name);
    await Promise.all(request.sourcePaths.map(requireReadable));
    await requireWritableDirectory(request.destinationPath);
    await requireAbsent(request.volumeBytes ? `${output}.001` : output);
    return this.enqueue({ type: 'compress', request }, request.password, {
      name,
      format: request.format,
      level: request.level,
      sourcePaths: request.sourcePaths,
      destinationPath: request.destinationPath,
      outputPath: output,
      encrypted: Boolean(request.password),
    });
  }

  async startExtraction(request: ExtractionRequest): Promise<OperationJob> {
    await requireReadable(request.archivePath);
    await requireWritableDirectory(request.destinationPath);
    return this.enqueue({ type: 'extract', request }, request.password, {
      name: path.basename(request.archivePath),
      format: request.format,
      conflictPolicy: request.conflictPolicy,
      sourcePaths: [request.archivePath],
      destinationPath: request.destinationPath,
      outputPath: request.destinationPath,
      totalBytes: request.expectedBytes,
      itemCount: request.expectedEntries,
      encrypted: Boolean(request.password),
    });
  }

  /** Nouvelle opération à partir de la même demande, entièrement revalidée. */
  retry(id: string, password?: string): Promise<OperationJob> {
    const record = this.records.get(id);
    if (!record || record.job.status !== 'error') {
      throw new AppError('INVALID_REQUEST', 'Cette opération ne peut pas être relancée.', null, false);
    }
    const needsPassword = record.job.encrypted || /^(PASSWORD_REQUIRED|WRONG_PASSWORD)$/.test(record.job.error?.code ?? '');
    if (needsPassword && !password) {
      throw new AppError('PASSWORD_REQUIRED', 'Saisissez à nouveau le mot de passe : il n’est jamais conservé.');
    }
    const { type, request } = record.demand;
    return type === 'compress' ? this.startCompression({ ...request, password }) : this.startExtraction({ ...request, password });
  }

  cancel(id: string): void {
    const record = this.records.get(id);
    if (!record || isFinalStatus(record.job.status) || record.job.status === 'cancel_requested') return;
    const queued = this.queue.indexOf(id);
    if (queued !== -1) {
      this.queue.splice(queued, 1);
      this.finish(record, { status: 'cancelled' });
      this.notifyIfIdle();
      return;
    }
    this.patch(record, { status: 'cancel_requested', etaMs: null });
    record.run?.cancel();
  }

  cancelAll(): void {
    for (const id of [...this.queue, ...this.running]) this.cancel(id);
  }

  /** Retire les opérations closes de la vue ; historique et fichiers restent. */
  clearFinished(): OperationJob[] {
    for (const [id, { job }] of this.records) {
      if (isFinalStatus(job.status)) this.records.delete(id);
    }
    return this.list();
  }

  whenIdle(): Promise<void> {
    if (this.activeCount() === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** À rappeler quand la limite de concurrence change. */
  pump(): void {
    while (this.queue.length > 0 && this.running.size < this.deps.settings().maxConcurrentJobs) {
      const id = this.queue.shift()!;
      this.running.add(id);
      void this.execute(this.records.get(id)!);
    }
  }

  private enqueue(
    demand: JobRequest,
    password: string | undefined,
    fields: Pick<OperationJob, 'name' | 'format' | 'sourcePaths' | 'destinationPath' | 'outputPath' | 'encrypted'> &
      Partial<OperationJob>
  ): OperationJob {
    const now = new Date().toISOString();
    const job: OperationJob = {
      id: randomUUID(),
      type: demand.type,
      status: 'pending',
      phase: null,
      progress: 0,
      processedBytes: 0,
      totalBytes: null,
      processedEntries: 0,
      totalEntries: null,
      speedBytesPerSec: 0,
      elapsedMs: 0,
      etaMs: null,
      currentItem: '',
      itemCount: 0,
      folderCount: 0,
      createdAt: now,
      warnings: [],
      tempDirectory: '',
      stages: [{ status: 'pending', timestamp: now }],
      ...fields,
    };
    const { password: _secret, ...request } = demand.request;
    const record: JobRecord = { job, demand: { type: demand.type, request } as JobRequest, password };
    this.records.set(job.id, record);
    this.queue.push(job.id);
    this.persist(job);
    this.deps.onJob(job);
    this.pump();
    return this.get(job.id)!;
  }

  private async execute(record: JobRecord): Promise<void> {
    const settings = this.deps.settings();
    const { id } = record.job;
    const password = record.password;
    delete record.password;
    this.patch(record, {
      status: 'starting',
      phase: null,
      startedAt: new Date().toISOString(),
      tempDirectory: path.join(settings.tempDirectoryPath, 'jobs', id),
    });
    record.run = this.deps.processes.run(
      {
        jobId: id,
        operation: record.demand.type,
        request: { ...workerRequest(record.demand, settings), ...(password ? { password } : {}) },
        tempDirectory: settings.tempDirectoryPath,
      },
      (event) => this.applyEvent(record, event)
    );
    const outcome = await record.run.outcome;
    record.run = undefined;
    this.running.delete(id);
    this.applyOutcome(record, outcome);
    if (outcome.kind === 'failed' && outcome.crashed) {
      await this.deps.onCrash().catch((error) => this.deps.logger.error(`nettoyage après arrêt anormal : ${error}`));
    }
    this.pump();
    this.notifyIfIdle();
  }

  private applyEvent(record: JobRecord, event: WorkerEvent): void {
    const cancelling = record.job.status === 'cancel_requested';
    switch (event.type) {
      // Premier signe de vie du moteur : l'opération a réellement commencé.
      case 'analysis_started':
        this.patch(record, { status: cancelling ? 'cancel_requested' : 'analyzing', phase: 'analyzing' });
        break;
      case 'analysis_completed':
        if (record.demand.type === 'compress') {
          this.patch(record, {
            totalBytes: event.totalBytes as number,
            itemCount: event.fileCount as number,
            folderCount: event.folderCount as number,
          });
        }
        break;
      case 'warning':
        this.patch(record, { warnings: [...record.job.warnings, String(event.message)].slice(0, 200) });
        break;
      case 'progress': {
        const phase = event.phase as JobPhase;
        this.patch(record, {
          status: cancelling ? 'cancel_requested' : (event.status as JobStatus),
          phase,
          // 100 % n'accompagne que l'état `completed`.
          progress: Math.min(99, Math.max(0, Math.floor(event.progress as number))),
          processedBytes: event.processedBytes as number,
          totalBytes: (event.totalBytes as number | null) ?? record.job.totalBytes,
          processedEntries: event.processedEntries as number,
          totalEntries: event.totalEntries as number | null,
          speedBytesPerSec: (event.speedBytesPerSecond as number | null) ?? 0,
          elapsedMs: event.elapsedMs as number,
          etaMs: cancelling ? null : (event.etaMs as number | null),
          currentItem: (event.currentItem as string | null) ?? '',
        });
        break;
      }
    }
  }

  private applyOutcome(record: JobRecord, outcome: WorkerOutcome): void {
    if (outcome.kind === 'cancelled') return this.finish(record, { status: 'cancelled' });
    if (outcome.kind === 'failed') return this.finish(record, { status: 'error', error: outcome.error });
    const e = outcome.event;
    const number = (key: string) => (typeof e[key] === 'number' ? (e[key] as number) : undefined);
    this.finish(record, {
      status: 'completed',
      progress: 100,
      outputPath: String(e.outputPath),
      originalBytes: number('originalBytes'),
      finalBytes: number('finalBytes'),
      elapsedMs: number('elapsedMs') ?? record.job.elapsedMs,
      verification: e.verification as Verification,
      itemCount: number('fileCount') ?? record.job.itemCount,
      folderCount: number('folderCount') ?? record.job.folderCount,
      volumeCount: number('volumeCount'),
      skippedCount: number('skippedCount'),
      renamedCount: number('renamedCount'),
      overwrittenCount: number('overwrittenCount'),
      processedBytes: record.job.totalBytes ?? number('originalBytes') ?? record.job.processedBytes,
    });
  }

  private finish(record: JobRecord, fields: { status: JobStatus; error?: AppErrorData } & Partial<OperationJob>): void {
    delete record.password;
    const completedAt = new Date().toISOString();
    const { startedAt, elapsedMs } = record.job;
    this.patch(record, {
      phase: null,
      etaMs: null,
      speedBytesPerSec: 0,
      currentItem: '',
      completedAt,
      elapsedMs: startedAt ? Math.max(elapsedMs, Date.parse(completedAt) - Date.parse(startedAt)) : 0,
      ...fields,
    });
    this.persist(record.job);
    this.deps.logger.info(
      `opération ${record.job.id} (${record.job.type} ${record.job.format}) : ${fields.status}${fields.error ? ` ${fields.error.code} ${fields.error.details ?? ''}` : ''}`
    );
  }

  private patch(record: JobRecord, fields: Partial<OperationJob>): void {
    const next = { ...record.job, ...fields };
    const stage: StageTimestamp['status'] =
      next.phase === 'publishing' && next.status === 'verifying' ? 'publishing' : next.status;
    if (next.stages.at(-1)?.status !== stage) {
      next.stages = [...next.stages, { status: stage, timestamp: new Date().toISOString() }];
    }
    record.job = next;
    this.deps.onJob(next);
  }

  private persist(job: OperationJob): void {
    this.deps.history.save(job).catch((error) => this.deps.logger.error(`historique : ${error}`));
  }

  private notifyIfIdle(): void {
    if (this.activeCount() > 0) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    waiters.forEach((resolve) => resolve());
  }
}

function workerRequest(demand: JobRequest, settings: AppSettings): Record<string, unknown> {
  if (demand.type === 'compress') {
    const { request } = demand;
    return {
      ...request,
      archiveName: `${request.archiveName}${FORMAT_EXTENSIONS[request.format]}`,
      parallel: settings.parallelProcessing,
    };
  }
  // Le format est redétecté par le moteur à partir du contenu.
  const { format: _format, ...request } = demand.request;
  return { ...request, limits: settings.securityLimits };
}
