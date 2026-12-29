/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SETTINGS } from '../data/demoData';
import { archiveService } from '../services/archiveService';
import {
  AppSection,
  AppSettings,
  CompressionRequest,
  ExtractionRequest,
  HistoryEntry,
  HomeMode,
  JobProgressUpdate,
  OperationJob,
  StageTimestamp,
  ToastMessage,
} from '../types/archive';
import {
  createId,
  getExtensionForFormat,
  getJobStatusLabel,
  isJobActive,
  joinDestination,
  stripArchiveExtension,
} from '../utils/formatters';

export interface ArchiveContextValue {
  activeSection: AppSection;
  setActiveSection: (section: AppSection) => void;
  homeMode: HomeMode;
  setHomeMode: (mode: HomeMode) => void;
  settings: AppSettings;
  updateSettings: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  resetSettings: () => void;
  jobs: OperationJob[];
  activeJobsCount: number;
  history: HistoryEntry[];
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (toast: Omit<ToastMessage, 'id'>) => void;
  startCompression: (request: Omit<CompressionRequest, 'id'>) => string;
  startExtraction: (request: Omit<ExtractionRequest, 'id'>) => string;
  cancelJob: (jobId: string) => void;
  retryJob: (jobId: string) => void;
  clearFinishedJobs: () => void;
  openDestination: (path: string) => void;
  deleteHistoryEntry: (id: string) => void;
  clearHistory: () => void;
}

export const ArchiveContext = createContext<ArchiveContextValue | null>(null);

