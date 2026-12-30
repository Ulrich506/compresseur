/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Vue de l'état détenu par le processus principal : opérations, historique et
 * paramètres n'ont pas d'autre source de vérité que lui.
 */

import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isFinalStatus,
  type AppInfo,
  type AppSettings,
  type CompressionRequest,
  type ExtractionRequest,
  type HistoryEntry,
  type JobType,
  type OperationJob,
} from '../../shared/contracts';
import { errorCode, errorMessage, type ArchiveService } from '../services/archiveService';
import { isJobActive } from '../utils/formatters';
import { setLanguage, t, translateMessage } from '../../shared/i18n';

export type AppSection = 'home' | 'operations' | 'history' | 'settings';
export type HomeMode = 'compress' | 'extract';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

/** Résultat ouvrable : une opération ou une entrée d'historique. */
export type OpenableResult = { type: JobType; outputPath: string };

export interface ArchiveContextValue {
  service: ArchiveService;
  activeSection: AppSection;
  setActiveSection: (section: AppSection) => void;
  homeMode: HomeMode;
  setHomeMode: (mode: HomeMode) => void;
  settings: AppSettings;
  updateSettings: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<boolean>;
  resetSettings: () => void;
  appInfo: AppInfo | null;
  jobs: OperationJob[];
  activeJobsCount: number;
  history: HistoryEntry[];
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (toast: Omit<ToastMessage, 'id'>) => void;
  startCompression: (request: CompressionRequest) => Promise<boolean>;
  startExtraction: (request: ExtractionRequest) => Promise<boolean>;
  cancelJob: (jobId: string) => void;
  retryJob: (jobId: string) => void;
  /** Opération à relancer dont le mot de passe doit être ressaisi. */
  passwordRetry: OperationJob | null;
  submitPasswordRetry: (password: string | null) => void;
  clearFinishedJobs: () => void;
  openResult: (result: OpenableResult) => void;
  deleteHistoryEntry: (id: string) => void;
  clearHistory: () => void;
  refreshHistory: () => void;
  cleanTemporaryFiles: () => void;
}

export const ArchiveContext = createContext<ArchiveContextValue | null>(null);

let toastSequence = 0;

