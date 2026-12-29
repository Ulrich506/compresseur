/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Eye, FolderOpen, RotateCcw, Square } from 'lucide-react';
import type { OperationJob } from '../../shared/contracts';
import {
  formatBytes,
  formatDuration,
  formatSpeed,
  isJobActive,
} from '../utils/formatters';
import { StatusLabel } from './StatusLabel';

interface OperationRowProps {
  job: OperationJob;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onInspect: (job: OperationJob) => void;
  onOpenFolder: (job: OperationJob) => void;
}

export function OperationRow({
  job,
  onCancel,
  onRetry,
  onInspect,
  onOpenFolder,
}: OperationRowProps) {
  const active = isJobActive(job.status);
  const activity =
    job.status === 'pending'
      ? 'En file d’attente'
      : job.status === 'cancel_requested'
      ? 'Annulation en cours : arrêt au prochain point sûr'
      : job.phase === 'publishing'
      ? 'Publication du résultat'
      : active
      ? job.currentItem || 'Préparation…'
      : job.status === 'completed'
      ? job.outputPath
      : job.destinationPath;
  const progressFraction = Math.max(0, Math.min(1, job.progress / 100));

  const barColor =
    job.status === 'completed'
      ? 'bg-emerald-600 dark:bg-emerald-500'
      : job.status === 'error'
      ? 'bg-red-600 dark:bg-red-500'
      : job.status === 'cancelled' || job.status === 'cancel_requested'
      ? 'bg-amber-500 dark:bg-amber-400'
      : 'bg-blue-600 dark:bg-blue-500';

  return (
    <article className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-4 sm:p-5 space-y-3.5">
      {/* Ligne d'en-tête */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="text-[14.5px] font-semibold text-slate-900 dark:text-[#E6ECF2] truncate font-mono">
              {job.name}
            </h3>
            <span className="text-[12px] text-slate-500 dark:text-[#768396]">
              {job.type === 'compress' ? 'Compression' : 'Extraction'} ·{' '}
              {job.format.toUpperCase()}
            </span>
          </div>
          <p
            title={activity}
            className="mt-0.5 text-[12.5px] text-slate-500 dark:text-[#768396] truncate"
          >
            {activity}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <StatusLabel status={job.status} />
          <span className="text-[13px] font-mono font-medium tabular-nums text-slate-800 dark:text-[#E6ECF2] w-10 text-right">
            {job.progress}%
          </span>
        </div>
      </div>

      {/* Barre de progression GPU-composited */}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={job.progress}
        aria-label={`Progression de ${job.name}`}
        className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#1F2733] overflow-hidden"
      >
        <div
          className={`h-full w-full progress-fill rounded-full ${barColor}`}
          style={{ transform: `scaleX(${progressFraction})` }}
        />
      </div>

      {/* Message d'erreur explicite si applicable */}
      {job.status === 'error' && job.error && (
        <p className="text-[12.5px] text-red-700 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/50 rounded-md px-3 py-2">
          {job.error.message}
        </p>
      )}

      {job.warnings.length > 0 && (
        <p className="text-[12.5px] text-amber-800 dark:text-amber-300">
          {job.warnings.length} avertissement(s) — voir les détails.
        </p>
      )}

      {/* Métriques tabulaires + actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-slate-600 dark:text-[#9BA7B8] tabular-nums">
          <span>
            Volume :{' '}
            <strong className="font-mono font-medium text-slate-800 dark:text-[#E6ECF2]">
              {formatBytes(job.processedBytes)}
            </strong>{' '}
            / <span className="font-mono">{job.totalBytes === null ? 'inconnu' : formatBytes(job.totalBytes)}</span>
          </span>
          <span className="text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <span>
            Vitesse :{' '}
            <strong className="font-mono font-medium text-slate-800 dark:text-[#E6ECF2]">
              {active ? formatSpeed(job.speedBytesPerSec) : '—'}
            </strong>
          </span>
          <span className="text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <span>
            Écoulé :{' '}
            <strong className="font-mono font-medium text-slate-800 dark:text-[#E6ECF2]">
              {formatDuration(job.elapsedMs)}
            </strong>
          </span>
          <span className="text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <span>
            Restant :{' '}
            <strong className="font-mono font-medium text-slate-800 dark:text-[#E6ECF2]">
              {active ? formatDuration(job.etaMs) : job.status === 'completed' ? '0 s' : '—'}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {active && job.status !== 'cancel_requested' && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Annuler</span>
            </button>
          )}

          {job.error?.retryable && (
            <button
              type="button"
              onClick={() => onRetry(job.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Recommencer</span>
            </button>
          )}

          {job.status === 'completed' && (
            <button
              type="button"
              onClick={() => onOpenFolder(job)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Ouvrir le dossier</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onInspect(job)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Détails</span>
          </button>
        </div>
      </div>
    </article>
  );
}
