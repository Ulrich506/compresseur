/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  isFinalStatus,
  type ArchiveNode,
  type JobStatus,
  type StageTimestamp,
  type Verification,
} from '../../shared/contracts';
import { currentLanguage, t } from '../../shared/i18n';

/** Le français emploie la virgule décimale ; l'anglais et le malagasy, le point. */
const localNumber = (value: string) => (currentLanguage() === 'fr' ? value.replace('.', ',') : value);

/** Mois abrégés malagasy : Chromium ne fournit pas toujours cette langue. */
const MALAGASY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mey', 'Jon', 'Jol', 'Aog', 'Sep', 'Okt', 'Nov', 'Des'];

function localDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  if (currentLanguage() !== 'mg') {
    return new Intl.DateTimeFormat(currentLanguage() === 'fr' ? 'fr-FR' : 'en-GB', options).format(date);
  }
  const two = (value: number) => String(value).padStart(2, '0');
  const day = options.day ? [two(date.getDate()), MALAGASY_MONTHS[date.getMonth()], options.year ? date.getFullYear() : ''] : [];
  return [...day, `${two(date.getHours())}:${two(date.getMinutes())}`].filter(Boolean).join(' ');
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${t('o')}`;
  const k = 1024;
  const units = [t('o'), t('Ko'), t('Mo'), t('Go'), t('To')];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, i);
  const formatted = i === 0 ? Math.round(value).toString() : value.toFixed(decimals);
  return `${localNumber(formatted)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  return `${formatBytes(bytesPerSec, 1)}/s`;
}

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds} s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return t('{0} min {1} s', minutes, seconds.toString().padStart(2, '0'));
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return t('{0} h {1} min', hours, remMinutes.toString().padStart(2, '0'));
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return localDate(date, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = localDate(date, {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (isToday) {
    return t('Aujourd\'hui, {0}', timeStr);
  }

  return localDate(date, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeCompressionDelta(originalBytes: number, finalBytes: number): string {
  if (originalBytes <= 0 || finalBytes <= 0) return '—';
  const ratio = ((finalBytes - originalBytes) / originalBytes) * 100;
  const percent = currentLanguage() === 'fr' ? ' %' : '%';
  const abs = Math.abs(ratio).toFixed(1);
  if (ratio < -0.1) return `-${localNumber(abs)}${percent}`;
  if (ratio > 0.1) return `+${localNumber(abs)}${percent}`;
  return `0${percent}`;
}

export function stripArchiveExtension(fileName: string): string {
  return fileName.replace(/\.(tar\.zst|tar\.gz|tgz|tzst|zip|7z|rar|zst|gz)(\.\d{3})?$/i, '') || fileName;
}

/** Nom proposé d'après la sélection : les caractères interdits sont remplacés. */
export function suggestArchiveName(name: string): string {
  return (
    stripArchiveExtension(name)
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
      .replace(/^[-\s]+|[-.\s]+$/g, '')
      .slice(0, 100) || 'archive'
  );
}

export function getJobStatusLabel(status: StageTimestamp['status']): string {
  switch (status) {
    case 'pending':
      return t('En attente');
    case 'starting':
      return t('Initialisation');
    case 'analyzing':
      return t('Analyse');
    case 'processing':
      return t('En cours');
    case 'verifying':
      return t('Vérification');
    case 'publishing':
      return t('Finalisation');
    case 'cancel_requested':
      return 'Annulation…';
    case 'completed':
      return t('Terminée');
    case 'cancelled':
      return t('Annulée');
    case 'error':
      return t('Échec');
    case 'interrupted':
      return t('Interrompue');
  }
}

export function getVerificationLabel(verification: Verification | undefined, status: JobStatus): string {
  if (verification === 'passed') return t('Contrôles d’intégrité réussis');
  if (verification === 'structure_only') return t('Structure valide (aucune somme de contrôle dans l’archive)');
  return isFinalStatus(status) ? t('Non effectuée') : t('En attente');
}

/** Vrai si un processus moteur travaille : une tâche en file n'est pas « en cours ». */
export function isJobRunning(status: JobStatus): boolean {
  return !isFinalStatus(status) && status !== 'pending';
}

export function isJobActive(status: JobStatus): boolean {
  return !isFinalStatus(status);
}

const MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', zst: 'application/zstd',
  '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar', tar: 'application/x-tar',
  json: 'application/json', xml: 'application/xml', js: 'text/javascript', mjs: 'text/javascript',
  html: 'text/html', css: 'text/css', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg',
  mp4: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', mov: 'video/quicktime',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
};

/** Type indicatif déduit du nom ; le contenu n'est jamais lu pour l'afficher. */
export function mimeTypeFromName(name: string): string {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  return (extension && MIME_TYPES[extension]) || 'application/octet-stream';
}

/** Nœud sélectionnable : fichier, lien ou dossier vide. */
export function isLeaf(node: ArchiveNode): boolean {
  return node.kind !== 'folder' || !node.children?.length;
}

export interface TreeIndex {
  /** Chemins des nœuds sélectionnables, dans l'ordre de l'arbre. */
  leaves: ArchiveNode[];
  /** Pour chaque dossier non vide : intervalle de ses feuilles et taille totale. */
  folders: Map<string, { start: number; end: number; sizeBytes: number }>;
}

/** Parcours unique de l'arbre : évite tout recalcul par ligne affichée. */
export function indexTree(nodes: ArchiveNode[]): TreeIndex {
  const leaves: ArchiveNode[] = [];
  const folders: TreeIndex['folders'] = new Map();
  const visit = (node: ArchiveNode): number => {
    if (isLeaf(node)) {
      leaves.push(node);
      return node.sizeBytes;
    }
    const start = leaves.length;
    let sizeBytes = 0;
    for (const child of node.children!) sizeBytes += visit(child);
    folders.set(node.path, { start, end: leaves.length, sizeBytes });
    return sizeBytes;
  };
  nodes.forEach(visit);
  return { leaves, folders };
}

/** Sélection minimale transmise au moteur : un dossier complet vaut ses descendants. */
export function compactSelection(nodes: ArchiveNode[], index: TreeIndex, selected: Set<string>): string[] | null {
  if (selected.size === index.leaves.length) return null;
  const counts = [0];
  for (const leaf of index.leaves) counts.push(counts.at(-1)! + (selected.has(leaf.path) ? 1 : 0));
  const result: string[] = [];
  const visit = (node: ArchiveNode) => {
    const range = index.folders.get(node.path);
    if (!range) {
      if (selected.has(node.path)) result.push(node.path);
      return;
    }
    const count = counts[range.end] - counts[range.start];
    if (count === range.end - range.start) result.push(node.path);
    else if (count > 0) node.children!.forEach(visit);
  };
  nodes.forEach(visit);
  return result;
}
