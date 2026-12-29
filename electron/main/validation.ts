import { constants, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  archiveNameProblem,
  MIN_VOLUME_BYTES,
  type CompressionRequest,
  type ExtractionRequest,
} from '../../shared/contracts';
import { AppError } from './errors';

const MAX_PATHS = 100_000;
const MAX_SELECTED = 10_000_000;
const MAX_PATH_LENGTH = 32_768;

function invalid(details: string): AppError {
  return new AppError('INVALID_REQUEST', 'La demande est invalide.', details, false);
}

export function asString(value: unknown, field: string, maxLength = MAX_PATH_LENGTH): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || value.includes('\0')) throw invalid(field);
  return value;
}

/** Développe `~` puis exige un chemin absolu, sans autre interprétation. */
export function asPath(value: unknown, field: string): string {
  const raw = asString(value, field);
  const expanded = raw === '~' || /^~[\\/]/.test(raw) ? path.join(os.homedir(), raw.slice(1)) : raw;
  if (!path.isAbsolute(expanded)) {
    throw new AppError('INVALID_REQUEST', 'Indiquez un chemin complet.', field, false);
  }
  return path.normalize(expanded);
}

export function asPathList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PATHS) throw invalid(field);
  return [...new Set(value.map((item) => asPath(item, field)))];
}

export function asPassword(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return asString(value, 'password', 1024);
}

export function asId(value: unknown): string {
  const id = asString(value, 'id', 64);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw invalid('id');
  return id;
}

function asObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalid('demande');
  return value as Record<string, unknown>;
}

function asChoice<T extends string>(value: unknown, choices: readonly T[], field: string): T {
  if (!choices.includes(value as T)) throw invalid(field);
  return value as T;
}

function asBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw invalid(field);
  return value;
}

function asCount(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw invalid(field);
  return value as number;
}

export function parseCompressionRequest(value: unknown): CompressionRequest {
  const raw = asObject(value);
  const archiveName = asString(raw.archiveName, 'archiveName', 1024).trim();
  const problem = archiveNameProblem(archiveName);
  if (problem) throw new AppError('INVALID_REQUEST', problem, 'archiveName', false);
  const format = asChoice(raw.format, ['zip', 'tar.zst', 'tar.gz', '7z'] as const, 'format');
  const password = asPassword(raw.password);
  if (password && format !== 'zip' && format !== '7z') {
    throw new AppError('INVALID_REQUEST', 'Ce format ne prend pas en charge le chiffrement.', null, false);
  }
  const volumeBytes = raw.volumeBytes === undefined ? undefined : asCount(raw.volumeBytes, 'volumeBytes');
  if (volumeBytes !== undefined && volumeBytes < MIN_VOLUME_BYTES) {
    throw new AppError('INVALID_REQUEST', 'Un volume doit faire au moins 1 Mo.', null, false);
  }
  return {
    sourcePaths: asPathList(raw.sourcePaths, 'sourcePaths'),
    format,
    level: asChoice(raw.level, ['fast', 'balanced', 'maximum'] as const, 'level'),
    archiveName,
    destinationPath: asPath(raw.destinationPath, 'destinationPath'),
    preserveStructure: asBoolean(raw.preserveStructure, 'preserveStructure'),
    includeHiddenFiles: asBoolean(raw.includeHiddenFiles, 'includeHiddenFiles'),
    password,
    volumeBytes,
  };
}

export function parseExtractionRequest(value: unknown): ExtractionRequest {
  const raw = asObject(value);
  let selectedEntries: string[] | null = null;
  if (raw.selectedEntries !== null) {
    if (!Array.isArray(raw.selectedEntries) || raw.selectedEntries.length === 0 || raw.selectedEntries.length > MAX_SELECTED) {
      throw invalid('selectedEntries');
    }
    selectedEntries = raw.selectedEntries.map((item) => asString(item, 'selectedEntries'));
  }
  return {
    archivePath: asPath(raw.archivePath, 'archivePath'),
    format: asChoice(raw.format, ['zip', 'tar.zst', 'tar.gz', '7z', 'rar'] as const, 'format'),
    selectedEntries,
    expectedBytes: raw.expectedBytes === null ? null : asCount(raw.expectedBytes, 'expectedBytes'),
    expectedEntries: asCount(raw.expectedEntries, 'expectedEntries'),
    destinationPath: asPath(raw.destinationPath, 'destinationPath'),
    conflictPolicy: asChoice(raw.conflictPolicy, ['rename', 'skip', 'overwrite'] as const, 'conflictPolicy'),
    password: asPassword(raw.password),
  };
}

export async function requireReadable(target: string): Promise<void> {
  try {
    await fs.access(target, constants.R_OK);
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    // Un lien symbolique rompu reste archivable : il est conservé, pas suivi.
    if (missing && (await fs.lstat(target).then((s) => s.isSymbolicLink(), () => false))) return;
    throw missing
      ? new AppError('SOURCE_NOT_FOUND', `« ${path.basename(target)} » n’existe plus.`)
      : new AppError('PERMISSION_DENIED', `« ${path.basename(target)} » n’est pas lisible.`);
  }
}

export async function requireWritableDirectory(target: string): Promise<void> {
  const stat = await fs.stat(target).catch(() => null);
  if (!stat) throw new AppError('DESTINATION_INVALID', 'Le dossier de destination n’existe pas.');
  if (!stat.isDirectory()) throw new AppError('DESTINATION_INVALID', 'La destination n’est pas un dossier.');
  await fs.access(target, constants.W_OK).catch(() => {
    throw new AppError('PERMISSION_DENIED', 'Vous n’avez pas le droit d’écrire dans le dossier de destination.');
  });
}

export async function requireAbsent(target: string): Promise<void> {
  if (await fs.lstat(target).catch(() => null)) {
    throw new AppError('FILE_EXISTS', `« ${path.basename(target)} » existe déjà dans la destination. Choisissez un autre nom.`);
  }
}
