import type {
  AppInfo,
  AppSettings,
  ArchiveInfo,
  CleanupReport,
  CompressionRequest,
  ExtractionRequest,
  HistoryEntry,
  OperationJob,
  Result,
  SourceAnalysis,
} from '../../shared/contracts';

import type { LicenceInfo } from '../../shared/licensing';

export type JobEventListener = (job: OperationJob) => void;

/** Unique surface exposée au renderer (cahier des charges, 10.5). */
export interface ProjectArchiveApi {
  selectFiles(): Promise<Result<string[]>>;
  selectFolder(): Promise<Result<string[]>>;
  selectArchive(): Promise<Result<string | null>>;
  selectDestination(current?: string): Promise<Result<string | null>>;
  /** Résout les chemins d'éléments déposés ; ils sont revalidés côté main. */
  resolveDroppedPaths(files: File[]): string[];
  analyzeSources(paths: string[]): Promise<Result<SourceAnalysis>>;
  inspectArchive(path: string, password?: string): Promise<Result<ArchiveInfo>>;
  cancelInspection(): Promise<Result<void>>;
  startCompression(request: CompressionRequest): Promise<Result<OperationJob>>;
  startExtraction(request: ExtractionRequest): Promise<Result<OperationJob>>;
  cancelJob(jobId: string): Promise<Result<void>>;
  retryJob(jobId: string, password?: string): Promise<Result<OperationJob>>;
  getJob(jobId: string): Promise<Result<OperationJob | null>>;
  getJobs(): Promise<Result<OperationJob[]>>;
  clearFinishedJobs(): Promise<Result<OperationJob[]>>;
  /** Retourne la fonction de désabonnement. */
  subscribeToJobEvents(listener: JobEventListener): () => void;
  openPath(path: string): Promise<Result<void>>;
  revealPath(path: string): Promise<Result<void>>;
  getHistory(): Promise<Result<HistoryEntry[]>>;
  deleteHistoryEntry(id: string): Promise<Result<void>>;
  clearHistory(): Promise<Result<void>>;
  getSettings(): Promise<Result<AppSettings>>;
  updateSettings(patch: Partial<AppSettings>): Promise<Result<AppSettings>>;
  resetSettings(): Promise<Result<AppSettings>>;
  cleanTemporaryFiles(): Promise<Result<CleanupReport>>;
  getAppInfo(): Promise<Result<AppInfo>>;
  getLicence(): Promise<Result<LicenceInfo>>;
  /** Ouvre le dialogue natif ; `null` si l'utilisateur renonce. */
  importLicence(): Promise<Result<LicenceInfo | null>>;
  removeLicence(): Promise<Result<LicenceInfo>>;
  /** Ouvre dans le navigateur la page de téléchargement, dont l'adresse est fixée à la fabrication. */
  openDownloadPage(): Promise<Result<void>>;
}

/** Canaux IPC. Aucun canal générique n'est exposé au renderer. */
export const CHANNELS = {
  selectFiles: 'filesystem:select-files',
  selectFolder: 'filesystem:select-folder',
  selectArchive: 'filesystem:select-archive',
  selectDestination: 'filesystem:select-destination',
  openPath: 'filesystem:open-path',
  revealPath: 'filesystem:reveal-path',
  analyzeSources: 'archive:analyze-sources',
  inspectArchive: 'archive:inspect',
  cancelInspection: 'archive:cancel-inspection',
  startCompression: 'archive:start-compression',
  startExtraction: 'archive:start-extraction',
  cancelJob: 'archive:cancel-job',
  retryJob: 'archive:retry-job',
  getJob: 'archive:get-job',
  getJobs: 'archive:get-jobs',
  clearFinishedJobs: 'archive:clear-finished-jobs',
  getHistory: 'history:list',
  deleteHistoryEntry: 'history:delete',
  clearHistory: 'history:clear',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
  resetSettings: 'settings:reset',
  cleanTemporaryFiles: 'settings:clean-temporary',
  getAppInfo: 'settings:app-info',
  getLicence: 'licence:get',
  importLicence: 'licence:import',
  removeLicence: 'licence:remove',
  openDownloadPage: 'product:open-download-page',
} as const;

export const JOB_EVENT_CHANNEL = 'archive:job-event';
