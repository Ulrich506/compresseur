import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { AppErrorData } from '../../shared/contracts';
import type { EngineLocator } from './engine-integrity';
import { AppError, toErrorData } from './errors';
import { readLines } from './line-reader';
import type { Logger } from './logger';

export const PROTOCOL_VERSION = 1;
/** L'arborescence d'une très grande archive tient sur une seule ligne. */
const MAX_LINE_BYTES = 512 * 1024 * 1024;
const MAX_STDERR_BYTES = 16 * 1024;
const CANCEL_GRACE_MS = 15_000;

export type WorkerOperation = 'compress' | 'extract' | 'inspect' | 'analyze_sources';

export interface WorkerEvent {
  type: string;
  jobId: string;
  [key: string]: unknown;
}

export type WorkerOutcome =
  | { kind: 'completed'; event: WorkerEvent }
  | { kind: 'cancelled' }
  | { kind: 'failed'; error: AppErrorData; crashed: boolean };

export interface WorkerRun {
  readonly outcome: Promise<WorkerOutcome>;
  cancel(): void;
}

export interface WorkerJob {
  jobId: string;
  operation: WorkerOperation;
  request: Record<string, unknown>;
  tempDirectory: string;
}

function crash(message: string, details: string | null): WorkerOutcome {
  return { kind: 'failed', crashed: true, error: { code: 'WORKER_CRASHED', message, details, retryable: true } };
}

/**
 * Lance et supervise les processus Rust : un processus par opération, sans
 * shell, la demande (secrets compris) ne passant que par l'entrée standard.
 */
export class ArchiveProcessManager {
  private readonly children = new Set<ChildProcessWithoutNullStreams>();

  constructor(
    private readonly engine: EngineLocator,
    private readonly logger: Logger,
    private readonly cancelGraceMs = CANCEL_GRACE_MS
  ) {}

  run(job: WorkerJob, onEvent: (event: WorkerEvent) => void = () => {}): WorkerRun {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(this.engine(), [], { shell: false, windowsHide: true, stdio: 'pipe' });
    } catch (error) {
      return {
        outcome: Promise.resolve(
          error instanceof AppError
            ? { kind: 'failed', crashed: false, error: toErrorData(error) }
            : crash('Le moteur d’archivage n’a pas pu démarrer.', String(error))
        ),
        cancel: () => {},
      };
    }
    this.children.add(child);
    const send = (message: object) => {
      if (child.stdin.writable) child.stdin.write(`${JSON.stringify({ protocolVersion: PROTOCOL_VERSION, ...message })}\n`);
    };

    let terminal: WorkerOutcome | null = null;
    let stderr = '';
    let killTimer: NodeJS.Timeout | null = null;
    let cancelled = false;

    const abort = (reason: string) => {
      terminal ??= crash('Le moteur d’archivage a envoyé une réponse invalide.', reason);
      child.kill('SIGKILL');
    };

    const handle = (line: string) => {
      if (terminal) return;
      let event: WorkerEvent;
      try {
        event = JSON.parse(line) as WorkerEvent;
      } catch {
        return abort('ligne JSON illisible');
      }
      if (event === null || typeof event !== 'object' || typeof event.type !== 'string') return abort('message sans type');
      if (event.protocolVersion !== PROTOCOL_VERSION) return abort('version de protocole inattendue');
      if (event.type === 'error') {
        terminal = { kind: 'failed', crashed: false, error: event.error as AppErrorData };
        return;
      }
      if (event.jobId !== job.jobId) return abort('message associé à une autre opération');
      switch (event.type) {
        case 'job_completed':
          terminal = { kind: 'completed', event };
          break;
        case 'job_cancelled':
          terminal = { kind: 'cancelled' };
          break;
        case 'job_failed':
          terminal = { kind: 'failed', crashed: false, error: event.error as AppErrorData };
          break;
        default:
          onEvent(event);
      }
    };

    const outcome = new Promise<WorkerOutcome>((resolve) => {
      readLines(child.stdout, MAX_LINE_BYTES, handle, () => abort('message trop volumineux'));
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_STDERR_BYTES) stderr += chunk.toString('utf8');
      });
      child.stdin.on('error', () => {}); // Le processus a pu se terminer entre-temps.
      child.on('error', (error) => {
        terminal ??= crash('Le moteur d’archivage est introuvable ou n’a pas pu démarrer.', error.message);
        finish();
      });
      child.on('close', (code, signal) => {
        if (stderr) this.logger.debug(`worker ${job.jobId} stderr : ${stderr}`);
        this.logger.info(`worker ${job.jobId} terminé (code ${code ?? '-'}, signal ${signal ?? '-'})`);
        terminal ??= crash('Le moteur d’archivage s’est arrêté de façon inattendue.', `code ${code}, signal ${signal}`);
        finish();
      });
      const finish = () => {
        if (killTimer) clearTimeout(killTimer);
        this.children.delete(child);
        resolve(terminal!);
      };
    });

    this.logger.info(`worker ${job.jobId} lancé (${job.operation}, pid ${child.pid ?? '-'})`);
    send({ type: 'start_job', ...job });

    return {
      outcome,
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        send({ type: 'cancel_job', jobId: job.jobId });
        killTimer = setTimeout(() => {
          this.logger.error(`worker ${job.jobId} arrêté de force après une annulation sans réponse`);
          child.kill('SIGKILL');
        }, this.cancelGraceMs);
      },
    };
  }

  /** Opérations sans suivi (inspection, analyse) : rend le résultat ou lève une erreur. */
  static async unwrap(run: WorkerRun): Promise<WorkerEvent> {
    const outcome = await run.outcome;
    if (outcome.kind === 'completed') return outcome.event;
    if (outcome.kind === 'cancelled') throw new AppError('CANCELLED', 'Opération annulée.');
    throw AppError.from(outcome.error);
  }

  /** Fermer l'entrée standard équivaut à une annulation propre côté moteur. */
  disconnectAll(): void {
    for (const child of this.children) child.stdin.end();
  }
}
