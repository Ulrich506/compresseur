/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  FolderOpen,
  History,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { HistoryDetailModal } from '../components/HistoryDetailModal';
import { StatusLabel } from '../components/StatusLabel';
import { useArchive } from '../hooks/useArchive';
import { FORMAT_DEFINITIONS } from '../data/formats';
import type { ArchiveFormat, FinalJobStatus, HistoryEntry, JobType } from '../../shared/contracts';
import { formatBytes, formatDuration, formatRelativeDate } from '../utils/formatters';
import { t } from '../../shared/i18n';

type SortKey = 'name' | 'date' | 'size';

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

const COMPARE: Record<SortKey, (a: HistoryEntry, b: HistoryEntry) => number> = {
  name: (a, b) => collator.compare(a.name, b.name),
  date: (a, b) => a.date.localeCompare(b.date),
  size: (a, b) => a.originalBytes - b.originalBytes,
};

/** Au-delà, l'affichage se fait par paliers pour rester fluide. */
const PAGE_SIZE = 200;

export function HistoryPage() {
  const {
    history,
    deleteHistoryEntry,
    clearHistory,
    refreshHistory,
    openResult,
    setActiveSection,
  } = useArchive();

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | JobType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FinalJobStatus>(
    'all'
  );
  const [formatFilter, setFormatFilter] = useState<'all' | ArchiveFormat>('all');
  const [selectedEntry, setSelectedEntry] = useState<HistoryEntry | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'date', descending: true });
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const toggleSort = (key: SortKey) =>
    setSort((prev) => ({ key, descending: prev.key === key ? !prev.descending : key !== 'name' }));

  const sortHeader = (key: SortKey, label: string, align = '') => {
    const active = sort.key === key;
    const Icon = sort.descending ? ArrowDown : ArrowUp;
    return (
      <th
        className={`py-2.5 px-3 first:px-4 ${align}`}
        aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : 'none'}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className="inline-flex items-center gap-1 font-[inherit] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer"
        >
          {label}
          <Icon className={`w-3 h-3 ${active ? '' : 'invisible'}`} aria-hidden="true" />
        </button>
      </th>
    );
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = history.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (formatFilter !== 'all' && entry.format !== formatFilter) return false;
      if (
        q &&
        !entry.name.toLowerCase().includes(q) &&
        !entry.destinationPath.toLowerCase().includes(q) &&
        !entry.format.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const direction = sort.descending ? -1 : 1;
    return matching.sort((a, b) => direction * COMPARE[sort.key](a, b));
  }, [formatFilter, history, query, sort, statusFilter, typeFilter]);

  const hasFilters =
    query.trim().length > 0 ||
    typeFilter !== 'all' ||
    statusFilter !== 'all' ||
    formatFilter !== 'all';

  return (
    <div className="space-y-5">
      {/* Barre de recherche et filtres */}
      <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex items-center gap-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#0D1117] px-3 py-2 flex-1 min-w-0 focus-within:border-blue-500 dark:focus-within:border-blue-400">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Rechercher par nom, format ou dossier…')}
              aria-label={t('Rechercher dans l’historique')}
              className="w-full min-w-0 bg-transparent text-[13px] text-slate-900 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | JobType)}
              aria-label={t('Filtrer par type')}
              className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[12.5px] text-slate-800 dark:text-[#E6ECF2] cursor-pointer"
            >
              <option value="all">{t('Tous les types')}</option>
              <option value="compress">{t('Compression')}</option>
              <option value="extract">{t('Extraction')}</option>
            </select>

            <select
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value as 'all' | ArchiveFormat)}
              aria-label={t('Filtrer par format')}
              className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[12.5px] text-slate-800 dark:text-[#E6ECF2] cursor-pointer"
            >
              <option value="all">{t('Tous les formats')}</option>
              {FORMAT_DEFINITIONS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'all' | FinalJobStatus
                )
              }
              aria-label={t('Filtrer par état')}
              className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[12.5px] text-slate-800 dark:text-[#E6ECF2] cursor-pointer"
            >
              <option value="all">{t('Tous les états')}</option>
              <option value="completed">{t('Terminée')}</option>
              <option value="cancelled">{t('Annulée')}</option>
              <option value="error">{t('Échec')}</option>
              <option value="interrupted">{t('Interrompue')}</option>
            </select>

            <button
              type="button"
              onClick={refreshHistory}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('Actualiser')}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2733] text-[12px] text-slate-500 dark:text-[#768396]">
          <span className="tabular-nums">
            {t('{0} entrée(s) affichée(s) · Supprimer une entrée ne supprime jamais le fichier sur le disque.', filtered.length)}
          </span>

          <div className="flex items-center gap-3">
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setTypeFilter('all');
                  setFormatFilter('all');
                  setStatusFilter('all');
                }}
                className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {t('Réinitialiser les filtres')}
              </button>
            )}

            {history.length > 0 && !confirmClearAll && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
              >
                {t('Vider l’historique')}
              </button>
            )}

            {confirmClearAll && (
              <div className="flex items-center gap-2">
                <span className="text-red-700 dark:text-red-400 font-medium">
                  {t('Confirmer ?')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearHistory();
                    setConfirmClearAll(false);
                  }}
                  className="font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                >
                  {t('Oui, vider')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="font-medium text-slate-600 dark:text-[#9BA7B8] hover:underline cursor-pointer"
                >
                  {t('Annuler')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tableau ou état vide */}
      {history.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-6 py-16 text-center">
          <div className="w-11 h-11 mx-auto mb-3.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#10151C] flex items-center justify-center text-slate-400 dark:text-[#768396]">
            <History className="w-5 h-5" />
          </div>
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
            {t('Aucun historique disponible')}
          </h2>
          <p className="mt-1.5 text-[13px] text-slate-500 dark:text-[#768396] max-w-md mx-auto">
            {t('Vos compressions et décompressions apparaîtront ici dès qu’une opération sera terminée, annulée ou interrompue.')}
          </p>
          <button
            type="button"
            onClick={() => setActiveSection('home')}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-medium transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('Nouvelle opération')}</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-6 py-12 text-center text-[13px] text-slate-500 dark:text-[#768396]">
          {t('Aucune entrée ne correspond aux critères de recherche sélectionnés.')}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#10151C] text-[12px] font-medium text-slate-500 dark:text-[#768396]">
                  {sortHeader('name', t('Nom'))}
                  <th className="py-2.5 px-3">{t('Opération')}</th>
                  <th className="py-2.5 px-3">{t('Format')}</th>
                  {sortHeader('date', t('Date'))}
                  <th className="py-2.5 px-3 text-right">{t('Durée')}</th>
                  {sortHeader('size', t('Origine → Final'), 'text-right')}
                  <th className="py-2.5 px-3">{t('État')}</th>
                  <th className="py-2.5 px-4 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1F2733] text-[13px]">
                {filtered.slice(0, visibleCount).map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-[#1A212C]/50 transition-colors"
                  >
                    <td className="py-3 px-4 max-w-[240px]">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        className="font-mono font-medium text-slate-900 dark:text-[#E6ECF2] hover:text-blue-600 dark:hover:text-blue-400 truncate block max-w-full text-left cursor-pointer"
                      >
                        {entry.name}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-[#9BA7B8] whitespace-nowrap">
                      {entry.type === 'compress' ? t('Compression') : t('Extraction')}
                    </td>
                    <td className="py-3 px-3 font-mono text-[12.5px] text-slate-700 dark:text-[#C5CFDC] whitespace-nowrap">
                      {entry.format.toUpperCase()}
                    </td>
                    <td className="py-3 px-3 text-[12.5px] text-slate-600 dark:text-[#9BA7B8] tabular-nums whitespace-nowrap">
                      {formatRelativeDate(entry.date)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[12.5px] text-slate-600 dark:text-[#9BA7B8] tabular-nums whitespace-nowrap">
                      {formatDuration(entry.durationMs)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[12.5px] tabular-nums text-slate-700 dark:text-[#C5CFDC] whitespace-nowrap">
                      {formatBytes(entry.originalBytes)} →{' '}
                      {entry.status === 'completed' ? formatBytes(entry.finalBytes) : '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusLabel status={entry.status} />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedEntry(entry)}
                          title={t('Consulter les détails')}
                          aria-label={t('Détails de {0}', entry.name)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-[#E6ECF2] hover:bg-slate-100 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {entry.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => openResult(entry)}
                            title={t('Ouvrir le résultat')}
                            aria-label={t('Ouvrir le dossier de {0}', entry.name)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-[#E6ECF2] hover:bg-slate-100 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteHistoryEntry(entry.id)}
                          title={t('Retirer de l’historique (le fichier reste intact)')}
                          aria-label={t('Supprimer l’entrée {0}', entry.name)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="w-full py-2.5 border-t border-slate-100 dark:border-[#1F2733] text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {t('Afficher plus d’entrées ({0})', filtered.length - visibleCount)}
            </button>
          )}
        </div>
      )}

      <HistoryDetailModal
        entry={selectedEntry}
        onClose={() => setSelectedEntry(null)}
        onDelete={deleteHistoryEntry}
        onOpenResult={openResult}
      />
    </div>
  );
}
