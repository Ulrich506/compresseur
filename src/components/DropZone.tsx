/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FileArchive, FilePlus2, FolderPlus, Upload } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { entriesFromDataTransfer, entriesFromFileList, entryFromSingleFile } from '../services/fileIntake';
import { SelectedEntry } from '../types/archive';
import { createId, detectTechnicalFolders, isHiddenPath } from '../utils/formatters';

interface DropZoneProps {
  mode: 'compress' | 'extract';
  onEntriesAdded?: (entries: SelectedEntry[]) => void;
  onArchiveSelected?: (file: File | { name: string; path: string; size?: number }) => void;
  compact?: boolean;
  accept?: string;
}

function makePathEntry(path: string, kind: 'file' | 'folder'): SelectedEntry {
  const name = path.split(/[\\/]/).pop() || path;
  return {
    id: createId(kind === 'folder' ? 'dir' : 'file'),
    name,
    relativePath: path,
    kind,
    mimeType: kind === 'folder' ? 'inode/directory' : 'application/octet-stream',
    sizeBytes: 0,
    fileCount: kind === 'folder' ? 0 : 1,
    folderCount: kind === 'folder' ? 0 : 0,
    isHidden: isHiddenPath(name),
    containsTechnicalFolders: detectTechnicalFolders(path),
    source: 'local',
  } as SelectedEntry & { path: string } as SelectedEntry;
}

