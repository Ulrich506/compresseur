/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArchiveFormat, ArchiveNode, JobStatus } from '../types/archive';

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const k = 1024;
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, i);
  const formatted = i === 0 ? Math.round(value).toString() : value.toFixed(decimals);
  return `${formatted.replace('.', ',')} ${units[i]}`;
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
    return `${minutes} min ${seconds.toString().padStart(2, '0')} s`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return `${hours} h ${remMinutes.toString().padStart(2, '0')} min`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);

  if (isToday) {
    return `Aujourd'hui, ${timeStr}`;
  }

  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function computeCompressionDelta(originalBytes: number, finalBytes: number): string {
  if (originalBytes <= 0 || finalBytes <= 0) return '—';
  const ratio = ((finalBytes - originalBytes) / originalBytes) * 100;
  const abs = Math.abs(ratio).toFixed(1).replace('.', ',');
  if (ratio < -0.1) return `-${abs} %`;
  if (ratio > 0.1) return `+${abs} %`;
  return '0 %';
}

export function inferFormatFromFilename(fileName: string): ArchiveFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tar.zst') || lower.endsWith('.tzst') || lower.endsWith('.zst')) {
    return 'tar.zst';
  }
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.gz')) {
    return 'tar.gz';
  }
  if (lower.endsWith('.7z')) {
    return '7z';
  }
  return 'zip';
}

export function stripArchiveExtension(fileName: string): string {
  return fileName.replace(/\.(tar\.zst|tar\.gz|tgz|tzst|zip|7z|rar|zst|gz)$/i, '') || fileName;
}

export function sanitizeArchiveName(name: string): string {
  return name
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function getExtensionForFormat(format: ArchiveFormat): string {
  switch (format) {
    case 'zip':
      return '.zip';
    case 'tar.zst':
      return '.tar.zst';
    case 'tar.gz':
      return '.tar.gz';
    case '7z':
      return '.7z';
  }
}

export function joinDestination(folder: string, fileName: string): string {
  const cleanFolder = folder.replace(/[\\/]+$/, '');
  const sep = cleanFolder.includes('\\') ? '\\' : '/';
  return `${cleanFolder}${sep}${fileName}`;
}

export function getJobStatusLabel(status: JobStatus): string {
  switch (status) {
    case 'pending':
      return 'En attente';
    case 'analyzing':
      return 'Analyse';
    case 'processing':
      return 'En cours';
    case 'verifying':
      return 'Vérification';
    case 'completed':
      return 'Terminé';
    case 'cancelled':
      return 'Annulé';
    case 'error':
      return 'Erreur';
  }
}

export function isJobActive(status: JobStatus): boolean {
  return (
    status === 'pending' ||
    status === 'analyzing' ||
    status === 'processing' ||
    status === 'verifying'
  );
}

export const TECHNICAL_FOLDER_NAMES = new Set([
  '.git',
  'node_modules',
  'vendor',
  '.config',
  'build',
  'dist',
]);

export function detectTechnicalFolders(relativePath: string): string[] {
  const segments = relativePath.split('/').filter(Boolean);
  const found = new Set<string>();
  for (const seg of segments) {
    if (TECHNICAL_FOLDER_NAMES.has(seg)) {
      found.add(seg);
    }
  }
  return Array.from(found);
}

export function isHiddenPath(relativePath: string): boolean {
  return relativePath.split('/').some((seg) => seg.startsWith('.') && seg !== '.' && seg !== '..');
}

export function collectAllFileNodes(nodes: ArchiveNode[]): ArchiveNode[] {
  const files: ArchiveNode[] = [];
  const walk = (list: ArchiveNode[]) => {
    for (const node of list) {
      if (node.type === 'file') {
        files.push(node);
      } else if (node.children) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return files;
}

export function collectAllFolderIds(nodes: ArchiveNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: ArchiveNode[]) => {
    for (const node of list) {
      if (node.type === 'folder') {
        ids.push(node.id);
        if (node.children) walk(node.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

export function collectSubtreeFilePaths(node: ArchiveNode): string[] {
  if (node.type === 'file') return [node.path];
  const paths: string[] = [];
  const walk = (children?: ArchiveNode[]) => {
    if (!children) return;
    for (const child of children) {
      if (child.type === 'file') {
        paths.push(child.path);
      } else {
        walk(child.children);
      }
    }
  };
  walk(node.children);
  return paths;
}

export function collectTreeStats(nodes: ArchiveNode[]): {
  fileCount: number;
  folderCount: number;
  totalBytes: number;
} {
  let fileCount = 0;
  let folderCount = 0;
  let totalBytes = 0;
  const walk = (list: ArchiveNode[]) => {
    for (const node of list) {
      if (node.type === 'file') {
        fileCount += 1;
        totalBytes += node.sizeBytes;
      } else {
        folderCount += 1;
        if (node.children) walk(node.children);
      }
    }
  };
  walk(nodes);
  return { fileCount, folderCount, totalBytes };
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
