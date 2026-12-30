/**
 * Contrat métier sérialisable partagé par le renderer, le preload et le
 * processus principal. Uniquement des données : aucun objet navigateur ni Node.
 */

import type { Language, TextKey } from './i18n';

export type ArchiveFormat = 'zip' | 'tar.zst' | 'tar.gz' | '7z' | 'rar';
export type CompressionLevel = 'fast' | 'balanced' | 'maximum';
export type ConflictPolicy = 'rename' | 'skip' | 'overwrite';
export type JobType = 'compress' | 'extract';

export type JobStatus =
  | 'pending'
  /** Le processus moteur est lancé mais n'a pas encore répondu. */
  | 'starting'
  | 'analyzing'
  | 'processing'
  | 'verifying'
  | 'cancel_requested'
  | 'completed'
  | 'cancelled'
  | 'error'
  | 'interrupted';

/** `interrupted` : l'application s'est arrêtée pendant l'opération (constaté au démarrage suivant). */
export type FinalJobStatus = 'completed' | 'cancelled' | 'error' | 'interrupted';

export type JobPhase = 'analyzing' | 'compressing' | 'extracting' | 'verifying' | 'publishing';

/** `passed` : contrôles d'intégrité vérifiés ; `structure_only` : le format n'en fournit pas. */
export type Verification = 'passed' | 'structure_only';

export interface AppErrorData {
  code: string;
  message: string;
  details?: string | null;
  retryable: boolean;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppErrorData };

export interface CompressionRequest {
  sourcePaths: string[];
  format: ArchiveFormat;
  level: CompressionLevel;
  /** Nom sans extension ; l'extension est ajoutée selon le format. */
  archiveName: string;
  destinationPath: string;
  preserveStructure: boolean;
  includeHiddenFiles: boolean;
  password?: string;
  volumeBytes?: number;
}

export interface ExtractionRequest {
  archivePath: string;
  format: ArchiveFormat;
  /** `null` : toute l'archive. Un dossier inclut ses descendants. */
  selectedEntries: string[] | null;
  /** Volume et nombre d'éléments attendus, d'après l'inspection. */
  expectedBytes: number | null;
  expectedEntries: number;
  destinationPath: string;
  conflictPolicy: ConflictPolicy;
  password?: string;
}

export interface StageTimestamp {
  status: JobStatus | 'publishing';
  timestamp: string;
}

export interface OperationJob {
  id: string;
  name: string;
  type: JobType;
  format: ArchiveFormat;
  level?: CompressionLevel;
  conflictPolicy?: ConflictPolicy;
  status: JobStatus;
  phase: JobPhase | null;
  /** 0 à 99 tant que le résultat n'est pas publié et vérifié ; 100 avec `completed`. */
  progress: number;
  processedBytes: number;
  totalBytes: number | null;
  processedEntries: number;
  totalEntries: number | null;
  originalBytes?: number;
  finalBytes?: number;
  speedBytesPerSec: number;
  elapsedMs: number;
  etaMs: number | null;
  currentItem: string;
  sourcePaths: string[];
  destinationPath: string;
  outputPath: string;
  itemCount: number;
  folderCount: number;
  skippedCount?: number;
  renamedCount?: number;
  overwrittenCount?: number;
  volumeCount?: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: AppErrorData;
  warnings: string[];
  verification?: Verification;
  encrypted: boolean;
  tempDirectory: string;
  stages: StageTimestamp[];
}

export interface HistoryEntry {
  id: string;
  jobId: string;
  name: string;
  type: JobType;
  format: ArchiveFormat;
  level?: CompressionLevel;
  conflictPolicy?: ConflictPolicy;
  date: string;
  completedAt?: string;
  durationMs: number;
  originalBytes: number;
  finalBytes: number;
  status: FinalJobStatus;
  sourcePaths: string[];
  destinationPath: string;
  outputPath: string;
  itemCount: number;
  folderCount: number;
  errorMessage?: string;
  warnings: string[];
  verification?: Verification;
  encrypted: boolean;
}

