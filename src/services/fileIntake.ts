/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Utilitaire de lecture locale des fichiers et dossiers déposés par l'utilisateur.
 * Conserve l'arborescence relative, les fichiers cachés et n'exclut jamais
 * les dossiers techniques (.git, node_modules, vendor, .config, build, dist).
 */

import { SelectedEntry } from '../types/archive';
import { createId, detectTechnicalFolders, isHiddenPath } from '../utils/formatters';

interface MinimalFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
}

interface MinimalFileSystemFileEntry extends MinimalFileSystemEntry {
  isFile: true;
  file: (success: (file: File) => void, error?: (err: DOMException) => void) => void;
}

interface MinimalFileSystemDirectoryReader {
  readEntries: (
    success: (entries: MinimalFileSystemEntry[]) => void,
    error?: (err: DOMException) => void
  ) => void;
}

interface MinimalFileSystemDirectoryEntry extends MinimalFileSystemEntry {
  isDirectory: true;
  createReader: () => MinimalFileSystemDirectoryReader;
}

function readAllDirectoryEntries(
  reader: MinimalFileSystemDirectoryReader
): Promise<MinimalFileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const collected: MinimalFileSystemEntry[] = [];
    const readNext = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(collected);
          } else {
            collected.push(...batch);
            readNext();
          }
        },
        (err) => reject(err)
      );
    };
    readNext();
  });
}

function readFileFromEntry(entry: MinimalFileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

async function traverseDirectory(
  entry: MinimalFileSystemDirectoryEntry,
  basePath: string
): Promise<{
  totalBytes: number;
  fileCount: number;
  folderCount: number;
  technicalFolders: Set<string>;
}> {
  let totalBytes = 0;
  let fileCount = 0;
  let folderCount = 0;
  const technicalFolders = new Set<string>();

  for (const name of detectTechnicalFolders(basePath)) {
    technicalFolders.add(name);
  }

  const reader = entry.createReader();
  const children = await readAllDirectoryEntries(reader);

  for (const child of children) {
    const childPath = `${basePath}/${child.name}`;
    for (const found of detectTechnicalFolders(childPath)) {
      technicalFolders.add(found);
    }

    if (child.isFile) {
      try {
        const file = await readFileFromEntry(child as MinimalFileSystemFileEntry);
        totalBytes += file.size;
        fileCount += 1;
      } catch {
        fileCount += 1;
      }
    } else if (child.isDirectory) {
      folderCount += 1;
      const sub = await traverseDirectory(child as MinimalFileSystemDirectoryEntry, childPath);
      totalBytes += sub.totalBytes;
      fileCount += sub.fileCount;
      folderCount += sub.folderCount;
      for (const found of sub.technicalFolders) {
        technicalFolders.add(found);
      }
    }
  }

  return { totalBytes, fileCount, folderCount, technicalFolders };
}

export async function entriesFromDataTransfer(dataTransfer: DataTransfer): Promise<SelectedEntry[]> {
  const items = Array.from(dataTransfer.items || []);
  const supportsEntries = items.some(
    (item) => typeof (item as DataTransferItem & { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry === 'function'
  );

  if (!supportsEntries) {
    return entriesFromFileList(dataTransfer.files);
  }

  const results: SelectedEntry[] = [];
  for (const item of items) {
    if (item.kind !== 'file') continue;
    const rawEntry = (
      item as DataTransferItem & { webkitGetAsEntry?: () => MinimalFileSystemEntry | null }
    ).webkitGetAsEntry?.();

    if (!rawEntry) {
      const fallbackFile = item.getAsFile();
      if (fallbackFile) {
        results.push(entryFromSingleFile(fallbackFile));
      }
      continue;
    }

    if (rawEntry.isDirectory) {
      const stats = await traverseDirectory(
        rawEntry as unknown as MinimalFileSystemDirectoryEntry,
        rawEntry.name
      );
      results.push({
        id: createId('dir'),
        name: rawEntry.name,
        relativePath: rawEntry.name,
        kind: 'folder',
        mimeType: 'inode/directory',
        sizeBytes: stats.totalBytes,
        fileCount: stats.fileCount,
        folderCount: stats.folderCount,
        isHidden: isHiddenPath(rawEntry.name),
        containsTechnicalFolders: Array.from(stats.technicalFolders),
        source: 'local',
      });
    } else {
      try {
        const file = await readFileFromEntry(
          rawEntry as unknown as MinimalFileSystemFileEntry
        );
        results.push(entryFromSingleFile(file));
      } catch {
        const fallbackFile = item.getAsFile();
        if (fallbackFile) {
          results.push(entryFromSingleFile(fallbackFile));
        }
      }
    }
  }

  return results;
}

export function entryFromSingleFile(file: File): SelectedEntry {
  const relativePath =
    (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
  return {
    id: createId('file'),
    name: file.name,
    relativePath,
    kind: 'file',
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    fileCount: 1,
    folderCount: 0,
    isHidden: isHiddenPath(relativePath),
    containsTechnicalFolders: detectTechnicalFolders(relativePath),
    lastModified: file.lastModified,
    source: 'local',
    rawFile: file,
  };
}

/**
 * Regroupe les fichiers issus d'un sélecteur de dossier (`webkitdirectory`)
 * en une entrée dossier racine unique avec compteurs exacts.
 */
export function entriesFromFileList(fileList: FileList | File[], isFolderPicker = false): SelectedEntry[] {
  const files = Array.from(fileList || []);
  if (files.length === 0) return [];

  if (!isFolderPicker) {
    return files.map(entryFromSingleFile);
  }

  const grouped = new Map<
    string,
    {
      totalBytes: number;
      fileCount: number;
      subFolders: Set<string>;
      technicalFolders: Set<string>;
      lastModified: number;
    }
  >();

  for (const file of files) {
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const segments = rel.split('/').filter(Boolean);
    const rootName = segments.length > 1 ? segments[0] : file.name;

    if (!grouped.has(rootName)) {
      grouped.set(rootName, {
        totalBytes: 0,
        fileCount: 0,
        subFolders: new Set<string>(),
        technicalFolders: new Set<string>(),
        lastModified: file.lastModified,
      });
    }

    const bucket = grouped.get(rootName)!;
    bucket.totalBytes += file.size;
    bucket.fileCount += 1;
    bucket.lastModified = Math.max(bucket.lastModified, file.lastModified);

    for (let i = 1; i < segments.length - 1; i += 1) {
      bucket.subFolders.add(segments.slice(0, i + 1).join('/'));
    }

    for (const tech of detectTechnicalFolders(rel)) {
      bucket.technicalFolders.add(tech);
    }
  }

  return Array.from(grouped.entries()).map(([rootName, bucket]) => ({
    id: createId('dir'),
    name: rootName,
    relativePath: rootName,
    kind: 'folder',
    mimeType: 'inode/directory',
    sizeBytes: bucket.totalBytes,
    fileCount: bucket.fileCount,
    folderCount: bucket.subFolders.size,
    isHidden: isHiddenPath(rootName),
    containsTechnicalFolders: Array.from(bucket.technicalFolders),
    lastModified: bucket.lastModified,
    source: 'local',
  }));
}
