import { describe, expect, it } from 'vitest';
import { archiveNameProblem, type ArchiveNode } from '../../shared/contracts';
import {
  compactSelection,
  computeCompressionDelta,
  formatBytes,
  formatDuration,
  indexTree,
  stripArchiveExtension,
  suggestArchiveName,
} from '../../src/utils/formatters';

const file = (path: string, sizeBytes = 1): ArchiveNode => ({
  name: path.split('/').at(-1)!, path, kind: 'file', sizeBytes, hidden: false,
});
const folder = (path: string, children: ArchiveNode[]): ArchiveNode => ({
  name: path.split('/').at(-1)!, path, kind: 'folder', sizeBytes: 0, hidden: false, children,
});

describe('formatage', () => {
  it('affiche tailles, durées et écarts en français', () => {
    expect(formatBytes(0)).toBe('0 o');
    expect(formatBytes(1536)).toBe('1,5 Ko');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5,0 Go');
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(65_000)).toBe('1 min 05 s');
    expect(formatDuration(3_720_000)).toBe('1 h 02 min');
    expect(computeCompressionDelta(1000, 250)).toBe('-75,0 %');
    expect(computeCompressionDelta(1000, 1100)).toBe('+10,0 %');
    expect(computeCompressionDelta(0, 10)).toBe('—');
  });

  it('propose un nom d’archive valide', () => {
    expect(stripArchiveExtension('sauvegarde.tar.zst')).toBe('sauvegarde');
    expect(stripArchiveExtension('gros.7z.001')).toBe('gros');
    for (const name of ['a:b?.txt', '...', 'Été 2026/', '.config', 'fin. ']) {
      expect(archiveNameProblem(suggestArchiveName(name)), name).toBeNull();
    }
  });

  it('refuse les noms d’archive dangereux', () => {
    for (const bad of ['', '  ', '../x', 'a/b', 'a\\b', 'a:b', 'NUL', 'com1.txt', 'fin.', '..', 'x'.repeat(201), 'a\u0000']) {
      expect(archiveNameProblem(bad), JSON.stringify(bad)).not.toBeNull();
    }
    expect(archiveNameProblem('Projet été — v2')).toBeNull();
  });
});

describe('sélection dans l’arborescence', () => {
  const tree = [folder('a', [file('a/1', 10), folder('a/b', [file('a/b/2', 20), file('a/b/3', 30)]), folder('a/vide', [])]), file('seul', 5)];
  const index = indexTree(tree);

  it('compte les dossiers vides comme des éléments', () => {
    expect(index.leaves.map((leaf) => leaf.path)).toEqual(['a/1', 'a/b/2', 'a/b/3', 'a/vide', 'seul']);
    expect(index.folders.get('a')).toEqual({ start: 0, end: 4, sizeBytes: 60 });
    expect(index.folders.get('a/b')).toEqual({ start: 1, end: 3, sizeBytes: 50 });
  });

  it('transmet la sélection minimale au moteur', () => {
    const select = (...paths: string[]) => compactSelection(tree, index, new Set(paths));
    expect(select('a/1', 'a/b/2', 'a/b/3', 'a/vide', 'seul')).toBeNull();
    expect(select('a/b/2', 'a/b/3')).toEqual(['a/b']);
    expect(select('a/b/2', 'seul')).toEqual(['a/b/2', 'seul']);
    expect(select('a/1', 'a/b/2', 'a/b/3', 'a/vide')).toEqual(['a']);
    expect(select('a/vide')).toEqual(['a/vide']);
  });
});