export function DropZone({
  mode,
  onEntriesAdded,
  onArchiveSelected,
  compact = false,
  accept = '.zip,.tar,.gz,.tgz,.zst,.tzst,.7z,.rar',
}: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const api = (window as any).electronAPI;

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);

    if (mode === 'extract') {
      const files = e.dataTransfer.files;
      if (!files?.length || !onArchiveSelected) return;
      // Try to get native path first
      let filePath: string | undefined;
      if (api?.webUtils?.getPathForFile) {
        filePath = api.webUtils.getPathForFile(files[0]);
      }
      if (filePath) {
        onArchiveSelected({ name: files[0].name, path: filePath, size: files[0].size });
      } else {
        // Fall back: if multiple files or path not available, use first file
        if (files.length === 1) {
          onArchiveSelected(files[0]);
        } else {
          // For multiple files, try to inspect as archive
          onArchiveSelected(files[0]);
        }
      }
      return;
    }

    if (!onEntriesAdded) return;
    setIsReading(true);
    try {
      // Prefer native paths from Electron drop
      if (api?.webUtils?.getPathForFile && e.dataTransfer.files?.length) {
        const paths = Array.from(e.dataTransfer.files)
          .map((f) => api.webUtils.getPathForFile(f))
          .filter(Boolean);
        if (paths.length > 0) {
          // Ask main to enrich (size/kind) if available
          let enriched: SelectedEntry[] | null = null;
          if (api?.fs?.collectEntries) {
            try { enriched = await api.fs.collectEntries(paths); } catch { /* fallback */ }
          }
          if (enriched && enriched.length > 0) {
            onEntriesAdded(enriched);
            return;
          }
          onEntriesAdded(paths.map((p: string) => makePathEntry(p, 'file')));
          return;
        }
      }

      const entries = await entriesFromDataTransfer(e.dataTransfer);
      if (entries.length > 0) onEntriesAdded(entries);
    } catch (err) {
      console.error('Erreur lors de la lecture du dépôt', err);
    } finally {
      setIsReading(false);
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (mode === 'extract') {
      const file = files[0];
      const filePath = api?.webUtils?.getPathForFile?.(file);
      if (filePath) onArchiveSelected?.({ name: file.name, path: filePath, size: file.size });
      else onArchiveSelected?.(file);
      e.target.value = '';
      return;
    }

    // In Electron, prefer native dialog (gives real paths). Fall back to file input.
    if (api?.webUtils?.getPathForFile) {
      const paths = Array.from(files).map((f) => api.webUtils.getPathForFile(f)).filter(Boolean);
      if (paths.length > 0) {
        let enriched: SelectedEntry[] | null = null;
        if (api?.fs?.collectEntries) {
          try { enriched = await api.fs.collectEntries(paths); } catch { /* fallback */ }
        }
        onEntriesAdded?.(enriched && enriched.length ? enriched : paths.map((p: string) => makePathEntry(p, 'file')));
        e.target.value = '';
        return;
      }
    }

    const entries = entriesFromFileList(files, false);
    if (entries.length > 0) onEntriesAdded?.(entries);
    e.target.value = '';
  };

  const handleFolderInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (api?.webUtils?.getPathForFile) {
      const paths = Array.from(files).map((f) => api.webUtils.getPathForFile(f)).filter(Boolean);
      // Derive root folder(s) from file paths
      const roots = new Set<string>();
      for (const p of paths) {
        // webkitRelativePath gives relative; but we want absolute root. Use path up to root folder name.
        const parts = p.split(/[\\/]/);
        // Find the root folder name from the file's webkitRelativePath
      }
      // Better: use collectEntries on unique parent dirs; simpler: use dialog result. Fallback to grouping by relative path.
    }

    // Browser fallback: group by webkitRelativePath
    const entries = entriesFromFileList(files, true);
    if (entries.length > 0) onEntriesAdded?.(entries);
    e.target.value = '';
  };

  const pickFilesNative = async () => {
    if (api?.dialog?.openFiles) {
      const res = await api.dialog.openFiles();
      if (!res?.canceled && res.filePaths?.length) {
        let enriched: SelectedEntry[] | null = null;
        if (api?.fs?.collectEntries) {
          try { enriched = await api.fs.collectEntries(res.filePaths); } catch { /* fallback */ }
        }
        onEntriesAdded?.(enriched && enriched.length ? enriched : res.filePaths.map((p: string) => makePathEntry(p, 'file')));
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const pickFolderNative = async () => {
    if (api?.dialog?.openDirectory) {
      const res = await api.dialog.openDirectory();
      if (!res?.canceled && res.filePaths?.length) {
        let enriched: SelectedEntry[] | null = null;
        if (api?.fs?.collectEntries) {
          try { enriched = await api.fs.collectEntries(res.filePaths); } catch { /* fallback */ }
        }
        onEntriesAdded?.(enriched && enriched.length ? enriched : res.filePaths.map((p: string) => makePathEntry(p, 'folder')));
      }
      return;
    }
    folderInputRef.current?.click();
  };

  const pickArchiveNative = async () => {
    if (api?.dialog?.openFiles) {
      const res = await api.dialog.openFiles();
      if (!res?.canceled && res.filePaths?.length) {
        const p = res.filePaths[0];
        onArchiveSelected?.({ name: p.split(/[\\/]/).pop() || p, path: p });
      }
      return;
    }
    fileInputRef.current?.click();
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative rounded-lg border-2 border-dashed transition-colors ${
        isDragging
          ? 'border-blue-500 dark:border-blue-400 bg-blue-50/60 dark:bg-blue-950/20'
          : 'border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921]'
      } ${compact ? 'p-4' : 'p-8 sm:p-10'}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple={mode === 'compress'}
        accept={mode === 'extract' ? accept : undefined}
        className="hidden"
        onChange={handleFileInput}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFolderInput}
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
      />

      <div className={`flex ${compact ? 'flex-row items-center justify-between gap-4' : 'flex-col items-center text-center'}`}>
        <div className={`flex items-center ${compact ? 'gap-3' : 'flex-col'}`}>
          <div
            className={`rounded-lg flex items-center justify-center ${
              isDragging
                ? 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300'
                : 'bg-slate-100 text-slate-500 dark:bg-[#1A212C] dark:text-[#9BA7B8]'
            } ${compact ? 'w-9 h-9 shrink-0' : 'w-11 h-11 mb-3.5'}`}
          >
            {mode === 'extract' ? <FileArchive className={compact ? 'w-4 h-4' : 'w-5 h-5'} /> : <Upload className={compact ? 'w-4 h-4' : 'w-5 h-5'} />}
          </div>

          <div>
            <p className={`font-semibold text-slate-900 dark:text-[#E6ECF2] ${compact ? 'text-[13.5px]' : 'text-[15px]'}`}>
              {isReading
                ? 'Lecture des éléments déposés…'
                : isDragging
                ? mode === 'extract'
                  ? 'Relâchez pour inspecter l’archive'
                  : 'Relâchez pour ajouter à la sélection'
                : mode === 'extract'
                ? 'Déposez une archive ici'
                : 'Déposez vos fichiers ou dossiers ici'}
            </p>
            <p className="mt-1 text-[12.5px] text-slate-500 dark:text-[#768396]">
              {mode === 'extract'
                ? 'Formats pris en charge : ZIP, TAR.ZST, TAR.GZ. Sélectionnez une archive locale à inspecter.'
                : 'Structure conservée · Fichiers cachés et dossiers techniques (.git, node_modules, dist…) inclus'}
            </p>
          </div>
        </div>

        <div className={`flex flex-wrap items-center gap-2 ${compact ? 'shrink-0' : 'mt-5 justify-center'}`}>
          {mode === 'compress' ? (
            <>
              <button
                type="button"
                onClick={pickFilesNative}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
                <span>Ajouter des fichiers</span>
              </button>
              <button
                type="button"
                onClick={pickFolderNative}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
                <span>Ajouter un dossier</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={pickArchiveNative}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileArchive className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
              <span>Parcourir une archive</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
