/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Service de compression/décompression - Communication Electron via IPC.
 * Toutes les opérations système (path, fs, electron) sont effectuées
 * via le processus principal exposé par le preload script.
 */

import { useContext } from 'react';
import { ArchiveContext, ArchiveContextValue } from '../state/ArchiveContext';
import type {
  ArchiveInfo,
  ArchiveService,
  CompressionRequest,
  ExtractionRequest,
  JobProgressUpdate,
  JobResult,
  JobStatus,
} from '../types/archive';

interface ElectronWindow extends Window {
  electronAPI: any;
  __archiveService?: ElectronArchiveService;
}

declare const window: ElectronWindow;

function normalizePathFromSelection(entry: { relativePath?: string; path?: string; name: string }): string {
  return (entry as any).path || entry.relativePath || entry.name;
}

// ---------- Exposition des fonctions Electron via IPC ----------

/**
 * Récupère les entrées de dossier via le processus Electron principal.
 * Remplace l'ancienne importation directe de 'path' et 'fs' dans le renderer.
 */
async function fsCollectEntries(paths: string[]): Promise<Array<{
  id: string;
  name: string;
  relativePath: string;
  path: string;
  kind: 'folder' | 'file';
  mimeType: string;
  sizeBytes: number;
  fileCount: number;
  folderCount: number;
  isHidden: boolean;
  containsTechnicalFolders: boolean;
  source: string;
}>> {
  if (typeof window === 'undefined' || !window.electronAPI?.fs?.collectEntries) {
    return [];
  }
  return window.electronAPI.fs.collectEntries(paths);
}

// Résout un chemin de fichier via le processus Electron principal
async function fsResolvePath(source: File | { name: string; path: string; size?: number }): Promise<string> {
  if (typeof window === 'undefined' || !window.electronAPI?.webUtils?.getPathForFile) {
    return '';
  }
  return window.electronAPI.webUtils.getPathForFile(source as File);
}

// Vérifie si un nom de dossier est technique
function isTechnicalName(name: string): boolean {
  const technicalNames = ['.git', 'node_modules', 'vendor', '.config', 'build', 'dist'];
  return technicalNames.includes(name);
}

// Calcule l'état de progression
function computeJobStatus(progress: any): {
  status: JobStatus;
  progress: number;
  processedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  elapsedMs: number;
  etaMs: number | null;
  currentItem: string;
  currentStage: string;
} {
  const p = progress?.progress || progress?.processed_bytes || progress?.processedBytes || 0;
  const total = progress?.total_bytes || progress?.totalBytes || 1;
  const percent = Math.max(0, Math.min(100, Math.round(p)));
  const processedBytes = Number(p);
  const totalBytes = Number(total) || 1;

  const phase = String(progress?.phase || '').toLowerCase();
  let status: JobStatus =
    phase === 'analyzing' ? 'analyzing'
    : phase === 'verifying' || phase === 'publishing' ? 'verifying'
    : phase === 'completed' ? 'completed'
    : 'processing';

  const stage = String(progress?.stage ?? progress?.current_item ?? progress?.currentItem ?? '');
  const item = String(progress?.current_item ?? progress?.currentItem ?? '');

  return {
    status,
    progress: percent,
    processedBytes,
    totalBytes,
    speedBytesPerSec: Number(progress?.speed_bytes_per_sec ?? progress?.speedBytesPerSec ?? 0),
    elapsedMs: Number(progress?.elapsed_ms ?? progress?.elapsedMs ?? 0),
    etaMs: progress?.eta_ms ?? progress?.etaMs ?? null,
    currentItem: item || stage,
    currentStage: stage,
  };
}

// ---------- Classe de service principal ----------

export class ElectronArchiveService implements ArchiveService {
  private progressCallbacks = new Map<string, (update: JobProgressUpdate) => void>();
  private completionCallbacks = new Map<string, (result: JobResult) => void>();
  private errorCallbacks = new Map<string, (error: Error) => void>();
  private listenersBound = false;

  constructor() {
    this.bindWorkerEvents();
  }

