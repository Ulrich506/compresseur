/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FileArchive, FilePlus2, FolderPlus, Upload } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { entriesFromDataTransfer, entriesFromFileList } from '../services/fileIntake';
import { SelectedEntry } from '../types/archive';

interface DropZoneProps {
  mode: 'compress' | 'extract';
  onEntriesAdded?: (entries: SelectedEntry[]) => void;
  onArchiveSelected?: (file: File) => void;
  compact?: boolean;
  accept?: string;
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
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);

    if (mode === 'extract') {
      const file = e.dataTransfer.files?.[0];
      if (file && onArchiveSelected) {
        onArchiveSelected(file);
      }
      return;
    }

    if (!onEntriesAdded) return;
    setIsReading(true);
    try {
      const entries = await entriesFromDataTransfer(e.dataTransfer);
      if (entries.length > 0) {
        onEntriesAdded(entries);
      }
    } finally {
      setIsReading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (mode === 'extract') {
      onArchiveSelected?.(files[0]);
    } else {
      const entries = entriesFromFileList(files, false);
      onEntriesAdded?.(entries);
    }
    e.target.value = '';
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const entries = entriesFromFileList(files, true);
    onEntriesAdded?.(entries);
    e.target.value = '';
  };

  const borderClasses = isDragging
    ? 'border-blue-500 dark:border-blue-400 bg-blue-50/70 dark:bg-blue-500/10'
    : 'border-dashed border-slate-300 dark:border-[#2C3545] bg-slate-50/70 dark:bg-[#10151C] hover:border-slate-400 dark:hover:border-[#3A465A]';

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-lg border transition-colors ${borderClasses} ${
        compact ? 'px-5 py-4' : 'px-6 py-10'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple={mode === 'compress'}
        accept={mode === 'extract' ? accept : undefined}
        onChange={handleFileChange}
        className="hidden"
      />
      {mode === 'compress' && (
        <input
          ref={folderInputRef}
          type="file"
          multiple
          onChange={handleFolderChange}
          className="hidden"
          {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        />
      )}

      <div
        className={`flex ${
          compact
            ? 'flex-col sm:flex-row sm:items-center sm:justify-between gap-4'
            : 'flex-col items-center text-center'
        }`}
      >
        <div
          className={`flex ${
            compact ? 'items-center gap-3.5 text-left' : 'flex-col items-center'
          }`}
        >
          <div
            className={`flex items-center justify-center rounded-md border ${
              isDragging
                ? 'border-blue-400 bg-blue-100/80 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] text-slate-600 dark:text-[#9BA7B8]'
            } ${compact ? 'w-9 h-9 shrink-0' : 'w-11 h-11 mb-3.5'}`}
          >
            {mode === 'extract' ? (
              <FileArchive className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
            ) : (
              <Upload className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
            )}
          </div>

          <div>
            <p
              className={`font-semibold text-slate-900 dark:text-[#E6ECF2] ${
                compact ? 'text-[13.5px]' : 'text-[15px]'
              }`}
            >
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
                ? 'Formats pris en charge : ZIP, TAR.ZST, TAR.GZ, 7Z · Traitement local simulé'
                : 'Structure conservée · Fichiers cachés et dossiers techniques (.git, node_modules, dist…) inclus'}
            </p>
          </div>
        </div>

        <div
          className={`flex flex-wrap items-center gap-2 ${compact ? 'shrink-0' : 'mt-5 justify-center'}`}
        >
          {mode === 'compress' ? (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
                <span>Ajouter des fichiers</span>
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
                <span>Ajouter un dossier</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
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
