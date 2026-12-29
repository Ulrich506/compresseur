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
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ArchiveTreeViewer } from '../components/ArchiveTreeViewer';
import { DestinationPicker } from '../components/DestinationPicker';
import { DropZone } from '../components/DropZone';
import {
  COMPRESSION_LEVELS,
  CONFLICT_POLICIES,
  DEMO_ARCHIVE_PRESETS,
  DEMO_SELECTION_PRESETS,
  FORMAT_DEFINITIONS,
} from '../data/demoData';
import { useArchive } from '../hooks/useArchive';
import { archiveService } from '../services/archiveService';
import {
  ArchiveFormat,
  ArchiveInfo,
  CompressionLevel,
  ConflictPolicy,
  DemoArchivePreset,
  SelectedEntry,
} from '../types/archive';
import {
  collectAllFileNodes,
  computeCompressionDelta,
  formatBytes,
  getExtensionForFormat,
  sanitizeArchiveName,
  stripArchiveExtension,
} from '../utils/formatters';

export function HomePage() {
  const {
    homeMode,
    setHomeMode,
    settings,
    startCompression,
    startExtraction,
    notify,
  } = useArchive();

  // État Mode A : Compresser
  const [selectedEntries, setSelectedEntries] = useState<SelectedEntry[]>([]);
  const [format, setFormat] = useState<ArchiveFormat>(settings.defaultFormat);
  const [level, setLevel] = useState<CompressionLevel>(settings.defaultLevel);
  const [archiveName, setArchiveName] = useState('');
  const [compressDest, setCompressDest] = useState(settings.defaultDestination);
  const [simulateCompressError, setSimulateCompressError] = useState(false);

  // État Mode B : Décompresser
  const [archiveInfo, setArchiveInfo] = useState<ArchiveInfo | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [selectedExtractPaths, setSelectedExtractPaths] = useState<Set<string>>(new Set());
  const [extractDest, setExtractDest] = useState(settings.defaultDestination);
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>('rename');
  const [simulateExtractError, setSimulateExtractError] = useState(false);

  // Synchronise la destination et les réglages par défaut lorsque l'utilisateur les modifie
  useEffect(() => {
    setFormat(settings.defaultFormat);
  }, [settings.defaultFormat]);

  useEffect(() => {
    setLevel(settings.defaultLevel);
  }, [settings.defaultLevel]);

  useEffect(() => {
    setCompressDest(settings.defaultDestination);
    setExtractDest(settings.defaultDestination);
  }, [settings.defaultDestination]);

  // Totaux de la sélection (Compression)
  const selectionTotals = useMemo(() => {
    let totalBytes = 0;
    let fileCount = 0;
    let folderCount = 0;
    const technicalFound = new Set<string>();
    let hiddenCount = 0;

    for (const item of selectedEntries) {
      totalBytes += item.sizeBytes;
      fileCount += item.fileCount;
      folderCount += item.folderCount;
      if (item.isHidden) hiddenCount += 1;
      for (const t of item.containsTechnicalFolders) {
        technicalFound.add(t);
      }
    }

    return {
      totalBytes,
      fileCount,
      folderCount,
      hiddenCount,
      technicalFound: Array.from(technicalFound),
    };
  }, [selectedEntries]);

  const currentFormatDef = useMemo(
    () => FORMAT_DEFINITIONS.find((f) => f.id === format) || FORMAT_DEFINITIONS[0],
    [format]
  );

  const estimatedCompressedBytes = useMemo(() => {
    if (selectionTotals.totalBytes === 0) return 0;
    return Math.round(selectionTotals.totalBytes * currentFormatDef.estimatedRatio[level]);
  }, [currentFormatDef, level, selectionTotals.totalBytes]);

  // Totaux de l'archive inspectée (Extraction)
  const allArchiveFiles = useMemo(
    () => (archiveInfo ? collectAllFileNodes(archiveInfo.rootNodes) : []),
    [archiveInfo]
  );

  const extractStats = useMemo(() => {
    const selectedFiles = allArchiveFiles.filter((f) => selectedExtractPaths.has(f.path));
    return {
      selectedCount: selectedFiles.length,
      selectedBytes: selectedFiles.reduce((acc, f) => acc + f.sizeBytes, 0),
      isAllSelected:
        allArchiveFiles.length > 0 && selectedFiles.length === allArchiveFiles.length,
    };
  }, [allArchiveFiles, selectedExtractPaths]);

  const handleAddEntries = (incoming: SelectedEntry[]) => {
    setSelectedEntries((prev) => {
      const next = [...prev, ...incoming];
      if (!archiveName.trim() && next.length > 0) {
        const suggested =
          next.length === 1
            ? sanitizeArchiveName(stripArchiveExtension(next[0].name))
            : `archive-${next[0].name.replace(/\.[^.]+$/, '')}`;
        setArchiveName(suggested || 'archive');
      }
      return next;
    });
  };

  const handleLoadSelectionPreset = (presetId: string) => {
    const preset = DEMO_SELECTION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedEntries(preset.entries);
    setArchiveName(preset.suggestedName);
    notify({
      title: 'Sélection de démonstration chargée',
      description: `${preset.label} (${preset.entries.length} entrées).`,
      tone: 'info',
    });
  };

  const handleRemoveEntry = (id: string) => {
    setSelectedEntries((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearSelection = () => {
    setSelectedEntries([]);
    setArchiveName('');
  };

  const handleLaunchCompression = () => {
    if (selectedEntries.length === 0) return;
    const cleanName = sanitizeArchiveName(archiveName) || 'archive';
    const dest = compressDest.trim() || settings.defaultDestination;

    startCompression({
      archiveName: cleanName,
      format,
      level,
      destinationPath: dest,
      preserveStructure: settings.preserveStructure,
      includeHiddenFiles: settings.includeHiddenFiles,
      entries: selectedEntries,
      simulateError: simulateCompressError,
    });
  };

  const handleInspectArchive = async (source: File | DemoArchivePreset) => {
    setInspecting(true);
    try {
      const info = await archiveService.inspectArchive(source);
      setArchiveInfo(info);
      const allPaths = collectAllFileNodes(info.rootNodes).map((f) => f.path);
      setSelectedExtractPaths(new Set(allPaths));
    } catch {
      notify({
        title: 'Impossible d’inspecter l’archive',
        description: 'Vérifiez le fichier sélectionné et réessayez.',
        tone: 'error',
      });
    } finally {
      setInspecting(false);
    }
  };

  const handleLaunchExtraction = () => {
    if (!archiveInfo || extractStats.selectedCount === 0) return;
    const dest = extractDest.trim() || settings.defaultDestination;

    startExtraction({
      archiveInfo,
      selectedPaths: Array.from(selectedExtractPaths),
      selectedFileCount: extractStats.selectedCount,
      selectedBytes: extractStats.selectedBytes,
      destinationPath: dest,
      conflictPolicy,
      extractAll: extractStats.isAllSelected,
      simulateError: simulateExtractError,
    });
  };

  const outputExtension = getExtensionForFormat(format);
  const previewFileName = `${sanitizeArchiveName(archiveName) || 'archive'}${outputExtension}`;

  return (
    <div className="space-y-6">
      {/* Barre de sélection de mode (Compresser / Décompresser) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Mode de travail"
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
            <span>Compresser</span>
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
            <span>Décompresser</span>
          </button>
        </div>

        <p className="text-[12.5px] text-slate-500 dark:text-[#768396]">
          Exécution locale simulée · Aucun fichier n’est envoyé vers Internet
        </p>
      </div>

      {/* MODE A : COMPRESSER */}
      {homeMode === 'compress' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Colonne gauche : Dépôt et liste des éléments */}
          <div className="xl:col-span-8 space-y-4 min-w-0">
            <DropZone
              mode="compress"
              onEntriesAdded={handleAddEntries}
              compact={selectedEntries.length > 0}
            />

            {selectedEntries.length === 0 ? (
              <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
                  <h2 className="text-[13.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
                    Tester rapidement avec un jeu d’éléments
                  </h2>
                  <span className="text-[12px] text-slate-500 dark:text-[#768396]">
                    Données de démonstration
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {DEMO_SELECTION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleLoadSelectionPreset(preset.id)}
                      className="text-left p-3.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C] hover:border-blue-400/60 dark:hover:border-blue-500/60 hover:bg-blue-50/30 dark:hover:bg-blue-500/5 transition-colors cursor-pointer"
                    >
                      <p className="text-[13px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
                        {preset.label}
                      </p>
                      <p className="mt-0.5 text-[12px] text-slate-500 dark:text-[#768396]">
                        {preset.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] overflow-hidden">
                {/* En-tête de la sélection */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#232B38] bg-slate-50/70 dark:bg-[#10151C]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-slate-600 dark:text-[#9BA7B8] tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-[#E6ECF2]">
                      {selectedEntries.length} élément(s) sélectionné(s)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectionTotals.fileCount} fichier(s)</span>
                    {selectionTotals.folderCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selectionTotals.folderCount} dossier(s)</span>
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
                    <span>Vider la sélection</span>
                  </button>
                </div>

                {/* Liste des fichiers / dossiers */}
                <ul className="divide-y divide-slate-100 dark:divide-[#1F2733] max-h-[420px] overflow-y-auto">
                  {selectedEntries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-[#1A212C]/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {entry.kind === 'folder' ? (
                          <Folder className="w-4 h-4 text-blue-600/85 dark:text-blue-400/85 shrink-0" />
                        ) : (
                          <File className="w-4 h-4 text-slate-400 dark:text-[#768396] shrink-0" />
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <p className="text-[13.5px] font-medium font-mono text-slate-900 dark:text-[#E6ECF2] truncate">
                              {entry.name}
                              {entry.kind === 'folder' ? '/' : ''}
                            </p>
                            {entry.isHidden && (
                              <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                                Fichier caché inclus
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[12px] text-slate-500 dark:text-[#768396] tabular-nums truncate">
                            {entry.kind === 'folder'
                              ? `Dossier · ${entry.fileCount} fichier(s) · ${entry.folderCount} sous-dossier(s)`
                              : entry.mimeType}
                            {entry.containsTechnicalFolders.length > 0 && (
                              <> · Inclut {entry.containsTechnicalFolders.join(', ')}</>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[12.5px] font-mono tabular-nums text-slate-700 dark:text-[#C5CFDC]">
                          {formatBytes(entry.sizeBytes)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveEntry(entry.id)}
                          aria-label={`Retirer ${entry.name}`}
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
                    ? 'Arborescence complète conservée. Les dossiers .git, node_modules, vendor, .config, build et dist ne sont jamais exclus automatiquement.'
                    : 'Option « Conserver l’arborescence » désactivée dans les Paramètres.'}
                  {selectionTotals.technicalFound.length > 0 && (
                    <span className="text-slate-700 dark:text-[#C5CFDC]">
                      {' '}
                      Détectés dans la sélection : {selectionTotals.technicalFound.join(', ')}.
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Colonne droite : Paramètres de l'archive */}
          <aside className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-5 space-y-5">
            <h2 className="text-[14.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              Configuration de l’archive
            </h2>

            {/* Choix du format */}
            <div className="space-y-2">
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                Format
              </label>
              <div className="grid grid-cols-2 gap-2">
                {FORMAT_DEFINITIONS.map((def) => {
                  const isSelected = def.id === format;
                  const isDisabled = !def.supported;
                  return (
                    <button
                      key={def.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => def.supported && setFormat(def.id as ArchiveFormat)}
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
                            {def.strength}
                          </p>
                        )}
                      </div>
                      {isDisabled && (
                        <span className="text-[11.5px] text-slate-400 dark:text-[#6B7789]">
                          Fonctionnalité ultérieure
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="text-[12px] text-slate-500 dark:text-[#768396]">
                {currentFormatDef.description}
              </p>
            </div>

            {/* Niveau de compression */}
            <div className="space-y-2">
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                Niveau de compression
              </label>
              <div className="space-y-1.5">
                {COMPRESSION_LEVELS.map((lvl) => {
                  const active = level === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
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
                          {lvl.label}
                        </span>
                        {lvl.id === 'balanced' && (
                          <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                            Par défaut
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-[#768396] leading-snug">
                        {lvl.description}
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
                Nom de l’archive
              </label>
              <div className="flex items-center rounded-md border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#0D1117] overflow-hidden focus-within:border-blue-500 dark:focus-within:border-blue-400">
                <input
                  id="archive-name-input"
                  type="text"
                  value={archiveName}
                  onChange={(e) => setArchiveName(e.target.value)}
                  placeholder="mon-archive"
                  className="w-full min-w-0 bg-transparent px-3 py-2 text-[13px] font-mono text-slate-900 dark:text-[#E6ECF2] placeholder:text-slate-400 focus:outline-none"
                />
                <span className="px-2.5 py-2 text-[12.5px] font-mono text-slate-500 dark:text-[#768396] bg-slate-50 dark:bg-[#1A212C] border-l border-slate-200 dark:border-[#232B38] shrink-0">
                  {outputExtension}
                </span>
              </div>
            </div>

            {/* Destination */}
            <DestinationPicker value={compressDest} onChange={setCompressDest} />

            {/* Résumé chiffré estimé */}
            {selectedEntries.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-[#1F2733] space-y-1.5 text-[12.5px]">
                <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                  <span>Fichier cible</span>
                  <span className="font-mono text-slate-900 dark:text-[#E6ECF2] truncate max-w-[180px]">
                    {previewFileName}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8] tabular-nums">
                  <span>Estimation simulée</span>
                  <span className="font-mono text-slate-900 dark:text-[#E6ECF2]">
                    ~{formatBytes(estimatedCompressedBytes)}{' '}
                    <span className="text-emerald-700 dark:text-emerald-400">
                      ({computeCompressionDelta(selectionTotals.totalBytes, estimatedCompressedBytes)})
                    </span>
                  </span>
                </div>
              </div>
            )}

            {/* Option prototype pour tester l'état Erreur + Recommencer */}
            <label className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-[#768396] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={simulateCompressError}
                onChange={(e) => setSimulateCompressError(e.target.checked)}
                className="rounded border-slate-300 dark:border-[#3A465A] accent-blue-600"
              />
              <span>Simuler une erreur pour tester la reprise</span>
            </label>

            <button
              type="button"
              disabled={selectedEntries.length === 0}
              onClick={handleLaunchCompression}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-[#1F2733] dark:disabled:text-[#5F6B7C] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Archive className="w-4 h-4" />
              <span>Lancer la compression</span>
            </button>
          </aside>
        </div>
      )}

      {/* MODE B : DÉCOMPRESSER */}
      {homeMode === 'extract' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Colonne gauche : Sélection d'archive + arborescence */}
          <div className="xl:col-span-8 space-y-4 min-w-0">
            <DropZone
              mode="extract"
              onArchiveSelected={handleInspectArchive}
              compact={Boolean(archiveInfo)}
            />

            {inspecting && (
              <div className="flex items-center justify-center gap-2.5 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] py-12 text-[13.5px] text-slate-600 dark:text-[#9BA7B8]">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                <span>Lecture de la structure de l’archive…</span>
              </div>
            )}

            {!inspecting && !archiveInfo && (
              <div className="rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
                  <h2 className="text-[13.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
                    Archives de démonstration prêtes à inspecter
                  </h2>
                  <span className="text-[12px] text-slate-500 dark:text-[#768396]">
                    Arborescence complète
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {DEMO_ARCHIVE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleInspectArchive(preset)}
                      className="text-left p-3.5 rounded-md border border-slate-200 dark:border-[#232B38] bg-slate-50/60 dark:bg-[#10151C] hover:border-blue-400/60 dark:hover:border-blue-500/60 hover:bg-blue-50/30 dark:hover:bg-blue-500/5 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 text-slate-700 dark:text-[#C5CFDC]">
                        <FileArchive className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="text-[12.5px] font-semibold font-mono truncate">
                          {preset.info.format.toUpperCase()}
                        </span>
                      </div>
                      <p className="mt-2 text-[13px] font-semibold text-slate-900 dark:text-[#E6ECF2] truncate font-mono">
                        {preset.label}
                      </p>
                      <p className="mt-1 text-[12px] text-slate-500 dark:text-[#768396] leading-snug">
                        {preset.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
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
                        {archiveInfo.format.toUpperCase()} · Compressé :{' '}
                        <span className="font-mono">{formatBytes(archiveInfo.sizeBytes)}</span> ·
                        Décompressé :{' '}
                        <span className="font-mono">
                          {formatBytes(archiveInfo.uncompressedBytes)}
                        </span>{' '}
                        · {archiveInfo.fileCount} fichier(s)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setArchiveInfo(null);
                      setSelectedExtractPaths(new Set());
                    }}
                    className="self-start sm:self-center text-[12px] font-medium text-slate-500 hover:text-slate-900 dark:text-[#9BA7B8] dark:hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
                  >
                    Changer d’archive
                  </button>
                </div>

                {/* Arborescence interactive */}
                <ArchiveTreeViewer
                  nodes={archiveInfo.rootNodes}
                  selectedPaths={selectedExtractPaths}
                  onChangeSelected={setSelectedExtractPaths}
                />

                {archiveInfo.note && (
                  <p className="text-[12px] text-slate-500 dark:text-[#768396] px-1">
                    {archiveInfo.note}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Colonne droite : Options d'extraction */}
          <aside className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-[#232B38] bg-white dark:bg-[#141921] p-5 space-y-5">
            <h2 className="text-[14.5px] font-semibold text-slate-900 dark:text-[#E6ECF2]">
              Options d’extraction
            </h2>

            {/* Résumé sélection */}
            <div className="space-y-1.5 text-[12.5px] pb-4 border-b border-slate-100 dark:border-[#1F2733] tabular-nums">
              <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                <span>Éléments retenus</span>
                <span className="font-mono text-slate-900 dark:text-[#E6ECF2]">
                  {archiveInfo
                    ? `${extractStats.selectedCount} / ${allArchiveFiles.length}`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 dark:text-[#9BA7B8]">
                <span>Volume à extraire</span>
                <span className="font-mono text-slate-900 dark:text-[#E6ECF2]">
                  {archiveInfo ? formatBytes(extractStats.selectedBytes) : '—'}
                </span>
              </div>
            </div>

            {/* Politique de gestion des conflits */}
            <div className="space-y-2">
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-[#C5CFDC]">
                En cas de conflit de nom
              </label>
              <div className="space-y-1.5">
                {CONFLICT_POLICIES.map((policy) => {
                  const active = conflictPolicy === policy.id;
                  return (
                    <button
                      key={policy.id}
                      type="button"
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
                          {policy.label}
                        </span>
                        {policy.id === 'rename' && (
                          <span className="text-[11px] text-slate-500 dark:text-[#768396]">
                            Défaut sûr
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-[#768396] leading-snug">
                        {policy.description}
                      </p>
                    </button>
                  );
                })}
              </div>
              {conflictPolicy === 'overwrite' && (
                <p className="text-[12px] text-amber-800 dark:text-amber-300">
                  Attention : les fichiers existants du même nom seront remplacés sans demande
                  supplémentaire.
                </p>
              )}
            </div>

            <DestinationPicker value={extractDest} onChange={setExtractDest} />

            <label className="flex items-center gap-2 text-[12px] text-slate-500 dark:text-[#768396] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={simulateExtractError}
                onChange={(e) => setSimulateExtractError(e.target.checked)}
                className="rounded border-slate-300 dark:border-[#3A465A] accent-blue-600"
              />
              <span>Simuler une erreur d’intégrité CRC</span>
            </label>

            <button
              type="button"
              disabled={!archiveInfo || extractStats.selectedCount === 0}
              onClick={handleLaunchExtraction}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-[#1F2733] dark:disabled:text-[#5F6B7C] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <FolderOutput className="w-4 h-4" />
              <span>
                {archiveInfo && !extractStats.isAllSelected
                  ? `Extraire la sélection (${extractStats.selectedCount})`
                  : 'Lancer l’extraction'}
              </span>
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}
