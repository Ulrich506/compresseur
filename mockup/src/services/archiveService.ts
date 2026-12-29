/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Service de compression/décompression simulé.
 * Implémente l'interface ArchiveService destinée à être remplacée à terme
 * par une implémentation Electron IPC + moteur natif Rust.
 */

import { buildSimulatedTreeForLocalArchive, FORMAT_DEFINITIONS } from '../data/demoData';
import {
  ArchiveInfo,
  ArchiveService,
  CompressionRequest,
  DemoArchivePreset,
  ExtractionRequest,
  JobProgressUpdate,
  JobResult,
  JobStatus,
} from '../types/archive';
import {
  collectTreeStats,
  getExtensionForFormat,
  inferFormatFromFilename,
  joinDestination,
  stripArchiveExtension,
} from '../utils/formatters';

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Opération annulée', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      cleanup();
      reject(new DOMException('Opération annulée', 'AbortError'));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isPreset(source: File | DemoArchivePreset): source is DemoArchivePreset {
  return 'info' in source && 'label' in source;
}

export class MockArchiveService implements ArchiveService {
  private readonly statuses = new Map<string, JobStatus>();
  private readonly cancelledIds = new Set<string>();

  async inspectArchive(source: File | DemoArchivePreset): Promise<ArchiveInfo> {
    await delay(320);

    if (isPreset(source)) {
      return source.info;
    }

    const format = inferFormatFromFilename(source.name);
    const rootNodes = buildSimulatedTreeForLocalArchive(source);
    const stats = collectTreeStats(rootNodes);

    return {
      id: `local-arch-${Date.now()}`,
      fileName: source.name,
      format,
      sizeBytes: source.size,
      uncompressedBytes: stats.totalBytes,
      fileCount: stats.fileCount,
      folderCount: stats.folderCount,
      rootNodes,
      createdAt: new Date(source.lastModified || Date.now()).toISOString(),
      source: 'local',
      note: 'Métadonnées lues localement. L’arborescence détaillée est simulée tant que le moteur Rust n’est pas intégré.',
      isSimulatedTree: true,
    };
  }

