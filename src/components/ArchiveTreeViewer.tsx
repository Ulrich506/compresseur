/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Check,
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  Link2,
  Minus,
  Search,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ArchiveNode } from '../../shared/contracts';
import { formatBytes, formatDateTime, isLeaf, type TreeIndex } from '../utils/formatters';
import { t } from '../../shared/i18n';

interface ArchiveTreeViewerProps {
  nodes: ArchiveNode[];
  index: TreeIndex;
  selectedPaths: Set<string>;
  onChangeSelected: (next: Set<string>) => void;
}

const ROW_HEIGHT = 32;
const VIEWPORT_HEIGHT = 380;
const OVERSCAN = 8;
/** Au-delà, l'arbre s'ouvre replié à la racine. */
const AUTO_EXPAND_LIMIT = 2000;

/** Nœuds correspondant à la recherche, avec leurs dossiers parents. */
function filterTree(nodes: ArchiveNode[], query: string): ArchiveNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const result: ArchiveNode[] = [];
  for (const node of nodes) {
    if (node.name.toLowerCase().includes(q)) {
      result.push(node);
    } else if (node.children) {
      const children = filterTree(node.children, q);
      if (children.length > 0) result.push({ ...node, children });
    } else if (node.path.toLowerCase().includes(q)) {
      result.push(node);
    }
  }
  return result;
}

function leavesOf(node: ArchiveNode): ArchiveNode[] {
  return isLeaf(node) ? [node] : node.children!.flatMap(leavesOf);
}