  private bindWorkerEvents() {
    if (this.listenersBound || typeof window === 'undefined' || !window.electronAPI?.archiveWorker) return;
    this.listenersBound = true;
    const w = window.electronAPI.archiveWorker;
    w.onProgress?.((msg: any) => this.handleWorkerProgress(msg));
    w.onJobCompleted?.((msg: any) => this.handleWorkerCompleted(msg));
    w.onJobError?.((msg: any) => this.handleWorkerError(msg));
    w.onJobCancelled?.((msg: any) => this.handleWorkerCancelled(msg));
  }

  private handleWorkerProgress(msg: any) {
    const progress = computeJobStatus(msg?.progress || msg);
    const jobId = String(msg?.job_id || msg?.jobId || progress?.jobId || '');
    if (!jobId) return;
    const cb = this.progressCallbacks.get(jobId);
    if (!cb) return;
    cb({
      jobId,
      status: progress.status,
      progress: progress.progress,
      processedBytes: progress.processedBytes,
      totalBytes: progress.totalBytes,
      speedBytesPerSec: progress.speedBytesPerSec,
      elapsedMs: progress.elapsedMs,
      currentItem: progress.currentItem,
      currentStage: progress.currentStage,
    });
  }

  private handleWorkerCompleted(msg: any) {
    const jobId = String(msg?.job_id || msg?.jobId || '');
    const result = msg?.result || msg;
    const cb = this.completionCallbacks.get(jobId);
    if (!cb) return;
    cb({
      jobId,
      status: 'completed',
      outputPath: String(result?.output_path ?? result?.outputPath ?? ''),
      originalBytes: Number(result?.original_bytes ?? result?.finalBytes ?? result?.original_bytes ?? 0),
      elapsedMs: Number(result?.elapsed_ms ?? result?.elapsedMs ?? 0),
    });
    this.cleanup(jobId);
  }

  private handleWorkerError(msg: any) {
    const jobId = String((msg?.job_id || msg?.message || 'Erreur worker') as string);
    const cb = this.errorCallbacks.get(jobId);
    if (cb) cb(new Error(String(msg?.error || msg?.message || 'Erreur inconnue')));
    this.cleanup(jobId);
  }

  private handleWorkerCancelled(msg: any) {
    const jobId = String(msg?.job_id || msg?.jobId || '');
    const cb = this.completionCallbacks.get(jobId);
    if (cb) {
      cb({
        jobId,
        status: 'cancelled',
        outputPath: '',
        originalBytes: 0,
        finalBytes: 0,
        elapsedMs: 0,
        errorMessage: 'Annulé',
      });
    }
    this.cleanup(jobId);
  }

  private mapEntry(e: any): any {
    return {
      id: e.id || `node_${Math.random().toString(36).slice(2, 10)}`,
      name: e.name,
      path: e.path,
      type: e.is_directory ? 'folder' : 'file',
      sizeBytes: Number(e.size_bytes ?? e.sizeBytes ?? 0),
      compressedBytes: e.compressed_bytes ?? e.compressedBytes ?? undefined,
      isHidden: !!(e.is_hidden ?? e.isHidden),
      lastModified: e.modified_time ?? e.modifiedTime ?? undefined,
      children: Array.isArray(e.children) ? e.children.map((c: any) => this.mapEntry(c)) : (e.is_directory ? [] : undefined),
    };
  }

  async inspectArchive(source: File | { name: string; path: string; size?: number }): Promise<ArchiveInfo> {
    this.bindWorkerEvents();
    let filePath: string;
    if ((source as any).path) {
      filePath = String((source as any).path);
    } else if ((source as any).name && (source as any).path) {
      filePath = String((source as any).path);
    } else {
      filePath = await fsResolvePath(source);
    }
    if (!filePath) {
      throw new Error("Veuillez sélectionner un fichier valide via le sélecteur natif.");
    }
    if (!window.electronAPI?.archive?.inspect) {
      throw new Error("Inspection indisponible: API Electron non chargée.");
    }
    const info = await window.electronAPI.archive.inspect(filePath);
    if (!info || (info as any).error) {
      throw new Error((info as any)?.error || "Inspection impossible");
    }
    const rawNodes = (info as any).rootNodes || (info as any).root_entries || [];
    const mapped: ArchiveInfo = {
      id: String((info as any).id || `arch_${Date.now()}`),
      fileName: String((info as any).fileName || (info as any).file_name || (source as any).name || filePath.split(/[\\\\/]/).pop() || 'archive'),
      format: ((info as any).format || 'zip').toString().toLowerCase().replace('tarzst', 'tar.zst').replace('targz', 'tar.gz') as any,
      sizeBytes: Number((info as any).sizeBytes ?? (info as any).size_bytes ?? (source as any).size ?? 0),
      uncompressedBytes: Number((info as any).uncompressedBytes ?? (info as any).uncompressed_bytes ?? 0),
      fileCount: Number((info as any).fileCount ?? (info as any).file_count ?? 0),
      folderCount: Number((info as any).folderCount ?? (info as any).folder_count ?? 0),
      rootNodes: Array.isArray(rawNodes) ? rawNodes.map((n: any) => this.mapEntry(n)) : [],
      createdAt: String((info as any).createdAt || (info as any).created_at || new Date().toISOString()),
      source: 'local',
      note: undefined,
    };
    (mapped as any).sourcePath = filePath;
    return mapped;
  }

