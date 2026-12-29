import { isFinalStatus, type HistoryEntry, type OperationJob } from '../../shared/contracts';
import type { StorageClient } from './storage-client';

/** Une ligne est écrite au lancement : un arrêt brutal laisse ainsi une trace. */
export function toHistoryRecord(job: OperationJob): Omit<HistoryEntry, 'status'> & { status: string } {
  return {
    id: job.id,
    jobId: job.id,
    name: job.name,
    type: job.type,
    format: job.format,
    level: job.level,
    conflictPolicy: job.conflictPolicy,
    date: job.createdAt,
    completedAt: job.completedAt,
    durationMs: job.elapsedMs,
    originalBytes: job.originalBytes ?? job.totalBytes ?? 0,
    finalBytes: job.finalBytes ?? 0,
    status: job.status,
    sourcePaths: job.sourcePaths,
    destinationPath: job.destinationPath,
    outputPath: job.outputPath,
    itemCount: job.itemCount,
    folderCount: job.folderCount,
    errorMessage: job.error?.message,
    warnings: job.warnings,
    verification: job.verification,
    encrypted: job.encrypted,
  };
}

export class HistoryRepository {
  constructor(private readonly storage: StorageClient) {}

  async list(): Promise<HistoryEntry[]> {
    const entries = await this.storage.request<HistoryEntry[]>('list_history');
    return entries.filter((entry) => isFinalStatus(entry.status));
  }

  save(job: OperationJob): Promise<void> {
    return this.storage.request('save_history', toHistoryRecord(job));
  }

  delete(id: string): Promise<void> {
    return this.storage.request('delete_history', id);
  }

  clear(): Promise<void> {
    return this.storage.request('clear_history');
  }

  markInterrupted(): Promise<number> {
    return this.storage.request('mark_interrupted');
  }
}
