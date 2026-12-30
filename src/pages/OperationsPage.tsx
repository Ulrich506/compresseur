/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Activity, ArrowLeft, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { OperationDetailModal } from '../components/OperationDetailModal';
import { OperationRow } from '../components/OperationRow';
import { useArchive } from '../hooks/useArchive';
import type { OperationJob } from '../../shared/contracts';
import { formatBytes, isJobActive, isJobRunning } from '../utils/formatters';
import { t } from '../../shared/i18n';

type JobFilter = 'all' | 'active' | 'completed' | 'issues';

export function OperationsPage() {
  const {
    jobs,
    cancelJob,
    retryJob,
    clearFinishedJobs,
    openResult,
    setActiveSection,
  } = useArchive();

  const [filter, setFilter] = useState<JobFilter>('all');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const selectedJob: OperationJob | null = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) || null,
    [jobs, selectedJobId]
  );

  const counts = useMemo(() => {
    const active = jobs.filter((j) => isJobActive(j.status)).length;
    const running = jobs.filter((j) => isJobRunning(j.status)).length;
    const completed = jobs.filter((j) => j.status === 'completed').length;
    const issues = jobs.filter((j) => j.status === 'error' || j.status === 'cancelled').length;
    const processedBytes = jobs.reduce((acc, j) => acc + j.processedBytes, 0);
    return { total: jobs.length, active, running, waiting: active - running, completed, issues, processedBytes };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    switch (filter) {
      case 'active':
        return jobs.filter((j) => isJobActive(j.status));
      case 'completed':
        return jobs.filter((j) => j.status === 'completed');
      case 'issues':
        return jobs.filter((j) => j.status === 'error' || j.status === 'cancelled');
      default:
        return jobs;
    }
  }, [filter, jobs]);

  const hasFinished = counts.completed > 0 || counts.issues > 0;

  return (
    <div className="space-y-5">
      {/* Bandeau de synthèse minimaliste */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            label: counts.waiting > 0 ? t('En cours · {0} en attente', counts.waiting) : t('En cours'),
            value: String(counts.running),
          },
          { label: t('Terminées'), value: String(counts.completed) },
          { label: t('Erreurs / Annulées'), value: String(counts.issues) },
          { label: t('Volume traité'), value: formatBytes(counts.processedBytes) },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-4 py-3.5"
          >
            <p className="text-[12px] text-slate-500 dark:text-[#768396]">{metric.label}</p>
            <p className="mt-1 text-[20px] font-semibold font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
              {metric.value}
            </p>
          </div>
        ))}
      </div>

      {/* Filtres et actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] self-start">
          {(
            [
              { id: 'all', label: t('Toutes ({0})', counts.total) },
              { id: 'active', label: t('Actives ({0})', counts.active) },
              { id: 'completed', label: t('Terminées ({0})', counts.completed) },
              { id: 'issues', label: t('Alertes ({0})', counts.issues) },
            ] as Array<{ id: JobFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                filter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {hasFinished && (
          <button
            type="button"
            onClick={clearFinishedJobs}
            className="inline-flex items-center gap-1.5 self-start sm:self-center px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] text-[12.5px] font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('Effacer les opérations terminées')}</span>
          </button>
        )}
      </div>

      {/* Liste des opérations ou état vide */}
      {filteredJobs.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-6 py-16 text-center">
          <div className="w-11 h-11 mx-auto mb-3.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#10151C] flex items-center justify-center text-slate-400 dark:text-[#768396]">
            <Activity className="w-5 h-5" />
          </div>
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
            {jobs.length === 0
              ? t('Aucune opération en cours')
              : t('Aucune opération dans cette vue')}
          </h2>
          <p className="mt-1.5 text-[13px] text-slate-500 dark:text-[#768396] max-w-md mx-auto">
            {jobs.length === 0
              ? t('Lancez une compression ou une extraction depuis l’Accueil pour suivre son avancement en temps réel.')
              : t('Modifiez le filtre sélectionné pour afficher les autres opérations de la session.')}
          </p>
          {jobs.length === 0 && (
            <button
              type="button"
              onClick={() => setActiveSection('home')}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('Aller à l’Accueil')}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredJobs.map((job) => (
            <OperationRow
              key={job.id}
              job={job}
              onCancel={cancelJob}
              onRetry={retryJob}
              onInspect={(item) => setSelectedJobId(item.id)}
              onOpenFolder={openResult}
            />
          ))}
        </div>
      )}

      <OperationDetailModal
        job={selectedJob}
        onClose={() => setSelectedJobId(null)}
        onOpenFolder={openResult}
        onRetry={retryJob}
      />
    </div>
  );
}