  private startJob(
    jobId: string,
    config: unknown,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal,
    startErrorMessage: string,
  ): Promise<JobResult> {
    this.bindWorkerEvents();
    return new Promise((resolve, reject) => {
      // Register all callbacks BEFORE sending the job: fast jobs may complete immediately.
      this.progressCallbacks.set(jobId, onProgress);
      const finish = (fn: () => void) => {
        signal.removeEventListener('abort', abortHandler);
        this.cleanup(jobId);
        fn();
      };
      const abortHandler = () => {
        this.cancel(jobId).catch(() => undefined);
        finish(() => reject(new DOMException('Opération annulée', 'AbortError')));
      };
      this.completionCallbacks.set(jobId, (result) => finish(() => resolve(result)));
      this.errorCallbacks.set(jobId, (error) => finish(() => reject(error)));
      signal.addEventListener('abort', abortHandler, { once: true });

      // Try the Rust worker first, fall back to system commands
      window.electronAPI.archiveWorker.startJob({ jobId, config })
        .then((result: any) => {
          if (!result?.success) {
            // Fall back to system commands
            this.fallbackToSystem(jobId, config, startErrorMessage)
              .then(finish)
              .catch(reject);
          } else {
            finish(() => resolve(result));
          }
        })
        .catch((e: unknown) => {
          // Fall back to system commands on error
          this.fallbackToSystem(jobId, config, startErrorMessage)
            .then(finish)
            .catch(reject);
        });
    });
  }

  private async fallbackToSystem(
    jobId: string,
    config: any,
    startErrorMessage: string
  ): Promise<JobResult> {
    // Determine type and route to appropriate system command
    const type = String(config?.type || '');

    if (type === 'compress' || type === 'Compress') {
      const format = String(config?.format || 'zip');
      const level = String(config?.level || 'balanced');
      const sourcePaths = Array.isArray(config?.source_paths) ? config.source_paths : [];
      const destinationPath = String(config?.destination_path || '');
      const archiveName = String(config?.archive_name || 'archive');
      const preserveStructure = config?.preserve_structure !== false;

      const result = await systemZipCompress(sourcePaths, destinationPath, archiveName, preserveStructure);

      if (result.success) {
        return {
          jobId,
          status: 'completed',
          progress: 100,
          processedBytes: result.originalBytes ?? 0,
          totalBytes: result.originalBytes ?? 0,
          speedBytesPerSec: 0,
          elapsedMs: 0,
          etaMs: null,
          currentItem: 'Terminé',
          currentStage: 'completed',
          finalBytes: result.finalBytes ?? 0,
          errorMessage: undefined,
        };
      } else {
        throw new Error(result.error || startErrorMessage);
      }
    }

    if (type === 'extract' || type === 'Extract') {
      const archivePath = String(config?.archive_path || '');
      const destinationPath = String(config?.destination_path || '');

      const result = await systemUnzipExtract(archivePath, destinationPath);

      if (result.success) {
        return {
          jobId,
          status: 'completed',
          progress: 100,
          processedBytes: result.originalBytes ?? 0,
          totalBytes: result.originalBytes ?? 0,
          speedBytesPerSec: 0,
          elapsedMs: 0,
          etaMs: null,
          currentItem: 'Terminé',
          currentStage: 'completed',
          finalBytes: 0,
          errorMessage: undefined,
        };
      } else {
        throw new Error(result.error || startErrorMessage);
      }
    }

    if (type === 'compress-tarzst' || type === 'CompressTarzst') {
      const sourcePaths = Array.isArray(config?.source_paths) ? config.source_paths : [];
      const destinationPath = String(config?.destination_path || '');
      const archiveName = String(config?.archive_name || 'archive');

      const result = await systemTarZstCompress(sourcePaths, destinationPath, archiveName);

      if (result.success) {
        return {
          jobId,
          status: 'completed',
          progress: 100,
          processedBytes: result.originalBytes ?? 0,
          totalBytes: result.originalBytes ?? 0,
          speedBytesPerSec: 0,
          elapsedMs: 0,
          etaMs: null,
          currentItem: 'Terminé',
          currentStage: 'completed',
          finalBytes: result.finalBytes ?? 0,
          errorMessage: undefined,
        };
      } else {
        throw new Error(result.error || startErrorMessage);
      }
    }

    if (type === 'extract-tarzst' || type === 'ExtractTarzst') {
      const archivePath = String(config?.archive_path || '');
      const destinationPath = String(config?.destination_path || '');

      const result = await systemTarZstExtract(archivePath, destinationPath);

      if (result.success) {
        return {
          jobId,
          status: 'completed',
          progress: 100,
          processedBytes: result.originalBytes ?? 0,
          totalBytes: result.originalBytes ?? 0,
          speedBytesPerSec: 0,
          elapsedMs: 0,
          etaMs: null,
          currentItem: 'Terminé',
          currentStage: 'completed',
          finalBytes: 0,
          errorMessage: undefined,
        };
      } else {
        throw new Error(result.error || startErrorMessage);
      }
    }

    // Unknown type, throw error
    throw new Error(startErrorMessage);
  }

