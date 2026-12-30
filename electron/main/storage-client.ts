import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { AppErrorData } from '../../shared/contracts';
import { PROTOCOL_VERSION } from './archive-process-manager';
import type { EngineLocator } from './engine-integrity';
import { AppError } from './errors';
import { readLines } from './line-reader';
import type { Logger } from './logger';

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_LINE_BYTES = 256 * 1024 * 1024;

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** Client du mode service du worker : SQLite, nettoyage et capacités. */
export class StorageClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor(
    private readonly engine: EngineLocator,
    private readonly dataDirectory: string,
    private readonly logger: Logger
  ) {}

  /** `async` : un moteur refusé se traduit par une promesse rejetée. */
  async request<T>(type: string, payload?: unknown): Promise<T> {
    const child = this.ensureStarted();
    const requestId = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new AppError('STORAGE_ERROR', 'Le stockage local ne répond pas.'));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(requestId, { resolve: resolve as (value: unknown) => void, reject, timer });
      child.stdin.write(`${JSON.stringify({ protocolVersion: PROTOCOL_VERSION, requestId, type, payload })}\n`);
    });
  }

  /** Attend les écritures en cours puis termine le service. */
  async close(): Promise<void> {
    const child = this.child;
    if (!child) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 5000);
      child.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      child.stdin.end();
    });
  }

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child;
    const child = spawn(this.engine(), ['--service', '--data-dir', this.dataDirectory], {
      shell: false,
      windowsHide: true,
      stdio: 'pipe',
    });
    this.child = child;
    const stop = (error: AppError) => {
      if (this.child === child) this.child = null;
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(error);
      }
      this.pending.clear();
    };
    child.stdin.on('error', () => {});
    child.stderr.on('data', (chunk: Buffer) => this.logger.error(`service stderr : ${chunk.toString('utf8')}`));
    child.on('error', (error) =>
      stop(new AppError('STORAGE_ERROR', 'Le moteur d’archivage est introuvable ou n’a pas pu démarrer.', error.message))
    );
    child.on('close', (code) => stop(new AppError('STORAGE_ERROR', 'Le stockage local s’est arrêté.', `code ${code}`)));
    readLines(child.stdout, MAX_LINE_BYTES, (line) => this.handle(line), () => child.kill('SIGKILL'));
    return child;
  }

  private handle(line: string): void {
    let message: { requestId?: number | null; ok?: boolean; result?: unknown; error?: AppErrorData };
    try {
      message = JSON.parse(line);
    } catch {
      this.logger.error('service : ligne JSON illisible');
      return;
    }
    const entry = this.pending.get(message.requestId ?? -1);
    if (!entry) {
      if (message.error) this.logger.error(`service : ${message.error.message} ${message.error.details ?? ''}`);
      return;
    }
    this.pending.delete(message.requestId!);
    clearTimeout(entry.timer);
    if (message.ok) entry.resolve(message.result);
    else entry.reject(message.error ? AppError.from(message.error) : new AppError('STORAGE_ERROR', 'Réponse invalide du stockage local.'));
  }
}
