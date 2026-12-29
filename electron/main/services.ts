import type { AppInfo } from '../../shared/contracts';
import type { ArchiveProcessManager } from './archive-process-manager';
import type { HistoryRepository } from './history-repository';
import type { JobManager } from './job-manager';
import type { FileLogger } from './logger';
import type { SettingsRepository } from './settings-repository';
import type { StorageClient } from './storage-client';

/** Dépendances partagées par les gestionnaires IPC. */
export interface Services {
  processes: ArchiveProcessManager;
  storage: StorageClient;
  history: HistoryRepository;
  settings: SettingsRepository;
  jobs: JobManager;
  logger: FileLogger;
  appInfo: () => Promise<AppInfo>;
}