export interface SourceEntry {
  path: string;
  name: string;
  kind: 'file' | 'folder' | 'link';
  sizeBytes: number;
  fileCount: number;
  folderCount: number;
  hidden: boolean;
  hiddenCount: number;
  technicalFolders: string[];
  modifiedMs: number | null;
  warnings: string[];
}

export interface SourceProblem {
  path: string;
  code: string;
  message: string;
}

export interface SourceAnalysis {
  entries: SourceEntry[];
  problems: SourceProblem[];
}

export interface ArchiveNode {
  name: string;
  path: string;
  kind: 'file' | 'folder' | 'link';
  sizeBytes: number;
  compressedBytes?: number | null;
  modifiedMs?: number | null;
  hidden: boolean;
  children?: ArchiveNode[];
}

export interface FormatCapabilities {
  create: boolean;
  inspect: boolean;
  extract: boolean;
  verify: boolean;
  encrypt: boolean;
  decrypt: boolean;
  /** Vrai si le contenu se lit sans parcourir toute l'archive. */
  indexed: boolean;
  parallel: boolean;
}

export interface ArchiveInfo {
  fileName: string;
  sourcePath: string;
  format: ArchiveFormat;
  sizeBytes: number;
  uncompressedBytes: number | null;
  fileCount: number;
  folderCount: number;
  modifiedMs: number | null;
  encrypted: boolean;
  volumeCount: number;
  warnings: string[];
  capabilities: FormatCapabilities;
  rootNodes: ArchiveNode[];
}

export interface SecurityLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxRatio: number;
  maxDurationSeconds: number;
}

export interface AppSettings {
  schemaVersion: 1;
  language: Language;
  theme: 'light' | 'dark';
  defaultDestination: string;
  afterOperation: 'stay' | 'open_operations' | 'open_destination';
  notificationsEnabled: boolean;
  defaultFormat: ArchiveFormat;
  defaultLevel: CompressionLevel;
  preserveStructure: boolean;
  includeHiddenFiles: boolean;
  maxConcurrentJobs: number;
  parallelProcessing: boolean;
  tempDirectoryPath: string;
  autoCleanTempOnExit: boolean;
  securityLimits: SecurityLimits;
  logLevel: 'error' | 'info' | 'debug';
}

export interface CleanupReport {
  deletedCount: number;
  freedBytes: number;
  /** Chemins laissés en place faute de preuve d'appartenance ou de droits. */
  skipped: string[];
}

export interface AppInfo {
  version: string;
  engineVersion: string | null;
  engineError: string | null;
  /** Vrai si le moteur ne correspond pas à son empreinte de fabrication. */
  engineAltered: boolean;
  electron: string;
  chromium: string;
  platform: string;
  arch: string;
  dataDirectory: string;
  logDirectory: string;
  /** Vrai si cette version consulte en ligne la liste des licences révoquées. */
  onlineLicenceCheck: boolean;
  formats: Partial<Record<ArchiveFormat, FormatCapabilities>>;
  /** Dossiers usuels qui existent réellement sur cette machine. */
  suggestedDestinations: Array<{ label: TextKey; path: string }>;
}

export const FORMAT_EXTENSIONS: Record<ArchiveFormat, string> = {
  zip: '.zip',
  'tar.zst': '.tar.zst',
  'tar.gz': '.tar.gz',
  '7z': '.7z',
  rar: '.rar',
};

export const CONCURRENCY_CHOICES = [1, 2, 3, 4, 6];
export const MIN_VOLUME_BYTES = 1024 * 1024;

export function isFinalStatus(status: JobStatus): status is FinalJobStatus {
  return status === 'completed' || status === 'cancelled' || status === 'error' || status === 'interrupted';
}

/** Raison pour laquelle un nom d'archive est refusé, ou `null` s'il est valide. */
export function archiveNameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Indiquez un nom d’archive.';
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(trimmed)) {
    return 'Caractères interdits : < > : " / \\ | ? *';
  }
  if (trimmed === '.' || trimmed === '..' || /[. ]$/.test(trimmed)) {
    return 'Le nom ne peut pas se terminer par un point.';
  }
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(trimmed)) {
    return 'Ce nom est réservé par Windows.';
  }
  if (new TextEncoder().encode(trimmed).length > 200) return 'Le nom est trop long.';
  return null;
}
