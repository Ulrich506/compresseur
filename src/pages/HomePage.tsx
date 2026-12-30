/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Archive,
  File,
  FileArchive,
  Folder,
  FolderOutput,
  Link2,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  archiveNameProblem,
  FORMAT_EXTENSIONS,
  type ArchiveFormat,
  type ArchiveInfo,
  type CompressionLevel,
  type ConflictPolicy,
  type SourceEntry,
  type SourceProblem,
} from '../../shared/contracts';
import { ArchiveTreeViewer } from '../components/ArchiveTreeViewer';
import { DestinationPicker } from '../components/DestinationPicker';
import { DropZone } from '../components/DropZone';
import { PasswordField } from '../components/PasswordField';
import { PasswordModal } from '../components/PasswordModal';
import { COMPRESSION_LEVELS, CONFLICT_POLICIES, FORMAT_DEFINITIONS, VOLUME_CHOICES } from '../data/formats';
import { useArchive } from '../hooks/useArchive';
import { errorCode, errorMessage } from '../services/archiveService';
import {
  compactSelection,
  formatBytes,
  indexTree,
  mimeTypeFromName,
  suggestArchiveName,
} from '../utils/formatters';
import { t, translateMessage } from '../../shared/i18n';

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** Contrôle immédiat ; existence et droits sont vérifiés par le processus principal. */
const isFullPath = (path: string) => /^(~?[\\/]|[A-Za-z]:[\\/])/.test(path.trim());

const isIndexed = (path: string) => /\.(zip|7z|rar)(\.\d{3})?$/i.test(path);

/*
 * Disposition commune à Compresser et Décompresser : dépôt à gauche, options à
 * droite dès 1 024 px, donc aussi à la taille minimale de la fenêtre. À partir
 * de 1 280 px, proportions 8/4 de la maquette. Le panneau défile seul.
 */
const SPLIT_GRID =
  'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[repeat(12,minmax(0,1fr))] gap-6 items-start';
const MAIN_COLUMN = 'xl:col-span-8 space-y-4 min-w-0';
const SIDE_PANEL =
  'xl:col-span-4 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-5 space-y-5 lg:sticky lg:top-0 lg:max-h-[calc(100vh-176px)] lg:overflow-y-auto';

