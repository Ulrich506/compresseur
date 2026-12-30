/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FolderOpen, Trash2, X } from 'lucide-react';
import type { HistoryEntry } from '../../shared/contracts';
import { conflictLabel, levelLabel } from '../data/formats';
import { useDialog } from '../hooks/useDialog';
import {
  computeCompressionDelta,
  formatBytes,
  formatDateTime,
  formatDuration,
  getVerificationLabel,
} from '../utils/formatters';
import { CopyablePath } from './CopyablePath';
import { StatusLabel } from './StatusLabel';
import { t, translateMessage } from '../../shared/i18n';

interface HistoryDetailModalProps {
  entry: HistoryEntry | null;
  onClose: () => void;
  onDelete: (id: string) => void;
  onOpenResult: (entry: HistoryEntry) => void;
}

export function HistoryDetailModal({
  entry,
  onClose,
  onDelete,
  onOpenResult,
}: HistoryDetailModalProps) {
  const dialogRef = useDialog<HTMLDivElement>(entry !== null, onClose);
  if (!entry) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hist-detail-title"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-[540px] rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-[#232B38]">
          <div className="min-w-0">
            <h2
              id="hist-detail-title"
              className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E6ECF2] truncate font-mono"
            >
              {entry.name}
            </h2>
            <p className="mt-0.5 text-[12px] text-slate-500 dark:text-[#768396]">
              {entry.type === 'compress' ? t('Compression') : t('Extraction')} ·{' '}
              {entry.format.toUpperCase()} · {formatDateTime(entry.date)}
              {entry.encrypted && t(' · Chiffrée')}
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
            <StatusLabel status={entry.status} />
            <span className="font-mono text-[12.5px] tabular-nums text-slate-600 dark:text-[#9BA7B8]">
              {t('Durée : {0}', formatDuration(entry.durationMs))}
            </span>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5 text-[13px]">
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Taille originale')}</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {formatBytes(entry.originalBytes)}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Taille finale')}</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {entry.status === 'completed' ? (
                  <>
                    {formatBytes(entry.finalBytes)}{' '}
                    {entry.type === 'compress' && (
                      <span className="text-emerald-700 dark:text-emerald-400 text-[12px]">
                        ({computeCompressionDelta(entry.originalBytes, entry.finalBytes)})
                      </span>
                    )}
                  </>
                ) : (
                  t('Aucun fichier généré')
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Contenu')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {t('{0} fichier(s){1}', entry.itemCount, entry.folderCount > 0 ? t(' · {0} dossier(s)', entry.folderCount) : '')}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Paramètre')}</dt>
              <dd className="mt-0.5 text-slate-900 dark:text-[#E6ECF2]">
                {entry.level
                  ? levelLabel(entry.level)
                  : entry.conflictPolicy
                  ? t('Conflits : {0}', conflictLabel(entry.conflictPolicy))
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Vérification')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {getVerificationLabel(entry.verification, entry.status)}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Terminé le')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                {entry.completedAt ? formatDateTime(entry.completedAt) : '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-slate-500 dark:text-[#768396]">{t('Emplacement')}</dt>
              <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-[#E6ECF2]">
                <CopyablePath path={entry.outputPath} />
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="text-[12px] font-medium text-slate-500 dark:text-[#768396] mb-1.5">
              {t('Source(s) · {0}', entry.sourcePaths.length)}
            </h3>
            <ul className="space-y-1 max-h-32 overflow-y-auto">
              {entry.sourcePaths.map((source) => (
                <li key={source}>
                  <CopyablePath path={source} />
                </li>
              ))}
            </ul>
          </div>

          {entry.warnings.length > 0 && (
            <div className="rounded-md border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 p-3 text-[12.5px] text-amber-900 dark:text-amber-200">
              <h3 className="font-semibold">{t('Avertissements')}</h3>
              <ul className="mt-1 list-disc pl-4 space-y-0.5 break-words">
                {entry.warnings.map((warning, i) => (
                  <li key={i}>{translateMessage(warning)}</li>
                ))}
              </ul>
            </div>
          )}

          {entry.errorMessage && (
            <p className="rounded-md border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-3 text-[12.5px] text-red-700 dark:text-red-400">
              {translateMessage(entry.errorMessage)}
            </p>
          )}

          <p className="text-[12px] text-slate-500 dark:text-[#768396] border-t border-slate-100 dark:border-[#1F2733] pt-3">
            {t('Supprimer cette entrée de l’historique ne supprime jamais le fichier ou l’archive correspondant sur votre ordinateur.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C]">
          <button
            type="button"
            onClick={() => {
              onDelete(entry.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-[13px] font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('Retirer de l’historique')}</span>
          </button>

          <div className="flex items-center gap-2">
            {entry.status === 'completed' && (
              <button
                type="button"
                onClick={() => onOpenResult(entry)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>{t('Ouvrir le résultat')}</span>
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
    </div>
  );
}