export function ArchiveTreeViewer({ nodes, index, selectedPaths, onChangeSelected }: ArchiveTreeViewerProps) {
  const [search, setSearch] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const { leaves, folders } = index;
  const rootFolders = () => new Set(nodes.filter((n) => !isLeaf(n)).map((n) => n.path));
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() =>
    leaves.length + folders.size <= AUTO_EXPAND_LIMIT ? new Set(folders.keys()) : rootFolders()
  );

  const searching = search.trim().length > 0;
  const filteredNodes = useMemo(() => filterTree(nodes, search), [nodes, search]);

  // Seules les lignes visibles sont rendues : l'arbre peut compter des centaines de milliers d'entrées.
  const rows = useMemo(() => {
    const flat: Array<{ node: ArchiveNode; depth: number }> = [];
    const visit = (list: ArchiveNode[], depth: number) => {
      for (const node of list) {
        flat.push({ node, depth });
        if (node.children && (searching || expandedPaths.has(node.path))) visit(node.children, depth + 1);
      }
    };
    visit(filteredNodes, 0);
    return flat;
  }, [expandedPaths, filteredNodes, searching]);

  const { selectedBefore, selectedBytes } = useMemo(() => {
    const before = new Uint32Array(leaves.length + 1);
    let bytes = 0;
    leaves.forEach((leaf, i) => {
      const selected = selectedPaths.has(leaf.path);
      before[i + 1] = before[i] + (selected ? 1 : 0);
      if (selected) bytes += leaf.sizeBytes;
    });
    return { selectedBefore: before, selectedBytes: bytes };
  }, [leaves, selectedPaths]);

  const toggleExpand = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  };

  const toggleNodeSelection = (node: ArchiveNode) => {
    // Pendant une recherche, seuls les éléments affichés changent d'état.
    const targets = leavesOf(node);
    const next = new Set(selectedPaths);
    if (targets.every((leaf) => selectedPaths.has(leaf.path))) targets.forEach((leaf) => next.delete(leaf.path));
    else targets.forEach((leaf) => next.add(leaf.path));
    onChangeSelected(next);
  };

  const handleSelectAll = () => onChangeSelected(new Set(leaves.map((leaf) => leaf.path)));
  const handleSelectNone = () => onChangeSelected(new Set());
  const handleExpandAll = () => setExpandedPaths(new Set(folders.keys()));
  const handleCollapseAll = () => setExpandedPaths(new Set());

  const renderRow = ({ node, depth }: { node: ArchiveNode; depth: number }) => {
    const isFolder = node.kind === 'folder';
    const isExpanded = searching || expandedPaths.has(node.path);
    const range = folders.get(node.path);
    const selectedCount = range ? selectedBefore[range.end] - selectedBefore[range.start] : 0;
    const isChecked = range ? selectedCount === range.end - range.start : selectedPaths.has(node.path);
    const isIndeterminate = !isChecked && selectedCount > 0;
    const size = range ? range.sizeBytes : node.sizeBytes;

    return (
      <div
        key={node.path}
        className="group flex items-center justify-between gap-3 pr-3 hover:bg-slate-50 dark:hover:bg-[#1A212C]/70 transition-colors rounded-sm"
        style={{ height: ROW_HEIGHT, paddingLeft: `${depth * 18 + 10}px` }}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {range ? (
            <button
              type="button"
              onClick={() => toggleExpand(node.path)}
              aria-label={isExpanded ? t('Réduire {0}', node.name) : t('Développer {0}', node.name)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-800 dark:text-[#768396] dark:hover:text-[#E6ECF2] cursor-pointer shrink-0"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="w-4.5 shrink-0" aria-hidden="true" />
          )}

          <button
            type="button"
            role="checkbox"
            aria-checked={isIndeterminate ? 'mixed' : isChecked}
            aria-label={t('Sélectionner {0}', node.name)}
            onClick={() => toggleNodeSelection(node)}
            className={`flex items-center justify-center w-4 h-4 rounded-[4px] border transition-colors shrink-0 cursor-pointer ${
              isChecked || isIndeterminate
                ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
                : 'border-slate-300 dark:border-[#3A465A] bg-white dark:bg-[#0D1117] hover:border-slate-400 dark:hover:border-slate-400'
            }`}
          >
            {isIndeterminate ? (
              <Minus className="w-2.5 h-2.5 stroke-[3]" />
            ) : isChecked ? (
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            ) : null}
          </button>

          {isFolder ? (
            isExpanded ? (
              <FolderOpen className="w-4 h-4 text-blue-600/80 dark:text-blue-400/85 shrink-0" />
            ) : (
              <Folder className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" />
            )
          ) : node.kind === 'link' ? (
            <Link2 className="w-3.5 h-3.5 text-slate-400 dark:text-[#768396] shrink-0" />
          ) : (
            <File className="w-3.5 h-3.5 text-slate-400 dark:text-[#768396] shrink-0" />
          )}

          <button
            type="button"
            onClick={() => (range ? toggleExpand(node.path) : toggleNodeSelection(node))}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
          >
            <span
              title={node.path}
              className={`truncate text-[13px] font-mono ${
                isFolder
                  ? 'font-medium text-slate-900 dark:text-[#E6ECF2]'
                  : 'text-slate-700 dark:text-[#C5CFDC]'
              }`}
            >
              {node.name}
              {isFolder ? '/' : ''}
            </span>
            {node.hidden && (
              <span className="text-[11px] text-slate-400 dark:text-[#768396] whitespace-nowrap shrink-0">
                {t('caché')}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-4 shrink-0 text-[12px] text-slate-500 dark:text-[#768396] font-mono tabular-nums">
          {node.modifiedMs != null && (
            <span className="hidden @2xl:inline whitespace-nowrap">
                {formatDateTime(new Date(node.modifiedMs).toISOString())}
              </span>
          )}
          <span className="w-20 text-right whitespace-nowrap">{formatBytes(size)}</span>
        </div>
      </div>
    );
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + VIEWPORT_HEIGHT) / ROW_HEIGHT) + OVERSCAN);

  return (
    <div className="@container rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] overflow-hidden">
      {/* Barre d'outils de l'arborescence */}
      <div className="flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-2.5 px-3.5 py-2.5 border-b border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#10151C]">
        <div className="flex items-center gap-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] px-2.5 py-1.5 @2xl:flex-1 @2xl:max-w-[260px]">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#768396] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setScrollTop(0);
              scrollerRef.current?.scrollTo({ top: 0 });
            }}
            placeholder={t('Filtrer dans l’archive…')}
            aria-label={t('Filtrer dans l’archive')}
            className="w-full min-w-0 bg-transparent text-[12.5px] text-slate-800 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <button
            type="button"
            onClick={handleSelectAll}
            className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            {t('Tout sélectionner')}
          </button>
          <span className="text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={handleSelectNone}
            className="font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
          >
            {t('Désélectionner')}
          </button>
          <span className="hidden sm:inline text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={handleExpandAll}
            className="hidden sm:inline font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
          >
            {t('Tout déplier')}
          </button>
          <button
            type="button"
            onClick={handleCollapseAll}
            className="hidden sm:inline font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
          >
            {t('Réduire')}
          </button>
        </div>
      </div>

      {/* Liste hiérarchique */}
      <div
        ref={scrollerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="max-h-[380px] overflow-y-auto py-2 px-1.5"
      >
        {filteredNodes.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-slate-500 dark:text-[#768396]">
            {t('Aucun élément ne correspond à « {0} ».', search)}
          </div>
        ) : (
          <div style={{ paddingTop: first * ROW_HEIGHT, paddingBottom: (rows.length - last) * ROW_HEIGHT }}>
            {rows.slice(first, last).map(renderRow)}
          </div>
        )}
      </div>

      {/* Pied récapitulatif */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/50 dark:bg-[#10151C] text-[12px] text-slate-500 dark:text-[#768396] tabular-nums">
        <span>
          {t('{0} / {1} élément(s) sélectionné(s)', selectedPaths.size, leaves.length)}
        </span>
        <span className="font-mono">
          {formatBytes(selectedBytes)}
        </span>
      </div>
    </div>
  );
}