export function ArchiveProvider({ service, children }: { service: ArchiveService; children: React.ReactNode }) {
  const [activeSection, setActiveSection] = useState<AppSection>('home');
  const [homeMode, setHomeMode] = useState<HomeMode>('compress');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [jobs, setJobs] = useState<OperationJob[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [passwordRetry, setPasswordRetry] = useState<OperationJob | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);

  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  // Avant le rendu des enfants : tous relisent leurs textes dans la nouvelle langue.
  if (settings) setLanguage(settings.language);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    window.clearTimeout(toastTimersRef.current.get(id));
    toastTimersRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      if (settingsRef.current?.notificationsEnabled === false && toast.tone !== 'error') return;
      toastSequence += 1;
      const id = `toast-${toastSequence}`;
      setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
      toastTimersRef.current.set(
        id,
        window.setTimeout(() => dismissToast(id), toast.tone === 'error' ? 9000 : 5200)
      );
    },
    [dismissToast]
  );

  const notifyError = useCallback(
    (title: string, error: unknown) => notify({ title, description: errorMessage(error), tone: 'error' }),
    [notify]
  );

  const loadHistory = useCallback(async () => setHistory(await service.getHistory()), [service]);

  const openResult = useCallback(
    (result: OpenableResult) => {
      const action =
        result.type === 'compress' ? service.revealPath(result.outputPath) : service.openPath(result.outputPath).catch((error) => {
          // Une extraction peut ne produire qu'un seul fichier : il est alors montré.
          if (errorCode(error) === 'INVALID_REQUEST') return service.revealPath(result.outputPath);
          throw error;
        });
      action.catch((error) => notifyError(t('Impossible d’ouvrir le résultat'), error));
    },
    [notifyError, service]
  );

  const announceEnd = useCallback(
    (job: OperationJob) => {
      const compress = job.type === 'compress';
      if (job.status === 'completed') {
        notify({
          title: t(compress ? 'Compression terminée' : 'Extraction terminée'),
          description: `${job.name} — ${job.destinationPath}`,
          tone: job.warnings.length > 0 ? 'warning' : 'success',
          actionLabel: t('Ouvrir le dossier'),
          onAction: () => openResult(job),
        });
        if (settingsRef.current?.afterOperation === 'open_destination') openResult(job);
      } else if (job.status === 'error') {
        notify({
          title: job.type === 'compress' ? t('Échec de la compression') : t('Échec de l’extraction'),
          description: `${job.name} — ${translateMessage(job.error?.message ?? '')}`,
          tone: 'error',
          actionLabel: t('Opérations'),
          onAction: () => setActiveSection('operations'),
        });
      } else {
        notify({ title: t(compress ? 'Compression annulée' : 'Extraction annulée'), description: t('{0} — aucun fichier partiel conservé.', job.name), tone: 'warning' });
      }
    },
    [notify, openResult]
  );

  // Abonnement avant la lecture initiale : aucun changement d'état n'est perdu.
  useEffect(() => {
    const finished = new Set<string>();
    const unsubscribe = service.subscribeToJobEvents((job) => {
      setJobs((prev) => (prev.some((j) => j.id === job.id) ? prev.map((j) => (j.id === job.id ? job : j)) : [job, ...prev]));
      if (isFinalStatus(job.status) && !finished.has(job.id)) {
        finished.add(job.id);
        announceEnd(job);
        loadHistory().catch(() => {});
      }
    });
    Promise.all([service.getSettings(), service.getAppInfo(), service.getJobs()])
      .then(([loadedSettings, info, currentJobs]) => {
        setSettings(loadedSettings);
        setAppInfo(info);
        setJobs(currentJobs);
      })
      .catch((error) => setStartupError(errorMessage(error)));
    loadHistory().catch((error) => notifyError(t('Historique indisponible'), error));
    return unsubscribe;
  }, [announceEnd, loadHistory, notifyError, service]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (!settings) return;
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    document.documentElement.lang = settings.language;
  }, [settings]);

  const announceStart = useCallback(
    (job: OperationJob) => {
      if (settingsRef.current?.afterOperation === 'open_operations') {
        setActiveSection('operations');
        return;
      }
      notify({
        title: job.type === 'compress' ? t('Compression lancée') : t('Extraction lancée'),
        description: job.status === 'pending' ? t('{0} — en file d’attente.', job.name) : job.name,
        tone: 'info',
        actionLabel: t('Voir'),
        onAction: () => setActiveSection('operations'),
      });
    },
    [notify]
  );

  const launch = useCallback(
    async (title: string, start: () => Promise<OperationJob>): Promise<boolean> => {
      try {
        announceStart(await start());
        return true;
      } catch (error) {
        notifyError(title, error);
        return false;
      }
    },
    [announceStart, notifyError]
  );

  const startCompression = useCallback(
    (request: CompressionRequest) => launch(t('Compression impossible'), () => service.startCompression(request)),
    [launch, service]
  );
  const startExtraction = useCallback(
    (request: ExtractionRequest) => launch(t('Extraction impossible'), () => service.startExtraction(request)),
    [launch, service]
  );

  const cancelJob = useCallback(
    (jobId: string) => {
      service.cancelJob(jobId).catch((error) => notifyError(t('Annulation impossible'), error));
    },
    [notifyError, service]
  );

  const retryJob = useCallback(
    (jobId: string) => {
      service.retryJob(jobId).then(announceStart, (error) => {
        const job = jobs.find((item) => item.id === jobId);
        if (errorCode(error) === 'PASSWORD_REQUIRED' && job) setPasswordRetry(job);
        else notifyError(t('Impossible de recommencer'), error);
      });
    },
    [announceStart, jobs, notifyError, service]
  );

  const submitPasswordRetry = useCallback(
    (password: string | null) => {
      const job = passwordRetry;
      setPasswordRetry(null);
      if (job && password) void launch(t('Impossible de recommencer'), () => service.retryJob(job.id, password));
    },
    [launch, passwordRetry, service]
  );

  const clearFinishedJobs = useCallback(() => {
    service.clearFinishedJobs().then(setJobs, (error) => notifyError(t('Action impossible'), error));
  }, [notifyError, service]);

  const deleteHistoryEntry = useCallback(
    (id: string) => {
      service
        .deleteHistoryEntry(id)
        .then(loadHistory)
        .then(
          () =>
            notify({
              title: t('Entrée retirée de l’historique'),
              description: t('Le fichier correspondant sur le disque n’a pas été modifié.'),
              tone: 'info',
            }),
          (error) => notifyError(t('Suppression impossible'), error)
        );
    },
    [loadHistory, notify, notifyError, service]
  );

  const clearHistory = useCallback(() => {
    service
      .clearHistory()
      .then(loadHistory)
      .then(
        () =>
          notify({
            title: t('Historique vidé'),
            description: t('Les archives et fichiers originaux restent intacts.'),
            tone: 'info',
          }),
        (error) => notifyError(t('Suppression impossible'), error)
      );
  }, [loadHistory, notify, notifyError, service]);

  const refreshHistory = useCallback(() => {
    loadHistory().then(
      () => notify({ title: t('Historique actualisé'), tone: 'info' }),
      (error) => notifyError(t('Historique indisponible'), error)
    );
  }, [loadHistory, notify, notifyError]);

  const updateSettings = useCallback(
    async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      try {
        setSettings(await service.updateSettings({ [key]: value }));
        // Une notification déjà affichée resterait dans l'ancienne langue.
        if (key === 'language') setToasts([]);
        return true;
      } catch (error) {
        notifyError(t('Paramètre non enregistré'), error);
        return false;
      }
    },
    [notifyError, service]
  );

  const resetSettings = useCallback(() => {
    service.resetSettings().then(
      (next) => {
        setSettings(next);
        notify({
          title: t('Paramètres réinitialisés'),
          description: t('L’historique et vos fichiers n’ont pas été modifiés.'),
          tone: 'info',
        });
      },
      (error) => notifyError(t('Réinitialisation impossible'), error)
    );
  }, [notify, notifyError, service]);

  const cleanTemporaryFiles = useCallback(() => {
    service.cleanTemporaryFiles().then(
      ({ deletedCount, skipped }) =>
        notify({
          title: deletedCount > 0 ? t('Nettoyage terminé') : t('Rien à nettoyer'),
          description:
            skipped.length > 0
              ? t('{0} élément(s) supprimé(s), {1} laissé(s) en place par prudence.', deletedCount, skipped.length)
              : deletedCount > 0
                ? t('{0} élément(s) temporaire(s) de Project Archive supprimé(s).', deletedCount)
                : t('Aucun fichier temporaire abandonné.'),
          tone: skipped.length > 0 ? 'warning' : 'success',
        }),
      (error) => notifyError(t('Nettoyage impossible'), error)
    );
  }, [notify, notifyError, service]);

  const activeJobsCount = useMemo(() => jobs.filter((job) => isJobActive(job.status)).length, [jobs]);

  if (!settings) {
    return (
      <div className="flex h-screen items-center justify-center p-8 text-center text-[13.5px] text-slate-500 dark:text-[#768396]">
        {startupError ? t('Project Archive n’a pas pu démarrer : {0}', startupError) : null}
      </div>
    );
  }

  return (
    <ArchiveContext.Provider
      value={{
        service,
        activeSection,
        setActiveSection,
        homeMode,
        setHomeMode,
        settings,
        updateSettings,
        resetSettings,
        appInfo,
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
        passwordRetry,
        submitPasswordRetry,
        clearFinishedJobs,
        openResult,
        deleteHistoryEntry,
        clearHistory,
        refreshHistory,
        cleanTemporaryFiles,
      }}
    >
      {children}
    </ArchiveContext.Provider>
  );
}
