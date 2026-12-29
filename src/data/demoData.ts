/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Constantes et définitions des formats réellement pris en charge.
 * Aucune donnée de démonstration : les chemins proviennent des dialogues natifs
 * Electron et l'inspection est réalisée par le worker Rust.
 */

import {
  AppSettings,
  CompressionLevel,
  ConflictPolicy,
  FormatDefinition,
} from '../types/archive';

export const DEFAULT_DESTINATION_OPTIONS = [
  '~/Documents/Archives',
  'Documents/Archives',
  'Téléchargements',
  'Bureau',
  'Projets/Exports',
];

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'fr',
  theme: 'light',
  defaultDestination: '~/Documents/Archives',
  afterOperation: 'stay',
  notificationsEnabled: true,
  defaultFormat: 'tar.zst',
  defaultLevel: 'balanced',
  preserveStructure: true,
  includeHiddenFiles: true,
  maxConcurrentJobs: 20,
  parallelProcessing: false,
  tempDirectoryPath: '~/.local/share/project-archive/tmp',
  autoCleanTempOnExit: true,
};

export const FORMAT_DEFINITIONS: FormatDefinition[] = [
  {
    id: 'zip',
    label: 'ZIP',
    extension: '.zip',
    description: 'Index central, contrôle CRC32 par entrée et inspection quasi instantanée.',
    strength: 'Partage rapide',
    supported: true,
    estimatedRatio: { fast: 0.72, balanced: 0.62, maximum: 0.56 },
    speedMultiplier: { fast: 1.5, balanced: 1.0, maximum: 0.65 },
  },
  {
    id: 'tar.zst',
    label: 'TAR.ZST',
    extension: '.tar.zst',
    description: 'Compression Zstandard rapide avec somme de contrôle. Inspection par lecture séquentielle.',
    strength: 'Recommandé',
    supported: true,
    estimatedRatio: { fast: 0.58, balanced: 0.46, maximum: 0.37 },
    speedMultiplier: { fast: 1.9, balanced: 1.35, maximum: 0.75 },
  },
  {
    id: 'tar.gz',
    label: 'TAR.GZ',
    extension: '.tar.gz',
    description: 'Standard éprouvé pour les sauvegardes et dépôts UNIX. Inspection par lecture séquentielle.',
    strength: 'Interopérable',
    supported: true,
    estimatedRatio: { fast: 0.68, balanced: 0.55, maximum: 0.49 },
    speedMultiplier: { fast: 1.3, balanced: 0.9, maximum: 0.55 },
  },
];

export const COMPRESSION_LEVELS: Array<{
  id: CompressionLevel;
  label: string;
  description: string;
}> = [
  {
    id: 'fast',
    label: 'Rapide',
    description: 'Priorité à la vitesse d\'exécution avec un taux de réduction modéré.',
  },
  {
    id: 'balanced',
    label: 'Équilibré',
    description: 'Compromis recommandé entre rapidité, charge CPU et taille finale.',
  },
  {
    id: 'maximum',
    label: 'Maximum',
    description: 'Réduction de taille la plus poussée, nécessitant plus de temps.',
  },
];

export const CONFLICT_POLICIES: Array<{
  id: ConflictPolicy;
  label: string;
  description: string;
}> = [
  {
    id: 'rename',
    label: 'Renommer',
    description: 'Conserve les deux fichiers en ajoutant un suffixe (ex. rapport-2.pdf).',
  },
  {
    id: 'skip',
    label: 'Ignorer',
    description: 'Préserve le fichier déjà présent et passe l\'élément en conflit.',
  },
  {
    id: 'overwrite',
    label: 'Remplacer',
    description: 'Écrase le fichier existant uniquement après votre choix explicite.',
  },
];

export const LANGUAGE_OPTIONS: Array<{ id: AppSettings['language']; label: string }> = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'de', label: 'Deutsch' },
  { id: 'it', label: 'Italiano' },
  { id: 'pt', label: 'Português' },
  { id: 'zh', label: '中文 (Mandarin)' },
  { id: 'ja', label: '日本語' },
  { id: 'ar', label: 'العربية' },
  { id: 'ru', label: 'Русский' },
];

export const TECHNICAL_FOLDERS: ReadonlySet<string> = new Set([
  '.git',
  'node_modules',
  'vendor',
  '.config',
  'build',
  'dist',
]);

export const detectTechnicalFolders = (path: string): string[] => {
  const found: string[] = [];
  for (const segment of path.split(/[\\/]/).filter(Boolean)) {
    if (TECHNICAL_FOLDERS.has(segment)) found.push(segment);
  }
  return found;
};

export const sanitizeArchiveName = (name: string): string => {
  const trimmed = (name || '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed
    .replace(/[\\/]/g, '-')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .slice(0, 120);
  return cleaned || 'archive';
};
