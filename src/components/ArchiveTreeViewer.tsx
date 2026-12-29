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
  Minus,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ArchiveNode } from '../types/archive';
import {
  collectAllFileNodes,
  collectAllFolderIds,
  collectSubtreeFilePaths,
  formatBytes,
} from '../utils/formatters';

interface ArchiveTreeViewerProps {
  nodes: ArchiveNode[];
  selectedPaths: Set<string>;
  onChangeSelected: (next: Set<string>) => void;
}

function computeFolderSize(node: ArchiveNode): number {
  if (node.type === 'file') return node.sizeBytes;
  return (node.children || []).reduce((acc, child) => acc + computeFolderSize(child), 0);
}

function filterTree(nodes: ArchiveNode[], query: string): ArchiveNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const result: ArchiveNode[] = [];
  for (const node of nodes) {
    if (node.type === 'file') {
      if (node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)) {
        result.push(node);
      }
    } else {
      const filteredChildren = filterTree(node.children || [], q);
      if (node.name.toLowerCase().includes(q) || filteredChildren.length > 0) {
        result.push({
          ...node,
          children: filteredChildren.length > 0 ? filteredChildren : node.children,
        });
      }
    }
  }
  return result;
}

export function ArchiveTreeViewer({
  nodes,
  selectedPaths,
  onChangeSelected,
}: ArchiveTreeViewerProps) {
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(collectAllFolderIds(nodes))
  );

  const allFiles = useMemo(() => collectAllFileNodes(nodes), [nodes]);
  const filteredNodes = useMemo(() => filterTree(nodes, search), [nodes, search]);
  const allFolderIds = useMemo(() => collectAllFolderIds(nodes), [nodes]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleNodeSelection = (node: ArchiveNode) => {
    const targetPaths = collectSubtreeFilePaths(node);
    if (targetPaths.length === 0) return;

    const allSelected = targetPaths.every((p) => selectedPaths.has(p));
    const next = new Set(selectedPaths);
    if (allSelected) {
      for (const p of targetPaths) next.delete(p);
    } else {
      for (const p of targetPaths) next.add(p);
    }
    onChangeSelected(next);
  };

  const handleSelectAll = () => {
    onChangeSelected(new Set(allFiles.map((f) => f.path)));
  };

  const handleSelectNone = () => {
    onChangeSelected(new Set());
  };

  const handleExpandAll = () => {
    setExpandedIds(new Set(allFolderIds));
  };

  const handleCollapseAll = () => {
    const rootOnly = new Set(nodes.filter((n) => n.type === 'folder').map((n) => n.id));
    setExpandedIds(rootOnly);
  };

  const renderNode = (node: ArchiveNode, depth: number) => {
    const isFolder = node.type === 'folder';
    const isExpanded = search.trim().length > 0 || expandedIds.has(node.id);
    const subtreePaths = isFolder ? collectSubtreeFilePaths(node) : [node.path];
    const selectedCountInSubtree = subtreePaths.filter((p) => selectedPaths.has(p)).length;
    const isChecked =
      subtreePaths.length > 0 && selectedCountInSubtree === subtreePaths.length;
    const isIndeterminate =
      isFolder && selectedCountInSubtree > 0 && selectedCountInSubtree < subtreePaths.length;
    const size = isFolder ? computeFolderSize(node) : node.sizeBytes;

    return (
      <div key={node.id}>
        <div
          className="group flex items-center justify-between gap-3 py-1.5 pr-3 hover:bg-slate-50 dark:hover:bg-[#1A212C]/70 transition-colors rounded-sm"
          style={{ paddingLeft: `${depth * 18 + 10}px` }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {isFolder ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.id)}
                aria-label={isExpanded ? `Réduire ${node.name}` : `Développer ${node.name}`}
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
              aria-label={`Sélectionner ${node.name}`}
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
            ) : (
              <File className="w-3.5 h-3.5 text-slate-400 dark:text-[#768396] shrink-0" />
            )}

            <button
              type="button"
              onClick={() => (isFolder ? toggleExpand(node.id) : toggleNodeSelection(node))}
              className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
            >
              <span
                className={`truncate text-[13px] font-mono ${
                  isFolder
                    ? 'font-medium text-slate-900 dark:text-[#E6ECF2]'
                    : 'text-slate-700 dark:text-[#C5CFDC]'
                }`}
              >
                {node.name}
                {isFolder ? '/' : ''}
              </span>
              {node.isHidden && (
                <span className="text-[11px] text-slate-400 dark:text-[#768396] whitespace-nowrap shrink-0">
                  caché
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-[12px] text-slate-500 dark:text-[#768396] font-mono tabular-nums">
            {node.lastModified && (
              <span className="hidden lg:inline whitespace-nowrap">{node.lastModified}</span>
            )}
            <span className="w-20 text-right whitespace-nowrap">{formatBytes(size)}</span>
          </div>
        </div>

        {isFolder && isExpanded && node.children && (
          <div>{node.children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] overflow-hidden">
      {/* Barre d'outils de l'arborescence */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 border-b border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#10151C]">
        <div className="flex items-center gap-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] px-2.5 py-1.5 flex-1 sm:max-w-[260px]">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#768396] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer dans l’archive…"
            aria-label="Filtrer dans l’archive"
            className="w-full min-w-0 bg-transparent text-[12.5px] text-slate-800 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <button
            type="button"
            onClick={handleSelectAll}
            className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            Tout sélectionner
          </button>
          <span className="text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={handleSelectNone}
            className="font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
          >
            Désélectionner
          </button>
          <span className="hidden sm:inline text-slate-300 dark:text-[#2C3545]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={handleExpandAll}
            className="hidden sm:inline font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
          >
            Tout déplier
          </button>
          <button
            type="button"
            onClick={handleCollapseAll}
            className="hidden sm:inline font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
          >
            Réduire
          </button>
        </div>
      </div>

      {/* Liste hiérarchique */}
      <div className="max-h-[380px] overflow-y-auto py-2 px-1.5">
        {filteredNodes.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-slate-500 dark:text-[#768396]">
            Aucun élément ne correspond à « {search} ».
          </div>
        ) : (
          filteredNodes.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Pied récapitulatif */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-t border-slate-200 dark:border-[#232B38] bg-slate-50/50 dark:bg-[#10151C] text-[12px] text-slate-500 dark:text-[#768396] tabular-nums">
        <span>
          {selectedPaths.size} / {allFiles.length} fichier(s) sélectionné(s)
        </span>
        <span className="font-mono">
          {formatBytes(
            allFiles
              .filter((f) => selectedPaths.has(f.path))
              .reduce((acc, f) => acc + f.sizeBytes, 0)
          )}
        </span>
      </div>
    </div>
  );
}