  async compress(
    request: CompressionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal,
  ): Promise<JobResult> {
    return this.startJob(
      request.id,
      {
        type: 'compress',
        format: request.format,
        level: request.level,
        source_paths: request.entries.map((e) => normalizePathFromSelection(e as any)),
        destination_path: request.destinationPath,
        archive_name: request.archiveName,
        preserve_structure: request.preserveStructure,
        include_hidden_files: request.includeHiddenFiles,
      },
      onProgress,
      signal,
      'Échec du démarrage de la compression',
    );
  }

  async extract(
    request: ExtractionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal,
  ): Promise<JobResult> {
    const archivePath = (request.archiveInfo as any).sourcePath || request.archiveInfo.fileName;
    return this.startJob(
      request.id,
      {
        type: 'extract',
        archive_path: archivePath,
        destination_path: request.destinationPath,
        selected_paths: request.selectedPaths,
        conflict_policy: request.conflictPolicy,
        extract_all: request.extractAll,
      },
      onProgress,
      signal,
      "Échec du démarrage de l'extraction",
    );
  }

  async compressTarzst(
    request: CompressionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal,
  ): Promise<JobResult> {
    return this.startJob(
      request.id,
      {
        type: 'compress-tarzst',
        format: request.format,
        level: request.level,
        source_paths: request.entries.map((e) => normalizePathFromSelection(e as any)),
        destination_path: request.destinationPath,
        archive_name: request.archiveName,
      },
      onProgress,
      signal,
      'Échec du démarrage de la compression TAR.ZST',
    );
  }

  async extractTarzst(
    request: ExtractionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal,
  ): Promise<JobResult> {
    const archivePath = (request.archiveInfo as any).sourcePath || request.archiveInfo.fileName;
    return this.startJob(
      request.id,
      {
        type: 'extract-tarzst',
        archive_path: archivePath,
        destination_path: request.destinationPath,
      },
      onProgress,
      signal,
      "Échec du démarrage de l'extraction TAR.ZST",
    );
  }

  async cancel(jobId: string): Promise<void> {
    await window.electronAPI.archiveWorker.cancelJob(jobId);
  }

  async getJobStatus(jobId: string): Promise<JobStatus> {
    const result = await window.electronAPI.archiveWorker.getJobStatus(jobId);
    return (result?.status || 'pending') as JobStatus;
  }

  private cleanup(jobId: string) {
    this.progressCallbacks.delete(jobId);
    this.completionCallbacks.delete(jobId);
    this.errorCallbacks.delete(jobId);
  }
}

export const archiveService: ArchiveService = new ElectronArchiveService();

if (typeof window !== 'undefined') {
  (window as any).__archiveService = archiveService;
}