export function HomePage() {
  const { service, homeMode, setHomeMode, settings, startCompression, startExtraction, notify } = useArchive();

  // État Mode A : Compresser
  const [selectedEntries, setSelectedEntries] = useState<SourceEntry[]>([]);
  const [problems, setProblems] = useState<SourceProblem[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [format, setFormat] = useState<ArchiveFormat>(settings.defaultFormat);
  const [level, setLevel] = useState<CompressionLevel>(settings.defaultLevel);
  /** Nom saisi par l'utilisateur ; `null` tant que le nom suit l'élément déposé. */
  const [typedName, setTypedName] = useState<string | null>(null);
  const [compressDest, setCompressDest] = useState(settings.defaultDestination);
  const [compressPassword, setCompressPassword] = useState('');
  const [volumeBytes, setVolumeBytes] = useState<number | null>(null);
  const [launching, setLaunching] = useState(false);

  // État Mode B : Décompresser
  const [archiveInfo, setArchiveInfo] = useState<ArchiveInfo | null>(null);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [passwordFor, setPasswordFor] = useState<{ path: string; wrong: boolean } | null>(null);
  const [extractPassword, setExtractPassword] = useState('');
  const [selectedExtractPaths, setSelectedExtractPaths] = useState<Set<string>>(new Set());
  const [extractDest, setExtractDest] = useState(settings.defaultDestination);
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>('rename');
  const inspectionRef = useRef(0);

  // Synchronise la destination et les réglages par défaut lorsque l'utilisateur les modifie
  useEffect(() => setFormat(settings.defaultFormat), [settings.defaultFormat]);
  useEffect(() => setLevel(settings.defaultLevel), [settings.defaultLevel]);
  useEffect(() => {
    setCompressDest(settings.defaultDestination);
    setExtractDest(settings.defaultDestination);
  }, [settings.defaultDestination]);

  // Totaux de la sélection (Compression)
  const selectionTotals = useMemo(
    () => ({
      totalBytes: selectedEntries.reduce((acc, item) => acc + item.sizeBytes, 0),
      fileCount: selectedEntries.reduce((acc, item) => acc + item.fileCount, 0),
      folderCount: selectedEntries.reduce((acc, item) => acc + item.folderCount, 0),
      technicalFound: [...new Set(selectedEntries.flatMap((item) => item.technicalFolders))],
    }),
    [selectedEntries]
  );

  const currentFormatDef = FORMAT_DEFINITIONS.find((f) => f.id === format)!;

  // Totaux de l'archive inspectée (Extraction)
  const treeIndex = useMemo(() => indexTree(archiveInfo?.rootNodes ?? []), [archiveInfo]);
  const extractStats = useMemo(() => {
    const selected = treeIndex.leaves.filter((leaf) => selectedExtractPaths.has(leaf.path));
    return {
      selectedCount: selected.length,
      selectedBytes: selected.reduce((acc, leaf) => acc + leaf.sizeBytes, 0),
      isAllSelected: selected.length > 0 && selected.length === treeIndex.leaves.length,
    };
  }, [selectedExtractPaths, treeIndex]);

  const handleAddPaths = async (paths: string[]) => {
    const known = new Set(selectedEntries.map((entry) => entry.path));
    const fresh = paths.filter((path) => !known.has(path));
    if (fresh.length < paths.length) {
      notify({ title: t('Élément déjà sélectionné'), description: t('Il n’a pas été ajouté une seconde fois.'), tone: 'info' });
    }
    if (fresh.length === 0) return;
    setAnalyzing(true);
    try {
      const analysis = await service.analyzeSources(fresh);
      setProblems(analysis.problems);
      setSelectedEntries((prev) => {
        const present = new Set(prev.map((entry) => entry.path));
        return [...prev, ...analysis.entries.filter((entry) => !present.has(entry.path))];
      });
    } catch (error) {
      notify({ title: t('Analyse impossible'), description: errorMessage(error), tone: 'error' });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRemoveEntry = (path: string) => {
    if (selectedEntries.every((item) => item.path === path)) return handleClearSelection();
    setSelectedEntries((prev) => prev.filter((item) => item.path !== path));
  };

  const handleClearSelection = () => {
    setSelectedEntries([]);
    setProblems([]);
    setTypedName(null);
  };

  const archiveName = typedName ?? (selectedEntries.length > 0 ? suggestArchiveName(selectedEntries[0].name) : '');
  const nameProblem = archiveNameProblem(archiveName);
  const canCompress =
    selectedEntries.length > 0 && !nameProblem && isFullPath(compressDest) && !analyzing && !launching;

  const handleLaunchCompression = async () => {
    setLaunching(true);
    const started = await startCompression({
      sourcePaths: selectedEntries.map((entry) => entry.path),
      archiveName: archiveName.trim(),
      format,
      level,
      destinationPath: compressDest.trim(),
      preserveStructure: settings.preserveStructure,
      includeHiddenFiles: settings.includeHiddenFiles,
      password: (currentFormatDef.canEncrypt && compressPassword) || undefined,
      volumeBytes: volumeBytes ?? undefined,
    });
    setLaunching(false);
    if (started) setCompressPassword('');
  };

  const handleCloseArchive = () => {
    setArchiveInfo(null);
    setSelectedExtractPaths(new Set());
    setExtractPassword('');
  };

  const handleInspect = async (path: string, password?: string) => {
    const ticket = ++inspectionRef.current;
    handleCloseArchive();
    setPasswordFor(null);
    setInspecting(path);
    try {
      const info = await service.inspectArchive(path, password);
      if (ticket !== inspectionRef.current) return;
      setArchiveInfo(info);
      setExtractPassword(password ?? '');
      setSelectedExtractPaths(new Set(indexTree(info.rootNodes).leaves.map((leaf) => leaf.path)));
    } catch (error) {
      if (ticket !== inspectionRef.current) return;
      const code = errorCode(error);
      if (code === 'PASSWORD_REQUIRED' || code === 'WRONG_PASSWORD') {
        setPasswordFor({ path, wrong: code === 'WRONG_PASSWORD' });
      } else if (code !== 'CANCELLED') {
        notify({ title: t('Impossible d’inspecter l’archive'), description: errorMessage(error), tone: 'error' });
      }
    } finally {
      if (ticket === inspectionRef.current) setInspecting(null);
    }
  };

  const canExtract =
    archiveInfo !== null &&
    extractStats.selectedCount > 0 &&
    isFullPath(extractDest) &&
    (!archiveInfo.encrypted || extractPassword.length > 0) &&
    !launching;

  const handleLaunchExtraction = async () => {
    if (!archiveInfo) return;
    setLaunching(true);
    await startExtraction({
      archivePath: archiveInfo.sourcePath,
      format: archiveInfo.format,
      selectedEntries: compactSelection(archiveInfo.rootNodes, treeIndex, selectedExtractPaths),
      expectedBytes: archiveInfo.uncompressedBytes === null ? null : extractStats.selectedBytes,
      expectedEntries: extractStats.selectedCount,
      destinationPath: extractDest.trim(),
      conflictPolicy,
      password: extractPassword || undefined,
    });
    setLaunching(false);
  };

  const outputExtension = FORMAT_EXTENSIONS[format];
  const previewFileName = `${archiveName.trim() || 'archive'}${outputExtension}${volumeBytes ? '.001' : ''}`;

  return (
    <div className="space-y-6">
      {/* Barre de sélection de mode (Compresser / Décompresser) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label={t('Mode de travail')}
          className="inline-flex items-center p-1 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={homeMode === 'compress'}
            onClick={() => setHomeMode('compress')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              homeMode === 'compress'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2]'
            }`}
          >
            <Archive className="w-4 h-4 shrink-0" />
            <span>{t('Compresser')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={homeMode === 'extract'}
            onClick={() => setHomeMode('extract')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              homeMode === 'extract'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-[#9BA7B8] hover:text-slate-900 dark:hover:text-[#E6ECF2]'
            }`}
          >
            <FolderOutput className="w-4 h-4 shrink-0" />
            <span>{t('Décompresser')}</span>
          </button>
        </div>

        <p className="text-[12.5px] text-slate-500 dark:text-[#768396]">
          {t('Traitement local · Aucun fichier n’est envoyé vers Internet')}
        </p>
      </div>

      {/* MODE A : COMPRESSER */}
      {homeMode === 'compress' && (
        <div className={SPLIT_GRID}>
          {/* Colonne gauche : Dépôt et liste des éléments */}
          <div className={MAIN_COLUMN}>
            <DropZone
              mode="compress"
              onPaths={handleAddPaths}
              isReading={analyzing}
              compact={selectedEntries.length > 0}
            />

            {problems.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-900 dark:text-amber-200"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold">{t('{0} élément(s) non ajouté(s)', problems.length)}</p>
                  <button
                    type="button"
                    onClick={() => setProblems([])}
                    aria-label={t('Fermer l’avertissement')}
                    className="p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <ul className="mt-1.5 space-y-0.5 max-h-28 overflow-y-auto">
                  {problems.map((problem) => (
                    <li key={problem.path} className="break-all">
                      <span className="font-mono">{problem.path}</span> — {translateMessage(problem.message)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {selectedEntries.length > 0 && (
              <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] overflow-hidden">
                {/* En-tête de la sélection */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#10151C]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-slate-600 dark:text-[#9BA7B8] tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-[#E6ECF2]">
                      {t('{0} élément(s) sélectionné(s)', selectedEntries.length)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{t('{0} fichier(s)', selectionTotals.fileCount)}</span>
                    {selectionTotals.folderCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t('{0} dossier(s)', selectionTotals.folderCount)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-medium text-slate-900 dark:text-[#E6ECF2]">
                      {formatBytes(selectionTotals.totalBytes)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-600 dark:text-[#9BA7B8] hover:text-red-700 dark:hover:text-red-400 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('Vider la sélection')}</span>
                  </button>
                </div>

                {/* Liste des fichiers / dossiers */}
                <ul className="divide-y divide-slate-100 dark:divide-[#1F2733] max-h-[420px] overflow-y-auto">
                  {selectedEntries.map((entry) => (
                    <li
                      key={entry.path}
                      title={entry.path}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-[#1A212C]/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {entry.kind === 'folder' ? (
                          <Folder className="w-4 h-4 text-blue-600/85 dark:text-blue-400/85 shrink-0" />
                        ) : entry.kind === 'link' ? (
                          <Link2 className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" />
                        ) : (
                          <File className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" />
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <p className="text-[13.5px] font-medium font-mono text-slate-900 dark:text-[#E6ECF2] truncate">
                              {entry.name}
                              {entry.kind === 'folder' ? '/' : ''}
                            </p>
                            {entry.hidden && (
                              <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                                {t('Fichier caché inclus')}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[12px] text-slate-500 dark:text-[#768396] tabular-nums truncate">
                            {entry.kind === 'folder'
                              ? t('Dossier · {0} fichier(s) · {1} sous-dossier(s)', entry.fileCount, entry.folderCount)
                              : entry.kind === 'link'
                              ? t('Lien symbolique · conservé sans être suivi')
                              : mimeTypeFromName(entry.name)}
                            {entry.technicalFolders.length > 0 && (
                              <>{' '}{t('· Inclut {0}', entry.technicalFolders.join(', '))}</>
                            )}
                          </p>
                          {entry.warnings.map((warning) => (
                            <p key={warning} className="mt-0.5 text-[12px] text-amber-800 dark:text-amber-300">
                              {translateMessage(warning)}
                            </p>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[12.5px] font-mono tabular-nums text-slate-700 dark:text-[#C5CFDC]">
                          {formatBytes(entry.sizeBytes)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveEntry(entry.path)}
                          aria-label={t('Retirer {0}', entry.name)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* Note transparente sur la préservation */}
                <div className="px-4 py-2.5 border-t border-slate-100 dark:border-[#1F2733] bg-slate-50/40 dark:bg-[#10151C] text-[12px] text-slate-500 dark:text-[#768396]">
                  {settings.preserveStructure
                    ? t('Arborescence complète conservée. Les dossiers .git, node_modules, vendor, .config, build et dist ne sont jamais exclus automatiquement.')
                    : t('Option « Conserver l’arborescence » désactivée dans les Paramètres.')}
                  {!settings.includeHiddenFiles &&
                    t(' Les éléments cachés à l’intérieur des dossiers seront exclus, selon votre réglage dans les Paramètres.')}
                  {selectionTotals.technicalFound.length > 0 && (
                    <span className="text-slate-700 dark:text-[#C5CFDC]">
                      {' '}{t('Détectés dans la sélection : {0}.', selectionTotals.technicalFound.join(', '))}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Colonne droite : Paramètres de l'archive */}
          <aside className={SIDE_PANEL}>
            <h2 className="text-[14.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              {t('Configuration de l’archive')}
            </h2>

            {/* Choix du format */}
            <div className="space-y-2">
              <p className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                {t('Format')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {FORMAT_DEFINITIONS.map((def) => {
                  const isSelected = def.id === format;
                  const isDisabled = !def.canCreate;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      disabled={isDisabled}
                      aria-pressed={isSelected}
                      onClick={() => setFormat(def.id)}
                      className={`text-left px-3 py-2.5 rounded-md border transition-colors ${
                        isDisabled
                          ? 'border-dashed border-slate-200 dark:border-[#232B38] bg-slate-50/50 dark:bg-[#10151C]/60 text-slate-400 dark:text-[#5F6B7C] cursor-not-allowed col-span-2 flex items-center justify-between'
                          : isSelected
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/12 text-slate-900 dark:text-[#E6ECF2] cursor-pointer'
                          : 'border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-slate-700 dark:text-[#C5CFDC] hover:border-slate-300 dark:hover:border-[#333F52] cursor-pointer'
                      }`}
                    >
                      <div>
                        <span className="text-[13px] font-semibold font-mono">{def.label}</span>
                        {!isDisabled && (
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#768396]">
                            {t(def.strength)}
                          </p>
                        )}
                      </div>
                      {isDisabled && (
                        <span className="text-[11.5px] text-slate-400 dark:text-[#6B7789]">
                          {t('Lecture et extraction uniquement')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="text-[12px] text-slate-500 dark:text-[#768396]">
                {t(currentFormatDef.description)}
              </p>
            </div>

            {/* Niveau de compression */}
            <div className="space-y-2">
              <p className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                {t('Niveau de compression')}
              </p>
              <div className="space-y-1.5">
                {COMPRESSION_LEVELS.map((lvl) => {
                  const active = level === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLevel(lvl.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/12'
                          : 'border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] hover:border-slate-300 dark:hover:border-[#333F52]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[13px] font-semibold ${
                            active
                              ? 'text-blue-700 dark:text-blue-300'
                              : 'text-slate-900 dark:text-[#E6ECF2]'
                          }`}
                        >
                          {t(lvl.label)}
                        </span>
                        {lvl.id === 'balanced' && (
                          <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                            {t('Par défaut')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-[#768396] leading-snug">
                        {t(lvl.description)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Nom de l'archive */}
            <div className="space-y-1.5">
              <label
                htmlFor="archive-name-input"
                className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]"
              >
                {t('Nom de l’archive')}
              </label>
              <div className="flex items-center rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] overflow-hidden focus-within:border-blue-500 dark:focus-within:border-blue-400">
                <input
                  id="archive-name-input"
                  type="text"
                  value={archiveName}
                  onChange={(e) => setTypedName(e.target.value)}
                  onBlur={() => !archiveName.trim() && setTypedName(null)}
                  placeholder={t('mon-archive')}
                  aria-invalid={archiveName !== '' && nameProblem !== null}
                  aria-describedby="archive-name-problem"
                  className="w-full min-w-0 bg-transparent px-3 py-2 text-[13px] font-mono text-slate-900 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
                />
                <span className="px-2.5 py-2 text-[12.5px] font-mono text-slate-500 dark:text-[#768396] bg-slate-50 dark:bg-[#1A212C] border-l border-slate-200 dark:border-[#232B38] shrink-0">
                  {outputExtension}
                </span>
              </div>
              {nameProblem && (selectedEntries.length > 0 || archiveName !== '') && (
                <p id="archive-name-problem" className="text-[12px] text-red-700 dark:text-red-400">
                  {translateMessage(nameProblem)}
                </p>
              )}
            </div>

            {/* Destination */}
            <DestinationPicker value={compressDest} onChange={setCompressDest} />

            {/* Options propres au format */}
            {currentFormatDef.canEncrypt && (
              <div className="space-y-1.5">
                <PasswordField
                  id="compress-password"
                  label={t('Mot de passe (facultatif)')}
                  value={compressPassword}
                  onChange={setCompressPassword}
                  placeholder={t('Archive non chiffrée')}
                />
                {compressPassword && (
                  <p className="text-[12px] text-slate-500 dark:text-[#768396]">
                    {t('Chiffrement AES-256. {0} Un mot de passe perdu ne peut pas être retrouvé.', format === 'zip'
                      ? t('Les noms des fichiers restent visibles dans un ZIP.')
                      : t('Les noms des fichiers sont chiffrés aussi.'))}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="volume-select"
                className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]"
              >
                {t('Découpage')}
              </label>
              <select
                id="volume-select"
                value={volumeBytes ?? ''}
                onChange={(e) => setVolumeBytes(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-3 py-2 rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] text-[13px] text-slate-900 dark:text-[#E6ECF2] cursor-pointer"
              >
                {VOLUME_CHOICES.map((choice) => (
                  <option key={choice.label} value={choice.bytes ?? ''}>
                    {t(choice.label)}
                  </option>
                ))}
              </select>
            </div>

            {/* Résumé chiffré */}
            {selectedEntries.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-[#1F2733] space-y-1.5 text-[12.5px]">
                <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                  <span>{t('Fichier cible')}</span>
                  <span
                    title={previewFileName}
                    className="font-mono text-slate-900 dark:text-[#E6ECF2] truncate max-w-[180px]"
                  >
                    {previewFileName}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8] tabular-nums">
                  <span>{t('Volume source')}</span>
                  <span className="font-mono text-slate-900 dark:text-[#E6ECF2]">
                    {formatBytes(selectionTotals.totalBytes)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                  <span>{t('Taille finale')}</span>
                  <span className="text-slate-500 dark:text-[#768396]">{t('Estimation indisponible')}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!canCompress}
              onClick={handleLaunchCompression}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-[#1F2733] dark:disabled:text-[#5F6B7C] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Archive className="w-4 h-4" />
              <span>{t('Lancer la compression')}</span>
            </button>
          </aside>
        </div>
      )}

      {/* MODE B : DÉCOMPRESSER */}
      {homeMode === 'extract' && (
        <div className={SPLIT_GRID}>
          {/* Colonne gauche : Sélection d'archive + arborescence */}
          <div className={MAIN_COLUMN}>
            <DropZone
              mode="extract"
              onPaths={([path]) => handleInspect(path)}
              compact={Boolean(archiveInfo)}
            />

            {inspecting && (
              <div className="flex flex-col items-center justify-center gap-2.5 text-center px-6 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] py-12 text-[13.5px] text-slate-600 dark:text-[#9BA7B8]">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                <span>
                  {t('Lecture de la structure de')}{' '}<span className="font-mono">{baseName(inspecting)}</span>…
                </span>
                {!isIndexed(inspecting) && (
                  <span className="text-[12.5px] text-slate-500 dark:text-[#768396]">
                    {t('Ce format n’a pas d’index : toute l’archive doit être lue, ce qui peut être long.')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void service.cancelInspection()}
                  className="mt-1 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3545] text-[12.5px] font-medium hover:bg-slate-50 dark:hover:bg-[#1A212C] transition-colors cursor-pointer"
                >
                  {t('Annuler l’inspection')}
                </button>
              </div>
            )}

            {!inspecting && !archiveInfo && (
              <p className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] px-5 py-4 text-[12.5px] text-slate-500 dark:text-[#768396]">
                {t('Le contenu s’affiche avant toute extraction : rien n’est écrit sur le disque tant que vous n’avez pas choisi les éléments et la destination. Pour une archive découpée, choisissez le premier volume (.001).')}
              </p>
            )}

            {!inspecting && archiveInfo && (
              <div className="space-y-4">
                {/* Fiche synthétique de l'archive chargée */}
                <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50 dark:bg-[#10151C] flex items-center justify-center shrink-0">
                      <FileArchive className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-[14.5px] font-semibold font-mono text-slate-900 dark:text-[#E6ECF2] truncate">
                        {archiveInfo.fileName}
                      </h2>
                      <p className="mt-0.5 text-[12px] text-slate-500 dark:text-[#768396] tabular-nums">
                        {t('{0} · Compressé :', archiveInfo.format.toUpperCase())}{' '}
                        <span className="font-mono">{formatBytes(archiveInfo.sizeBytes)}</span>{' '}{t('· Décompressé :')}{' '}
                        <span className="font-mono">
                          {archiveInfo.uncompressedBytes === null
                            ? t('inconnu')
                            : formatBytes(archiveInfo.uncompressedBytes)}
                        </span>{' '}{t('· {0} fichier(s){1}{2}', archiveInfo.fileCount, archiveInfo.volumeCount > 1 && t(' · {0} volumes', archiveInfo.volumeCount), archiveInfo.encrypted && t(' · Chiffrée'))}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseArchive}
                    className="self-start sm:self-center text-[12px] font-medium text-slate-500 hover:text-slate-900 dark:text-[#9BA7B8] dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
                  >
                    {t('Changer d’archive')}
                  </button>
                </div>

                {/* Arborescence interactive */}
                <ArchiveTreeViewer
                  key={archiveInfo.sourcePath}
                  index={treeIndex}
                  nodes={archiveInfo.rootNodes}
                  selectedPaths={selectedExtractPaths}
                  onChangeSelected={setSelectedExtractPaths}
                />

                {archiveInfo.warnings.length > 0 && (
                  <ul className="rounded-lg border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-900 dark:text-amber-200 space-y-0.5 max-h-40 overflow-y-auto">
                    {archiveInfo.warnings.map((warning, i) => (
                      <li key={i} className="break-words">
                        {translateMessage(warning)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Colonne droite : Options d'extraction */}
          <aside className={SIDE_PANEL}>
            <h2 className="text-[14.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              {t('Options d’extraction')}
            </h2>

            {/* Résumé sélection */}
            <div className="space-y-1.5 text-[12.5px] pb-4 border-b border-slate-100 dark:border-[#1F2733] tabular-nums">
              <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                <span>{t('Éléments retenus')}</span>
                <span className="font-mono text-slate-900 dark:text-[#E6ECF2]">
                  {archiveInfo
                    ? `${extractStats.selectedCount} / ${treeIndex.leaves.length}`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                <span>{t('Volume à extraire')}</span>
                <span className="font-mono text-slate-900 dark:text-[#E6ECF2]">
                  {!archiveInfo
                    ? '—'
                    : archiveInfo.uncompressedBytes === null
                    ? t('inconnu')
                    : formatBytes(extractStats.selectedBytes)}
                </span>
              </div>
            </div>

            {/* Politique de gestion des conflits */}
            <div className="space-y-2">
              <p className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                {t('En cas de conflit de nom')}
              </p>
              <div className="space-y-1.5">
                {CONFLICT_POLICIES.map((policy) => {
                  const active = conflictPolicy === policy.id;
                  return (
                    <button
                      key={policy.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setConflictPolicy(policy.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? policy.id === 'overwrite'
                            ? 'border-amber-500 dark:border-amber-400 bg-amber-50/70 dark:bg-amber-500/10'
                            : 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/12'
                          : 'border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] hover:border-slate-300 dark:hover:border-[#333F52]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
                          {t(policy.label)}
                        </span>
                        {policy.id === 'rename' && (
                          <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                            {t('Défaut sûr')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-[#768396] leading-snug">
                        {t(policy.description)}
                      </p>
                    </button>
                  );
                })}
              </div>
              {conflictPolicy === 'overwrite' && (
                <p className="text-[12px] text-amber-800 dark:text-amber-300">
                  {t('Attention : les fichiers existants du même nom seront remplacés sans demande supplémentaire.')}
                </p>
              )}
            </div>

            <DestinationPicker value={extractDest} onChange={setExtractDest} />

            {archiveInfo?.encrypted && (
              <PasswordField
                id="extract-password"
                label={t('Mot de passe de l’archive')}
                value={extractPassword}
                onChange={setExtractPassword}
              />
            )}

            <button
              type="button"
              disabled={!canExtract}
              onClick={handleLaunchExtraction}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-[#1F2733] dark:disabled:text-[#5F6B7C] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <FolderOutput className="w-4 h-4" />
              <span>
                {archiveInfo && !extractStats.isAllSelected
                  ? t('Extraire la sélection ({0})', extractStats.selectedCount)
                  : t('Lancer l’extraction')}
              </span>
            </button>
          </aside>
        </div>
      )}

      {passwordFor && (
        <PasswordModal
          key={String(passwordFor.wrong)}
          name={baseName(passwordFor.path)}
          message={
            passwordFor.wrong
              ? t('Ce mot de passe est incorrect. Vérifiez-le et réessayez.')
              : t('Cette archive est chiffrée : son contenu ne peut pas être affiché sans mot de passe.')
          }
          actionLabel={t('Ouvrir')}
          onSubmit={(password) => handleInspect(passwordFor.path, password)}
          onClose={() => setPasswordFor(null)}
        />
      )}
    </div>
  );
}
