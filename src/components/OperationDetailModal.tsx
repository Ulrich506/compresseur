/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FolderOpen, RotateCcw, X } from 'lucide-react';
import { OperationJob } from '../types/archive';
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  getJobStatusLabel,
} from '../utils/formatters';
import { StatusLabel } from './StatusLabel';

interface OperationDetailModalProps {
  job: OperationJob | null;
  onClose: () => void;
  onOpenFolder: (path: string) => void;
  onRetry: (id: string) => void;
}

export function OperationDetailModal({
  job,
  onClose,
  onOpenFolder,
  onRetry,
}: OperationDetailModalProps) {
  if (!job) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="op-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[580px] rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-[#232B38]">
          <div className="min-w-0">
            <h2
              id="op-detail-title"
              className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E6ECF2] truncate font-mono"
            >
              {job.name}
            </h2>
            <p className="mt-0.5 text-[12px] text-slate-500 dark:text-[#768396]">
              {job.type === 'compress' ? 'Compression' : 'Extraction'} · {job.format.toUpperCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les détails"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A212C] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[72vh] overflow-y-auto">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-[#1F2733]">
            <StatusLabel status={job.status} />
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-[#1F2733]">
            <StatusLabel status={job.status} />
            <div className="flex items-center gap-3">
              <span className="font-mono text-[13px] tabular-nums text-slate-700 dark:text-[#C5CFDC]">
                {job.progress}% · {formatDuration(job.elapsedMs)}
              </span>
              {job.currentStage && (
                <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                  {job.currentStage}
                </span>
              )}
              {job.currentItem && (
                <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                  · {job.currentItem}
                </span>
              )}
            </div>
            </div>
            <span className="font-mono text-[13px] tabular-nums text-slate-700 dark:text-[#C5CFDC]">
              {job.progress}% · {formatDuration(job.elapsedMs)}
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5 text-[13px]">
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">Volume source</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {formatBytes(job.totalBytes)}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">Volume final</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {job.status === 'completed' && job.finalBytes
                  ? formatBytes(job.finalBytes)
                  : 'Non publié'}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">Éléments</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {job.itemCount} fichier(s)
                {job.folderCount > 0 ? ` · ${job.folderCount} dossier(s)` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">Démarré le</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {formatDateTime(job.createdAt)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">
                Chemin de sortie
              </dt>
              <dd className="mt-0.5 font-mono text-[12.5px] text-slate-800 dark:text-[#C5CFDC] break-all">
                {job.outputPath}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">
                Répertoire temporaire dédié
              </dt>
              <dd className="mt-0.5 font-mono text-[12.5px] text-slate-700 dark:text-[#9BA7B8] break-all">
                {job.tempDirectory}
              </dd>
            </div>
          </dl>

          {job.errorMessage && (
            <div className="rounded-md border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-3 text-[12.5px] text-red-700 dark:text-red-400">
              {job.errorMessage}
            </div>
          )}

          <div>
            <h3 className="text-[12.5px] font-semibold text-slate-800 dark:text-[#E6ECF2] mb-2.5">
              Journal des étapes
            </h3>
            <ol className="space-y-2">
              {job.stages.map((stage, idx) => (
                <li
                  key={`${stage.status}-${idx}`}
                  className="flex items-center justify-between text-[12.5px] py-1 border-b border-slate-100 dark:border-[#1F2733] last:border-b-0"
                >
                  <span className="text-slate-700 dark:text-[#C5CFDC]">
                    {getJobStatusLabel(stage.status)}
                  </span>
                  <span className="font-mono text-[11.5px] tabular-nums text-slate-500 dark:text-[#768396]">
                    {new Date(stage.timestamp).toLocaleTimeString('fr-FR')}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C]">
          {job.status === 'error' && job.retryable && (
            <button
              type="button"
              onClick={() => {
                onRetry(job.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Recommencer</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenFolder(job.destinationPath)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Ouvrir le dossier</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] text-[13px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-100 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
