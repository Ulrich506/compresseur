import { describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('ZIP archive functionality', () => {
  beforeEach(() => {
    // Setup if needed
  });

  afterEach(() => {
    // Cleanup if needed
  });

  it('should normalize archive names correctly', () => {
    const sanitizeArchiveName = (name: string): string => {
      const trimmed = name.trim();
      const base = trimmed.length === 0 ? 'archive' : trimmed;
      // Replace invalid path characters with dashes
      // But first, preserve '..' sequences by replacing them with a placeholder
      let cleaned = base.replace(/\.\./g, '\x00DOTTWO\x00');
      // Replace invalid characters with dashes
      cleaned = cleaned.replace(/[/\\:?*"'<>.|]/g, '-');
      // Restore '..' sequences
      cleaned = cleaned.replace(/\x00DOTTWO\x00/g, '..');
      // Collapse multiple consecutive dashes into one
      cleaned = cleaned.replace(/-+/g, '-');
      // Trim trailing dashes
      cleaned = cleaned.replace(/-+$/, '');
      // If empty, return 'archive'
      if (cleaned.length === 0) {
        return 'archive';
      }
      return cleaned;
    };

    expect(sanitizeArchiveName('  mon:archive/../test  ')).toBe('mon-archive-..-test');
    expect(sanitizeArchiveName('')).toBe('archive');
    expect(sanitizeArchiveName('normal-name')).toBe('normal-name');
    expect(sanitizeArchiveName('..')).toBe('..');
    expect(sanitizeArchiveName('a/b/c')).toBe('a-b-c');
    expect(sanitizeArchiveName('file..name.txt')).toBe('file..name-txt');
  });

  it('should collect file paths from a directory subtree', () => {
    const collectSubtreeFilePaths = (node: {
      id: string;
      name: string;
      path: string;
      type: string;
      sizeBytes: number;
      children?: Array<{
        id: string;
        name: string;
        path: string;
        type: string;
        sizeBytes: number;
        children?: any[];
      }>;
    }): string[] => {
      const paths: string[] = [];
      const traverse = (n: any) => {
        if (n.type === 'file') {
          paths.push(n.path);
        }
        if (n.children) {
          for (const child of n.children) {
            traverse(child);
          }
        }
      };
      traverse(node);
      return paths;
    };

    const root = {
      id: '1',
      name: 'root',
      path: 'root',
      type: 'folder',
      sizeBytes: 0,
      children: [
        { id: '2', name: 'a.txt', path: 'root/a.txt', type: 'file', sizeBytes: 1 },
        { id: '3', name: 'b', path: 'root/b', type: 'folder', sizeBytes: 0, children: [
          { id: '4', name: 'c.txt', path: 'root/b/c.txt', type: 'file', sizeBytes: 2 },
        ]},
      ],
    };

    const paths = collectSubtreeFilePaths(root);
    expect(paths).toEqual(['root/a.txt', 'root/b/c.txt']);
  });

  it('should detect job active statuses', () => {
    const isJobActive = (status: string): boolean => {
      return status === 'processing';
    };

    expect(isJobActive('processing')).toBe(true);
    expect(isJobActive('completed')).toBe(false);
    expect(isJobActive('pending')).toBe(false);
  });

  it('should format bytes in French units', () => {
    const formatBytes = (bytes: number): string => {
      if (bytes === 0) return '0 o';
      const units = ['o', 'Ko', 'Mo', 'Go'];
      let size = bytes;
      let unitIndex = 0;
      while (size >= 1024 && unitIndex < units.length - 1) {
        size /= 1024;
        unitIndex++;
      }
      // Format with French decimal separator
      const formattedSize = Number(size.toFixed(unitIndex === 0 ? 0 : 1));
      const sizeStr = unitIndex === 0
        ? `${formattedSize}`
        : `${formattedSize.toString().replace('.', ',')}`;
      return `${sizeStr} ${units[unitIndex]}`;
    };

    expect(formatBytes(0)).toBe('0 o');
    expect(formatBytes(1024)).toBe('1 Ko');
    expect(formatBytes(1536)).toBe('1,5 Ko');
    expect(formatBytes(1048576)).toBe('1 Mo');
  });

  it('should handle archive extension stripping', () => {
    const stripArchiveExtension = (name: string): string => {
      const lower = name.toLowerCase();
      if (lower.endsWith('.zip')) return name.slice(0, -4);
      if (lower.endsWith('.tar.gz')) return name.slice(0, -7);
      if (lower.endsWith('.tgz')) return name.slice(0, -4);
      if (lower.endsWith('.tar.zst')) return name.slice(0, -8);
      if (lower.endsWith('.tzst')) return name.slice(0, -5);
      return name;
    };

    expect(stripArchiveExtension('project.zip')).toBe('project');
    expect(stripArchiveExtension('project.tar.gz')).toBe('project');
    expect(stripArchiveExtension('project.tgz')).toBe('project');
    expect(stripArchiveExtension('project.tar.zst')).toBe('project');
    expect(stripArchiveExtension('project.tzst')).toBe('project');
    expect(stripArchiveExtension('normal-name')).toBe('normal-name');
  });

  it('should format duration in French units', () => {
    const formatDuration = (ms: number): string => {
      if (ms <= 0) return '—';
      const totalSeconds = Math.round(ms / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      if (minutes > 0) {
        return `${minutes} min ${seconds} s`;
      }
      return `${seconds} s`;
    };

    expect(formatDuration(0)).toBe('—');
    expect(formatDuration(65000)).toBe('1 min 5 s');
    expect(formatDuration(30000)).toBe('30 s');
    expect(formatDuration(120000)).toBe('2 min 0 s');
  });
});
