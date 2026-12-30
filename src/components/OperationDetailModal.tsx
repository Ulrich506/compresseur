/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FolderOpen, RotateCcw, X } from 'lucide-react';
import type { OperationJob } from '../../shared/contracts';
import { conflictLabel, levelLabel } from '../data/formats';
import { useDialog } from '../hooks/useDialog';
import {
  computeCompressionDelta,
  formatBytes,
  formatDateTime,
  formatDuration,
  getJobStatusLabel,
  getVerificationLabel,
} from '../utils/formatters';
import { CopyablePath } from './CopyablePath';
import { StatusLabel } from './StatusLabel';
import { t, translateMessage } from '../../shared/i18n';

interface OperationDetailModalProps {
  job: OperationJob | null;
  onClose: () => void;
  onOpenFolder: (job: OperationJob) => void;
  onRetry: (id: string) => void;
}

export function OperationDetailModal({
  job,
  onClose,
  onOpenFolder,
  onRetry,
}: OperationDetailModalProps) {
  const dialogRef = useDialog<HTMLDivElement>(job !== null, onClose);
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
        ref={dialogRef}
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
              {job.type === 'compress' ? t('Compression') : t('Extraction')} · {job.format.toUpperCase()}
              {job.level && ` · ${levelLabel(job.level)}`}
              {job.encrypted && t(' · Chiffrée')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Fermer les détails')}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A212C] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[72vh] overflow-y-auto">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-[#1F2733]">
            <StatusLabel status={job.phase === 'publishing' && job.status === 'verifying' ? 'publishing' : job.status} />
            <span className="font-mono text-[13px] tabular-nums text-slate-700 dark:text-[#C5CFDC]">
              {job.progress}% · {formatDuration(job.elapsedMs)}
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5 text-[13px]">
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Volume source')}</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {job.originalBytes === undefined && job.totalBytes === null
                  ? t('Inconnu')
                  : formatBytes(job.originalBytes ?? job.totalBytes ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Volume final')}</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {job.status === 'completed' && job.finalBytes !== undefined
                  ? `${formatBytes(job.finalBytes)}${
                      job.type === 'compress'
                        ? ` (${computeCompressionDelta(job.originalBytes ?? 0, job.finalBytes)})`
                        : ''
                    }${(job.volumeCount ?? 1) > 1 ? t(' · {0} volumes', job.volumeCount) : ''}`
                  : t('Non publié')}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Éléments')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {t('{0} fichier(s){1}', job.itemCount, job.folderCount > 0 ? t(' · {0} dossier(s)', job.folderCount) : '')}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Démarré le')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {formatDateTime(job.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Terminé le')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {job.completedAt ? formatDateTime(job.completedAt) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Vérification')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {getVerificationLabel(job.verification, job.status)}
              </dd>
            </div>
            {job.conflictPolicy && (
              <div className="sm:col-span-2">
                <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Conflits de nom')}</dt>
                <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                  {conflictLabel(job.conflictPolicy)}
                  {job.status === 'completed' &&
                    t(' · {0} renommé(s), {1} ignoré(s), {2} remplacé(s)', job.renamedCount ?? 0, job.skippedCount ?? 0, job.overwrittenCount ?? 0)}
                </dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Destination')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                <CopyablePath path={job.status === 'completed' ? job.outputPath : job.destinationPath} />
              </dd>
            </div>
            {job.tempDirectory && (
              <div className="sm:col-span-2">
                <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">
                  {t('Répertoire temporaire dédié')}
                </dt>
                <dd className="mt-0.5">
                  <CopyablePath path={job.tempDirectory} />
                </dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Identifiant de tâche')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                <CopyablePath path={job.id} />
              </dd>
            </div>
          </dl>

          {job.error && (
            <div className="rounded-md border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-3 text-[12.5px] text-red-700 dark:text-red-400">
              <p>{translateMessage(job.error.message)}</p>
              {job.error.details && (
                <p className="mt-1 font-mono text-[11.5px] break-words opacity-80">
                  {job.error.code} · {translateMessage(job.error.details)}
                </p>
              )}
            </div>
          )}

          {job.warnings.length > 0 && (
            <div className="rounded-md border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 p-3 text-[12.5px] text-amber-900 dark:text-amber-200">
              <h3 className="font-semibold">{t('Avertissements')}</h3>
              <ul className="mt-1 list-disc pl-4 space-y-0.5 break-words">
                {job.warnings.map((warning, i) => (
                  <li key={i}>{translateMessage(warning)}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="text-[12px] font-medium text-slate-500 dark:text-[#768396] mb-1.5">
              {t('Source(s) · {0}', job.sourcePaths.length)}
            </h3>
            <ul className="space-y-1 max-h-32 overflow-y-auto">
              {job.sourcePaths.map((source) => (
                <li key={source}>
                  <CopyablePath path={source} />
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-[12.5px] font-semibold text-slate-800 dark:text-[#E6ECF2] mb-2.5">
              {t('Journal des étapes')}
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
          {job.error?.retryable && (
            <button
              type="button"
              onClick={() => {
                onRetry(job.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('Recommencer')}</span>
            </button>
          )}
          {job.status === 'completed' && (
            <button
              type="button"
              onClick={() => onOpenFolder(job)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{t('Ouvrir le dossier')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] text-[13px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-100 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
          >
            {t('Fermer')}
          </button>
        </div>
      </div>
    </div>
  );
}
