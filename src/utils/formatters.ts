import type { ArchiveNode } from '../types/archive';

export const getExtensionForFormat = (format: string): string => {
  const map: Record<string, string> = {
    zip: '.zip',
    'tar.gz': '.tar.gz',
    'tar.zst': '.tar.zst',
    tgz: '.tar.gz',
    tzst: '.tar.zst',
  };
  return map[format.toLowerCase()] || '';
};

export const getJobStatusLabel = (status: string): string => {
  const map: Record<string, string> = {
    pending: 'En attente',
    analyzing: 'Analyse',
    processing: 'En cours',
    verifying: 'Vérification',
    publishing: 'Finalisation',
    completed: 'Terminé',
    cancel_requested: 'Annulation demandée',
    cancelled: 'Annulé',
    error: 'Erreur',
  };
  return map[status.toLowerCase()] || status;
};

export const isJobActive = (status: string): boolean => {
  const activeStatuses = ['pending', 'analyzing', 'processing', 'verifying', 'publishing', 'cancel_requested'];
  return activeStatuses.includes(status.toLowerCase());
};

export const joinDestination = (destination: string, filename: string): string => {
  const dest = destination.trim().replace(/\/+$/, '');
  const name = filename.trim().replace(/^\/+/, '');
  if (!dest) return name;
  return `${dest}/${name}`;
};

export const stripArchiveExtension = (filename: string): string => {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.zst') || lower.endsWith('.tzst')) {
    return filename.replace(/\.(tar\.zst|tzst)$/i, '');
  }
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
    return filename.replace(/\.(tar\.gz|tgz)$/i, '');
  }
  if (lower.endsWith('.zip')) return filename.slice(0, -4);
  if (lower.endsWith('.7z')) return filename.slice(0, -3);
  if (lower.endsWith('.rar')) return filename.slice(0, -4);
  return filename;
};

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 o';
  if (bytes === 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  let decimals = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2;
  // avoid trailing zeros like 1,00
  let s = value.toFixed(decimals);
  if (decimals > 0) {
    s = s.replace(/\.?0+$/, (m) => (m.startsWith('.') ? '' : m));
    // keep at least no decimals if integer
    if (s.includes('.')) {
      // trim trailing zeros
      s = s.replace(/0+$/, '').replace(/\.$/, '');
    }
  }
  return `${s.replace('.', ',')} ${units[unit]}`;
};

export const formatSpeed = (bytesPerSec: number): string => {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 o/s';
  return `${formatBytes(bytesPerSec)}/s`;
};

export const formatDuration = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return '—';
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours} h ${minutes} min ${seconds} s`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
};

export const formatDateTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('fr-FR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatRelativeDate = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return "à l'instant";
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `il y a ${diffHours} h`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 7) return `il y a ${diffDays} j`;
  return date.toLocaleDateString('fr-FR');
};

export const computeCompressionDelta = (originalBytes: number, finalBytes: number): string => {
  if (!originalBytes || originalBytes <= 0) return '0 %';
  const ratio = ((originalBytes - finalBytes) / originalBytes) * 100;
  const sign = ratio > 0 ? '-' : ratio < 0 ? '+' : '';
  return `${sign}${Math.abs(ratio).toFixed(1).replace('.', ',')} %`;
};

export const createId = (prefix = 'id'): string => {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
};

export const isHiddenPath = (path: string): boolean => {
  return path
    .split(/[\\/]/)
    .filter(Boolean)
    .some((segment) => segment.startsWith('.') && segment !== '.' && segment !== '..');
};

const TECHNICAL_FOLDERS = new Set([
  '.git',
  'node_modules',
  'vendor',
  '.config',
  'build',
  'dist',
]);

export const detectTechnicalFolders = (path: string): string[] => {
  const found = new Set<string>();
  for (const segment of path.split(/[\\/]/).filter(Boolean)) {
    if (TECHNICAL_FOLDERS.has(segment)) found.add(segment);
  }
  return Array.from(found);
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

export const collectAllFileNodes = (nodes: ArchiveNode[]): ArchiveNode[] => {
  const out: ArchiveNode[] = [];
  const walk = (items: ArchiveNode[]) => {
    for (const node of items) {
      if (node.type === 'file') out.push(node);
      if (node.children?.length) walk(node.children);
    }
  };
  walk(nodes);
  return out;
};

export const collectAllFolderIds = (nodes: ArchiveNode[]): string[] => {
  const out: string[] = [];
  const walk = (items: ArchiveNode[]) => {
    for (const node of items) {
      if (node.type === 'folder') {
        out.push(node.id);
        if (node.children?.length) walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
};

export const collectSubtreeFilePaths = (node: ArchiveNode): string[] => {
  if (node.type === 'file') return [node.path];
  const out: string[] = [];
  const walk = (items: ArchiveNode[]) => {
    for (const child of items) {
      if (child.type === 'file') out.push(child.path);
      if (child.children?.length) walk(child.children);
    }
  };
  walk(node.children || []);
  return out;
};