export function ArchiveProvider({ children }: { children: React.ReactNode }) {
  const [activeSection, setActiveSection] = useState<AppSection>('home');
  const [homeMode, setHomeMode] = useState<HomeMode>('compress');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [jobs, setJobs] = useState<OperationJob[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  // Synchronise le thème clair/sombre sur <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings]);

  // Nettoyage des timers et contrôleurs au démontage
  useEffect(() => {
    const controllers = abortControllersRef.current;
    const timers = toastTimersRef.current;
    return () => {
      controllers.forEach((ctrl) => ctrl.abort());
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      if (!settings.notificationsEnabled && toast.tone !== 'error') {
        return;
      }
      const id = createId('toast');
      setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, 5200);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast, settings.notificationsEnabled]
  );

  const appendHistory = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => [entry, ...prev]);
  }, []);

  const applyProgressUpdate = useCallback((update: JobProgressUpdate) => {
    setJobs((prev) =>
      prev.map((job) => {
        if (job.id !== update.jobId) return job;
        const alreadyHasStage = job.stages.some((s) => s.status === update.status);
        const stages: StageTimestamp[] = alreadyHasStage
          ? job.stages
          : [
              ...job.stages,
              {
                status: update.status,
                timestamp: new Date().toISOString(),
                label: getJobStatusLabel(update.status),
              },
            ];

        return {
          ...job,
          status: update.status,
          progress: update.progress,
          processedBytes: update.processedBytes,
          totalBytes: update.totalBytes,
          speedBytesPerSec: update.speedBytesPerSec,
          elapsedMs: update.elapsedMs,
          etaMs: update.etaMs,
          currentItem: update.currentItem,
          errorMessage: update.errorMessage ?? job.errorMessage,
          finalBytes: update.finalBytes ?? job.finalBytes,
          completedAt:
            update.status === 'completed' ||
            update.status === 'cancelled' ||
            update.status === 'error'
              ? new Date().toISOString()
              : job.completedAt,
          stages,
        };
      })
    );
  }, []);

  const runCompressionJob = useCallback(
    (fullRequest: CompressionRequest, jobRecord: OperationJob) => {
      const controller = new AbortController();
      abortControllersRef.current.set(fullRequest.id, controller);

      setJobs((prev) => [jobRecord, ...prev]);

      if (settings.afterOperation === 'open_operations') {
        setActiveSection('operations');
      } else {
        notify({
          title: 'Compression lancée',
          description: `${jobRecord.name} — en cours de traitement.`,
          tone: 'info',
          actionLabel: 'Voir',
          onAction: () => setActiveSection('operations'),
        });
      }

      archiveService
        .compress(fullRequest, applyProgressUpdate, controller.signal)
        .then((result) => {
          abortControllersRef.current.delete(fullRequest.id);

          const entry: HistoryEntry = {
            id: createId('hist'),
            jobId: fullRequest.id,
            name: jobRecord.name,
            type: 'compress',
            format: fullRequest.format,
            level: fullRequest.level,
            date: new Date().toISOString(),
            durationMs: result.elapsedMs,
            originalBytes: result.originalBytes,
            finalBytes: result.finalBytes,
            status: result.status,
            destinationPath: fullRequest.destinationPath,
            outputPath: result.outputPath,
            itemCount: jobRecord.itemCount,
            folderCount: jobRecord.folderCount,
            errorMessage: result.errorMessage,
            sourceSummary: jobRecord.sourceSummary,
          };
          appendHistory(entry);

          if (result.status === 'completed') {
            notify({
              title: 'Compression terminée',
              description: `${jobRecord.name} est prêt dans ${fullRequest.destinationPath}.`,
              tone: 'success',
              actionLabel: 'Historique',
              onAction: () => setActiveSection('history'),
            });
          } else if (result.status === 'error') {
            notify({
              title: 'Erreur de compression',
              description: jobRecord.name,
              tone: 'error',
              actionLabel: 'Opérations',
              onAction: () => setActiveSection('operations'),
            });
          } else {
            notify({
              title: 'Compression annulée',
              description: `${jobRecord.name} — aucun fichier final conservé.`,
              tone: 'warning',
            });
          }
        });
    },
    [appendHistory, applyProgressUpdate, notify, settings.afterOperation]
  );

  const startCompression = useCallback(
    (request: Omit<CompressionRequest, 'id'>) => {
      const id = createId('job');
      const ext = getExtensionForFormat(request.format);
      const safeBase = request.archiveName.trim() || 'archive';
      const displayName = safeBase.toLowerCase().endsWith(ext) ? safeBase : `${safeBase}${ext}`;
      const outputPath = joinDestination(request.destinationPath, displayName);
      const totalBytes = Math.max(
        request.entries.reduce((acc, item) => acc + item.sizeBytes, 0),
        0
      );
      const itemCount = request.entries.reduce((acc, item) => acc + item.fileCount, 0);
      const folderCount = request.entries.reduce((acc, item) => acc + item.folderCount, 0);
      const now = new Date().toISOString();

      const fullRequest: CompressionRequest = { ...request, id, archiveName: safeBase };

      const jobRecord: OperationJob = {
        id,
        name: displayName,
        type: 'compress',
        format: request.format,
        level: request.level,
        status: 'pending',
        progress: 0,
        processedBytes: 0,
        totalBytes,
        speedBytesPerSec: 0,
        elapsedMs: 0,
        etaMs: null,
        currentItem: 'Initialisation…',
        destinationPath: request.destinationPath,
        outputPath,
        itemCount,
        folderCount,
        createdAt: now,
        tempDirectory: settings.tempDirectoryPath,
        stages: [{ status: 'pending', timestamp: now, label: 'En attente' }],
        sourceSummary: request.entries.slice(0, 6).map((e) => e.name),
        retryable: true,
        compressionRequest: fullRequest,
      };

      runCompressionJob(fullRequest, jobRecord);
      return id;
    },
    [runCompressionJob, settings.tempDirectoryPath]
  );

  const runExtractionJob = useCallback(
    (fullRequest: ExtractionRequest, jobRecord: OperationJob) => {
      const controller = new AbortController();
      abortControllersRef.current.set(fullRequest.id, controller);

      setJobs((prev) => [jobRecord, ...prev]);

      if (settings.afterOperation === 'open_operations') {
        setActiveSection('operations');
      } else {
        notify({
          title: 'Extraction lancée',
          description: `${jobRecord.name} — ${jobRecord.itemCount} élément(s) sélectionné(s).`,
          tone: 'info',
          actionLabel: 'Voir',
          onAction: () => setActiveSection('operations'),
        });
      }

      archiveService
        .extract(fullRequest, applyProgressUpdate, controller.signal)
        .then((result) => {
          abortControllersRef.current.delete(fullRequest.id);

          appendHistory({
            id: createId('hist'),
            jobId: fullRequest.id,
            name: jobRecord.name,
            type: 'extract',
            format: fullRequest.archiveInfo.format,
            conflictPolicy: fullRequest.conflictPolicy,
            date: new Date().toISOString(),
            durationMs: result.elapsedMs,
            originalBytes: result.originalBytes,
            finalBytes: result.finalBytes,
            status: result.status,
            destinationPath: fullRequest.destinationPath,
            outputPath: result.outputPath,
            itemCount: jobRecord.itemCount,
            folderCount: jobRecord.folderCount,
            errorMessage: result.errorMessage,
            sourceSummary: jobRecord.sourceSummary,
          });

          if (result.status === 'completed') {
            notify({
              title: 'Extraction terminée',
              description: `${jobRecord.itemCount} fichier(s) extraits vers ${fullRequest.destinationPath}.`,
              tone: 'success',
              actionLabel: 'Historique',
              onAction: () => setActiveSection('history'),
            });
          } else if (result.status === 'error') {
            notify({
              title: 'Erreur d\'extraction',
              description: jobRecord.name,
              tone: 'error',
              actionLabel: 'Operations',
              onAction: () => setActiveSection('operations'),
            });
          } else {
            notify({
              title: 'Extraction annulee',
              description: `${jobRecord.name} - fichiers temporaires supprimes.`,
              tone: 'warning',
            });
          }
        });
    },
    [appendHistory, applyProgressUpdate, notify, settings.afterOperation]
  );

  const startExtraction = useCallback(
    (request: Omit<ExtractionRequest, 'id'>) => {
      const id = createId('job');
      const now = new Date().toISOString();
      const folderName = stripArchiveExtension(request.archiveInfo.fileName);
      const outputPath = joinDestination(request.destinationPath, folderName);
      const fullRequest: ExtractionRequest = { ...request, id };

      const jobRecord: OperationJob = {
        id,
        name: request.archiveInfo.fileName,
        type: 'extract',
        format: request.archiveInfo.format,
        conflictPolicy: request.conflictPolicy,
        status: 'pending',
        progress: 0,
        processedBytes: 0,
        totalBytes: request.selectedBytes,
        speedBytesPerSec: 0,
        elapsedMs: 0,
        etaMs: null,
        currentItem: 'Initialisation…',
        destinationPath: request.destinationPath,
        outputPath,
        itemCount: request.selectedFileCount,
        folderCount: request.extractAll ? request.archiveInfo.folderCount : 0,
        createdAt: now,
        tempDirectory: settings.tempDirectoryPath,
        stages: [{ status: 'pending', timestamp: now, label: 'En attente' }],
        sourceSummary: request.extractAll
          ? ['Extraction complète de l’archive']
          : request.selectedPaths.slice(0, 5),
        retryable: true,
        extractionRequest: fullRequest,
      };

      runExtractionJob(fullRequest, jobRecord);
      return id;
    },
    [runExtractionJob, settings.tempDirectoryPath]
  );

  const cancelJob = useCallback(
    (jobId: string) => {
      const ctrl = abortControllersRef.current.get(jobId);
      if (ctrl) {
        archiveService.cancel(jobId).catch(() => {});
        ctrl.abort();
      }
    },
    []
  );

  const retryJob = useCallback(
    (jobId: string) => {
      const existing = jobs.find((j) => j.id === jobId);
      if (!existing) return;

      if (existing.type === 'compress' && existing.compressionRequest) {
        startCompression({
          ...existing.compressionRequest,
        });
      } else if (existing.type === 'extract' && existing.extractionRequest) {
        startExtraction({
          ...existing.extractionRequest,
        });
      }
    },
    [jobs, startCompression, startExtraction]
  );

  const clearFinishedJobs = useCallback(() => {
    setJobs((prev) => prev.filter((job) => isJobActive(job.status)));
  }, []);

  const openDestination = useCallback(
    async (path: string) => {
      const api = (window as any).electronAPI;
      try {
        if (api?.shell?.openPath) {
          const res = await api.shell.openPath(path);
          if (res?.success === false) throw new Error(res.error || 'openPath failed');
          return;
        }
        if (api?.shell?.showItemInFolder) {
          const res = await api.shell.showItemInFolder(path);
          if (res?.success === false) throw new Error(res.error || 'showItemInFolder failed');
          return;
        }
        notify({
          title: 'Ouverture du dossier indisponible',
          description: "L'ouverture native du dossier n'est pas disponible dans cet environnement.",
          tone: 'warning',
        });
      } catch (e) {
        notify({
          title: 'Impossible d’ouvrir le dossier',
          description: e instanceof Error ? e.message : String(e),
          tone: 'error',
        });
      }
    },
    [notify]
  );

  const deleteHistoryEntry = useCallback(
    (id: string) => {
      setHistory((prev) => prev.filter((entry) => entry.id !== id));
      notify({
        title: 'Entrée retirée de l’historique',
        description: 'Le fichier correspondant sur le disque n’a pas été modifié.',
        tone: 'info',
      });
    },
    [notify]
  );

  const clearHistory = useCallback(() => {
    setHistory([]);
    notify({
      title: 'Historique vidé',
      description: 'Les archives et fichiers originaux restent intacts.',
      tone: 'info',
    });
  }, [notify]);

  const updateSettings = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    notify({
      title: 'Paramètres réinitialisés',
      description: 'Les valeurs par défaut ont été restaurées.',
      tone: 'info',
    });
  }, [notify]);

  const activeJobsCount = useMemo(
    () => jobs.filter((job) => isJobActive(job.status)).length,
    [jobs]
  );

  const value = useMemo<ArchiveContextValue>(
    () => ({
      activeSection,
      setActiveSection,
      homeMode,
      setHomeMode,
      settings,
      updateSettings,
      resetSettings,
      jobs,
      activeJobsCount,
      history,
      toasts,
      dismissToast,
      notify,
      startCompression,
      startExtraction,
      cancelJob,
      retryJob,
      clearFinishedJobs,
      openDestination,
      deleteHistoryEntry,
      clearHistory,
    }),
    [
      activeSection,
      homeMode,
      settings,
      updateSettings,
      resetSettings,
      jobs,
      activeJobsCount,
      history,
      toasts,
      dismissToast,
      notify,
      startCompression,
      startExtraction,
      cancelJob,
      retryJob,
      clearFinishedJobs,
      openDestination,
      deleteHistoryEntry,
      clearHistory,
    ]
  );

  return <ArchiveContext.Provider value={value}>{children}</ArchiveContext.Provider>;
}
