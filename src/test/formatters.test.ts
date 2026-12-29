import { describe, it, expect } from 'vitest';
import {
  formatBytes,
  formatDuration,
  getExtensionForFormat,
  sanitizeArchiveName,
  stripArchiveExtension,
  collectSubtreeFilePaths,
  isJobActive,
} from '../utils/formatters';

describe('formatters', () => {
  it('formats bytes in french units', () => {
    expect(formatBytes(0)).toBe('0 o');
    expect(formatBytes(1024)).toBe('1 Ko');
    expect(formatBytes(1536)).toBe('1,5 Ko');
  });

  it('formats duration', () => {
    expect(formatDuration(0)).toBe('—');
    expect(formatDuration(65_000)).toBe('1 min 5 s');
  });

  it('maps archive extensions', () => {
    expect(getExtensionForFormat('zip')).toBe('.zip');
    expect(getExtensionForFormat('tar.zst')).toBe('.tar.zst');
    expect(stripArchiveExtension('project.tar.gz')).toBe('project');
  });

  it('sanitizes archive names', () => {
    expect(sanitizeArchiveName('  mon:archive/../test  ')).toBe('mon-archive-..-test');
  });

  it('collects subtree file paths', () => {
    const paths = collectSubtreeFilePaths({
      id: '1', name: 'root', path: 'root', type: 'folder', sizeBytes: 0,
      children: [
        { id: '2', name: 'a.txt', path: 'root/a.txt', type: 'file', sizeBytes: 1 },
        { id: '3', name: 'b', path: 'root/b', type: 'folder', sizeBytes: 0, children: [
          { id: '4', name: 'c.txt', path: 'root/b/c.txt', type: 'file', sizeBytes: 2 },
        ]},
      ],
    });
    expect(paths).toEqual(['root/a.txt', 'root/b/c.txt']);
  });

  it('detects active statuses', () => {
    expect(isJobActive('processing')).toBe(true);
    expect(isJobActive('completed')).toBe(false);
  });
});
