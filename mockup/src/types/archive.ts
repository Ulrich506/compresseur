/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Contrats TypeScript de Project Archive.
 * Conçus pour rester stables lors du remplacement du moteur de simulation
 * par une passerelle IPC Electron -> Rust.
 */

export type AppSection = 'home' | 'operations' | 'history' | 'settings';

export type HomeMode = 'compress' | 'extract';

export type ArchiveFormat = 'zip' | 'tar.zst' | 'tar.gz' | '7z';

export type PlannedArchiveFormat = ArchiveFormat | 'rar';

export type CompressionLevel = 'fast' | 'balanced' | 'maximum';

export type ConflictPolicy = 'rename' | 'skip' | 'overwrite';

export type JobType = 'compress' | 'extract';

export type JobStatus =
  | 'pending'
  | 'analyzing'
  | 'processing'
  | 'verifying'
  | 'completed'
  | 'cancelled'
  | 'error';

export type ThemeMode = 'light' | 'dark';

export type AppLanguage = 'fr' | 'en';

export type AfterOperationBehavior = 'stay' | 'open_operations' | 'open_destination_simulated';

export interface SelectedEntry {
  id: string;
  name: string;
  relativePath: string;
  kind: 'file' | 'folder';
  mimeType: string;
  sizeBytes: number;
  fileCount: number;
  folderCount: number;
  isHidden: boolean;
  containsTechnicalFolders: string[];
  lastModified?: number;
  source: 'local' | 'demo';
  /** Conserve une référence facultative vers l'objet File du navigateur (métadonnées uniquement). */
  rawFile?: File;
}

export interface ArchiveNode {
  id: string;
  name: string;
  path: string;
  type: 'file' | 'folder';
  sizeBytes: number;
  compressedBytes?: number;
  isHidden?: boolean;
  lastModified?: string;
  children?: ArchiveNode[];
}

export interface ArchiveInfo {
  id: string;
  fileName: string;
  format: ArchiveFormat;
  sizeBytes: number;
  uncompressedBytes: number;
  fileCount: number;
  folderCount: number;
  rootNodes: ArchiveNode[];
  createdAt: string;
  source: 'local' | 'demo';
  note?: string;
  isSimulatedTree: boolean;
}

export interface FormatDefinition {
  id: PlannedArchiveFormat;
  label: string;
  extension: string;
  description: string;
  strength: string;
  supported: boolean;
  estimatedRatio: Record<CompressionLevel, number>;
  speedMultiplier: Record<CompressionLevel, number>;
}

export interface CompressionRequest {
  id: string;
  archiveName: string;
  format: ArchiveFormat;
  level: CompressionLevel;
  destinationPath: string;
  preserveStructure: boolean;
  includeHiddenFiles: boolean;
  entries: SelectedEntry[];
  simulateError?: boolean;
}

export interface ExtractionRequest {
  id: string;
  archiveInfo: ArchiveInfo;
  selectedPaths: string[];
  selectedFileCount: number;
  selectedBytes: number;
  destinationPath: string;
  conflictPolicy: ConflictPolicy;
  extractAll: boolean;
  simulateError?: boolean;
}

export interface JobProgressUpdate {
  jobId: string;
  status: JobStatus;
  progress: number; // 0..99 tant que non terminé, 100 uniquement à l'état 'completed'
  processedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  elapsedMs: number;
  etaMs: number | null;
  currentItem: string;
  errorMessage?: string;
  finalBytes?: number;
}

export interface JobResult {
  jobId: string;
  status: 'completed' | 'cancelled' | 'error';
  outputPath: string;
  originalBytes: number;
  finalBytes: number;
  elapsedMs: number;
  errorMessage?: string;
  simulated: true;
}

export interface StageTimestamp {
  status: JobStatus;
  timestamp: string;
  label: string;
}

export interface OperationJob {
  id: string;
  name: string;
  type: JobType;
  format: ArchiveFormat;
  level?: CompressionLevel;
  conflictPolicy?: ConflictPolicy;
  status: JobStatus;
  progress: number;
  processedBytes: number;
  totalBytes: number;
  finalBytes?: number;
  speedBytesPerSec: number;
  elapsedMs: number;
  etaMs: number | null;
  currentItem: string;
  destinationPath: string;
  outputPath: string;
  itemCount: number;
  folderCount: number;
  createdAt: string;
  completedAt?: string;
  errorMessage?: string;
  tempDirectory: string;
  stages: StageTimestamp[];
  sourceSummary: string[];
  retryable: boolean;
  compressionRequest?: CompressionRequest;
  extractionRequest?: ExtractionRequest;
  simulated: true;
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
  durationMs: number;
  originalBytes: number;
  finalBytes: number;
  status: 'completed' | 'cancelled' | 'error';
  destinationPath: string;
  outputPath: string;
  itemCount: number;
  folderCount: number;
  errorMessage?: string;
  sourceSummary: string[];
  simulated: true;
}

export interface AppSettings {
  language: AppLanguage;
  theme: ThemeMode;
  defaultDestination: string;
  afterOperation: AfterOperationBehavior;
  notificationsEnabled: boolean;
  defaultFormat: ArchiveFormat;
  defaultLevel: CompressionLevel;
  preserveStructure: boolean;
  includeHiddenFiles: boolean;
  maxConcurrentJobs: number;
  parallelProcessing: boolean;
  tempDirectoryPath: string;
  autoCleanTempOnExit: boolean;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface DemoArchivePreset {
  id: string;
  label: string;
  description: string;
  info: ArchiveInfo;
}

export interface DemoSelectionPreset {
  id: string;
  label: string;
  description: string;
  suggestedName: string;
  entries: SelectedEntry[];
}

/**
 * Abstraction principale destinée à être implémentée ultérieurement
 * par un pont Electron IPC <-> moteur natif Rust.
 */
export interface ArchiveService {
  inspectArchive(source: File | DemoArchivePreset): Promise<ArchiveInfo>;
  compress(
    request: CompressionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<JobResult>;
  extract(
    request: ExtractionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<JobResult>;
  cancel(jobId: string): Promise<void>;
  getJobStatus(jobId: string): Promise<JobStatus>;
}
