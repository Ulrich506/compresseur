/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FileArchive, FilePlus2, FolderPlus, Upload } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { READABLE_FORMATS } from '../data/formats';
import { useArchive } from '../hooks/useArchive';
import { errorMessage } from '../services/archiveService';
import { t } from '../../shared/i18n';

interface DropZoneProps {
  mode: 'compress' | 'extract';
  /** Chemins ajoutés à la sélection (compression) ou archive choisie (extraction). */
  onPaths: (paths: string[]) => void;
  isReading?: boolean;
  compact?: boolean;
}

export function DropZone({ mode, onPaths, isReading = false, compact = false }: DropZoneProps) {
  const { service, settings, notify } = useArchive();
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);

  const choose = (select: () => Promise<string[] | string | null>) => {
    select().then(
      (selected) => {
        const paths = Array.isArray(selected) ? selected : selected ? [selected] : [];
        if (paths.length > 0) onPaths(paths);
      },
      (error) => notify({ title: t('Sélection impossible'), description: errorMessage(error), tone: 'error' })
    );
  };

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

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const paths = service.resolveDroppedPaths(Array.from(e.dataTransfer.files));
    if (paths.length === 0) return;
    if (mode === 'extract' && paths.length > 1) {
      notify({
        title: t('Une seule archive à la fois'),
        description: t('{0} éléments ont été déposés. Déposez uniquement l’archive à inspecter.', paths.length),
        tone: 'warning',
      });
      return;
    }
    onPaths(paths);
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
      className={`@container rounded-lg border transition-colors ${borderClasses} ${
        compact ? 'px-5 py-4' : 'px-6 py-10'
      }`}
    >
      <div
        className={`flex ${
          compact
            ? 'flex-col @xl:flex-row @xl:items-center @xl:justify-between gap-4'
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
                ? t('Lecture des éléments déposés…')
                : isDragging
                ? mode === 'extract'
                  ? t('Relâchez pour inspecter l’archive')
                  : t('Relâchez pour ajouter à la sélection')
                : mode === 'extract'
                ? t('Déposez une archive ici')
                : t('Déposez vos fichiers ou dossiers ici')}
            </p>
            <p className="mt-1 text-[12.5px] text-slate-500 dark:text-[#768396]">
              {mode === 'extract'
                ? t('Formats pris en charge : {0}', t(READABLE_FORMATS))
                : settings.includeHiddenFiles
                ? t('Structure conservée · Fichiers cachés et dossiers techniques (.git, node_modules, dist…) inclus')
                : t('Fichiers cachés exclus : réglage « Inclure les fichiers cachés » désactivé dans les Paramètres')}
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
                onClick={() => choose(service.selectFiles)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
                <span>{t('Ajouter des fichiers')}</span>
              </button>
              <button
                type="button"
                onClick={() => choose(service.selectFolder)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
                <span>{t('Ajouter un dossier')}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => choose(service.selectArchive)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-200 dark:border-[#2C3545] bg-white dark:bg-[#141921] text-[13px] font-medium text-slate-800 dark:text-[#E6ECF2] hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileArchive className="w-4 h-4 text-slate-500 dark:text-[#9BA7B8]" />
              <span>{t('Parcourir une archive')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