  async compress(
    request: CompressionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<JobResult> {
    const startTime = performance.now();
    const totalBytes = Math.max(
      request.entries.reduce((acc, item) => acc + item.sizeBytes, 0),
      1_200_000
    );
    const formatDef =
      FORMAT_DEFINITIONS.find((f) => f.id === request.format) || FORMAT_DEFINITIONS[0];
    const ratio = formatDef.estimatedRatio[request.level];
    const speedFactor = formatDef.speedMultiplier[request.level];
    const expectedFinalBytes = Math.max(1024, Math.round(totalBytes * ratio));
    const ext = getExtensionForFormat(request.format);
    const outputFileName = request.archiveName.toLowerCase().endsWith(ext)
      ? request.archiveName
      : `${request.archiveName}${ext}`;
    const outputPath = joinDestination(request.destinationPath, outputFileName);

    const entryNames =
      request.entries.length > 0 ? request.entries.map((e) => e.relativePath) : ['selection'];

    const setStatus = (status: JobStatus) => {
      this.statuses.set(request.id, status);
    };

    try {
      // Étape 1 : En attente courte
      setStatus('pending');
      onProgress({
        jobId: request.id,
        status: 'pending',
        progress: 0,
        processedBytes: 0,
        totalBytes,
        speedBytesPerSec: 0,
        elapsedMs: 0,
        etaMs: null,
        currentItem: 'Préparation de la file de traitement…',
      });
      await delay(300, signal);

      if (this.cancelledIds.has(request.id) || signal.aborted) {
        throw new DOMException('Annulé', 'AbortError');
      }

      // Étape 2 : Analyse
      setStatus('analyzing');
      const analyzeSteps = 4;
      for (let i = 1; i <= analyzeSteps; i += 1) {
        await delay(260, signal);
        const elapsedMs = performance.now() - startTime;
        const pct = Math.min(10, Math.round((i / analyzeSteps) * 10));
        onProgress({
          jobId: request.id,
          status: 'analyzing',
          progress: pct,
          processedBytes: 0,
          totalBytes,
          speedBytesPerSec: 0,
          elapsedMs,
          etaMs: null,
          currentItem:
            i < analyzeSteps
              ? `Analyse de la structure (${entryNames[(i - 1) % entryNames.length]})`
              : 'Inventaire des fichiers cachés et dossiers techniques terminé',
        });
      }

      // Étape 3 : Traitement (progression fluide jusqu'à 92% max avant vérification)
      setStatus('processing');
      const baseSteps = Math.max(18, Math.round(24 / speedFactor));
      const stepDelay = Math.max(110, Math.round(160 / speedFactor));

      for (let step = 1; step <= baseSteps; step += 1) {
        await delay(stepDelay, signal);

        if (request.simulateError && step === Math.floor(baseSteps * 0.58)) {
          setStatus('error');
          const elapsedMs = performance.now() - startTime;
          const errorMessage =
            'Erreur simulée d’écriture dans le répertoire temporaire (espace disque insuffisant ou droit refusé). Aucune archive partielle n’a été publiée.';
          onProgress({
            jobId: request.id,
            status: 'error',
            progress: Math.round(10 + (step / baseSteps) * 82),
            processedBytes: Math.round(totalBytes * (step / baseSteps)),
            totalBytes,
            speedBytesPerSec: 0,
            elapsedMs,
            etaMs: null,
            currentItem: 'Échec du traitement',
            errorMessage,
          });
          return {
            jobId: request.id,
            status: 'error',
            outputPath,
            originalBytes: totalBytes,
            finalBytes: 0,
            elapsedMs,
            errorMessage,
            simulated: true,
          };
        }

        const ratioDone = step / baseSteps;
        const processedBytes = Math.round(totalBytes * ratioDone);
        const progress = Math.min(92, Math.round(10 + ratioDone * 82));
        const elapsedMs = performance.now() - startTime;
        const effectiveSeconds = Math.max(0.25, elapsedMs / 1000);
        const speedBytesPerSec = Math.round(processedBytes / effectiveSeconds);
        const remainingBytes = Math.max(0, totalBytes - processedBytes);
        const etaMs =
          speedBytesPerSec > 0 ? Math.round((remainingBytes / speedBytesPerSec) * 1000) + 900 : null;
        const currentEntry = entryNames[step % entryNames.length];

        onProgress({
          jobId: request.id,
          status: 'processing',
          progress,
          processedBytes,
          totalBytes,
          speedBytesPerSec,
          elapsedMs,
          etaMs,
          currentItem: currentEntry,
        });
      }

      // Étape 4 : Vérification (93% -> 99%, jamais 100% avant la fin réelle)
      setStatus('verifying');
      const verifySteps = 3;
      for (let v = 1; v <= verifySteps; v += 1) {
        await delay(310, signal);
        const elapsedMs = performance.now() - startTime;
        const progress = 92 + v * 2 + (v === verifySteps ? 1 : 0); // 94, 96, 99
        onProgress({
          jobId: request.id,
          status: 'verifying',
          progress: Math.min(99, progress),
          processedBytes: totalBytes,
          totalBytes,
          speedBytesPerSec: Math.round(totalBytes / Math.max(0.3, elapsedMs / 1000)),
          elapsedMs,
          etaMs: Math.max(0, (verifySteps - v) * 320),
          currentItem:
            v === 1
              ? 'Vérification de l’intégrité de l’archive temporaire…'
              : v === 2
              ? 'Contrôle de la structure et des sommes simulées…'
              : 'Finalisation dans le dossier de destination…',
        });
      }

      // Étape 5 : Terminé (100% uniquement ici)
      setStatus('completed');
      const elapsedMs = performance.now() - startTime;
      onProgress({
        jobId: request.id,
        status: 'completed',
        progress: 100,
        processedBytes: totalBytes,
        totalBytes,
        speedBytesPerSec: Math.round(totalBytes / Math.max(0.3, elapsedMs / 1000)),
        elapsedMs,
        etaMs: 0,
        currentItem: outputFileName,
        finalBytes: expectedFinalBytes,
      });

      return {
        jobId: request.id,
        status: 'completed',
        outputPath,
        originalBytes: totalBytes,
        finalBytes: expectedFinalBytes,
        elapsedMs,
        simulated: true,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('cancelled');
        const elapsedMs = performance.now() - startTime;
        onProgress({
          jobId: request.id,
          status: 'cancelled',
          progress: 0,
          processedBytes: 0,
          totalBytes,
          speedBytesPerSec: 0,
          elapsedMs,
          etaMs: null,
          currentItem: 'Opération annulée — fichiers temporaires nettoyés',
        });
        return {
          jobId: request.id,
          status: 'cancelled',
          outputPath,
          originalBytes: totalBytes,
          finalBytes: 0,
          elapsedMs,
          simulated: true,
        };
      }

      setStatus('error');
      const elapsedMs = performance.now() - startTime;
      const message = err instanceof Error ? err.message : 'Erreur inattendue simulée.';
      onProgress({
        jobId: request.id,
        status: 'error',
        progress: 0,
        processedBytes: 0,
        totalBytes,
        speedBytesPerSec: 0,
        elapsedMs,
        etaMs: null,
        currentItem: 'Erreur',
        errorMessage: message,
      });
      return {
        jobId: request.id,
        status: 'error',
        outputPath,
        originalBytes: totalBytes,
        finalBytes: 0,
        elapsedMs,
        errorMessage: message,
        simulated: true,
      };
    } finally {
      this.cancelledIds.delete(request.id);
    }
  }

  async extract(
    request: ExtractionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<JobResult> {
    const startTime = performance.now();
    const totalBytes = Math.max(request.selectedBytes, 600_000);
    const folderName = stripArchiveExtension(request.archiveInfo.fileName);
    const outputPath = joinDestination(request.destinationPath, folderName);
    const pathList =
      request.selectedPaths.length > 0
        ? request.selectedPaths
        : [request.archiveInfo.fileName];

    const setStatus = (status: JobStatus) => {
      this.statuses.set(request.id, status);
    };

    try {
      setStatus('pending');
      onProgress({
        jobId: request.id,
        status: 'pending',
        progress: 0,
        processedBytes: 0,
        totalBytes,
        speedBytesPerSec: 0,
        elapsedMs: 0,
        etaMs: null,
        currentItem: 'Mise en file de l’extraction…',
      });
      await delay(280, signal);

      setStatus('analyzing');
      for (let i = 1; i <= 3; i += 1) {
        await delay(250, signal);
        onProgress({
          jobId: request.id,
          status: 'analyzing',
          progress: i * 3,
          processedBytes: 0,
          totalBytes,
          speedBytesPerSec: 0,
          elapsedMs: performance.now() - startTime,
          etaMs: null,
          currentItem:
            i === 1
              ? 'Lecture de l’en-tête de l’archive…'
              : i === 2
              ? `Application de la politique de conflit : ${
                  request.conflictPolicy === 'rename'
                    ? 'Renommer'
                    : request.conflictPolicy === 'skip'
                    ? 'Ignorer'
                    : 'Remplacer'
                }`
              : 'Vérification du dossier de destination…',
        });
      }

      setStatus('processing');
      const totalSteps = 16;
      for (let step = 1; step <= totalSteps; step += 1) {
        await delay(145, signal);

        if (request.simulateError && step === 9) {
          setStatus('error');
          const elapsedMs = performance.now() - startTime;
          const errorMessage =
            'Erreur d’intégrité simulée lors de l’extraction (somme de contrôle invalide). Les fichiers incomplets ont été isolés.';
          onProgress({
            jobId: request.id,
            status: 'error',
            progress: Math.round(9 + (step / totalSteps) * 83),
            processedBytes: Math.round(totalBytes * (step / totalSteps)),
            totalBytes,
            speedBytesPerSec: 0,
            elapsedMs,
            etaMs: null,
            currentItem: 'Échec de l’extraction',
            errorMessage,
          });
          return {
            jobId: request.id,
            status: 'error',
            outputPath,
            originalBytes: request.archiveInfo.sizeBytes,
            finalBytes: 0,
            elapsedMs,
            errorMessage,
            simulated: true,
          };
        }

        const ratioDone = step / totalSteps;
        const processedBytes = Math.round(totalBytes * ratioDone);
        const progress = Math.min(92, Math.round(9 + ratioDone * 83));
        const elapsedMs = performance.now() - startTime;
        const speedBytesPerSec = Math.round(processedBytes / Math.max(0.25, elapsedMs / 1000));
        const remainingBytes = Math.max(0, totalBytes - processedBytes);
        const etaMs =
          speedBytesPerSec > 0 ? Math.round((remainingBytes / speedBytesPerSec) * 1000) + 800 : null;

        onProgress({
          jobId: request.id,
          status: 'processing',
          progress,
          processedBytes,
          totalBytes,
          speedBytesPerSec,
          elapsedMs,
          etaMs,
          currentItem: pathList[step % pathList.length],
        });
      }

      setStatus('verifying');
      for (let v = 1; v <= 3; v += 1) {
        await delay(270, signal);
        onProgress({
          jobId: request.id,
          status: 'verifying',
          progress: Math.min(99, 92 + v * 2 + (v === 3 ? 1 : 0)),
          processedBytes: totalBytes,
          totalBytes,
          speedBytesPerSec: Math.round(totalBytes / Math.max(0.3, (performance.now() - startTime) / 1000)),
          elapsedMs: performance.now() - startTime,
          etaMs: Math.max(0, (3 - v) * 280),
          currentItem:
            v === 1
              ? 'Vérification des fichiers extraits…'
              : v === 2
              ? 'Restauration des droits et chemins relatifs…'
              : 'Finalisation dans le dossier de destination…',
        });
      }

      setStatus('completed');
      const elapsedMs = performance.now() - startTime;
      onProgress({
        jobId: request.id,
        status: 'completed',
        progress: 100,
        processedBytes: totalBytes,
        totalBytes,
        speedBytesPerSec: Math.round(totalBytes / Math.max(0.3, elapsedMs / 1000)),
        elapsedMs,
        etaMs: 0,
        currentItem: folderName,
        finalBytes: totalBytes,
      });

      return {
        jobId: request.id,
        status: 'completed',
        outputPath,
        originalBytes: request.archiveInfo.sizeBytes,
        finalBytes: totalBytes,
        elapsedMs,
        simulated: true,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('cancelled');
        const elapsedMs = performance.now() - startTime;
        onProgress({
          jobId: request.id,
          status: 'cancelled',
          progress: 0,
          processedBytes: 0,
          totalBytes,
          speedBytesPerSec: 0,
          elapsedMs,
          etaMs: null,
          currentItem: 'Extraction annulée — aucune donnée partielle conservée',
        });
        return {
          jobId: request.id,
          status: 'cancelled',
          outputPath,
          originalBytes: request.archiveInfo.sizeBytes,
          finalBytes: 0,
          elapsedMs,
          simulated: true,
        };
      }

      setStatus('error');
      const elapsedMs = performance.now() - startTime;
      const message = err instanceof Error ? err.message : 'Erreur inattendue simulée.';
      return {
        jobId: request.id,
        status: 'error',
        outputPath,
        originalBytes: request.archiveInfo.sizeBytes,
        finalBytes: 0,
        elapsedMs,
        errorMessage: message,
        simulated: true,
      };
    } finally {
      this.cancelledIds.delete(request.id);
    }
  }

  async cancel(jobId: string): Promise<void> {
    this.cancelledIds.add(jobId);
    this.statuses.set(jobId, 'cancelled');
  }

  async getJobStatus(jobId: string): Promise<JobStatus> {
    return this.statuses.get(jobId) ?? 'pending';
  }
}

export const archiveService: ArchiveService = new MockArchiveService();
