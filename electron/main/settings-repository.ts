import path from 'node:path';
import { CONCURRENCY_CHOICES, type AppSettings, type SecurityLimits } from '../../shared/contracts';
import { AppError } from './errors';
import type { StorageClient } from './storage-client';
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../../shared/i18n';

const GIB = 1024 ** 3;

export const DEFAULT_LIMITS: SecurityLimits = {
  maxEntries: 1_000_000,
  maxTotalBytes: 1024 * GIB,
  maxRatio: 1000,
  maxDurationSeconds: 24 * 3600,
};

const LIMIT_BOUNDS: Record<keyof SecurityLimits, [number, number]> = {
  maxEntries: [1, 10_000_000],
  maxTotalBytes: [1024 ** 2, 64 * 1024 * GIB],
  maxRatio: [10, 1_000_000],
  maxDurationSeconds: [60, 30 * 24 * 3600],
};

export function defaultSettings(
  defaultDestination: string,
  tempDirectoryPath: string,
  language: Language = DEFAULT_LANGUAGE
): AppSettings {
  return {
    schemaVersion: 1,
    language,
    theme: 'light',
    defaultDestination,
    afterOperation: 'stay',
    notificationsEnabled: true,
    defaultFormat: 'tar.zst',
    defaultLevel: 'balanced',
    preserveStructure: true,
    includeHiddenFiles: true,
    maxConcurrentJobs: 1,
    parallelProcessing: true,
    tempDirectoryPath,
    autoCleanTempOnExit: true,
    securityLimits: DEFAULT_LIMITS,
    logLevel: 'info',
  };
}

const oneOf = (...choices: unknown[]) => (value: unknown) => choices.includes(value);
const isBoolean = (value: unknown) => typeof value === 'boolean';
const isAbsolutePath = (value: unknown) =>
  typeof value === 'string' && value.length <= 4096 && !value.includes('\0') && path.isAbsolute(value);

export function isValidLimits(value: unknown): value is SecurityLimits {
  if (value === null || typeof value !== 'object') return false;
  const keys = Object.keys(LIMIT_BOUNDS) as Array<keyof SecurityLimits>;
  if (Object.keys(value).length !== keys.length) return false;
  return keys.every((key) => {
    const n = (value as Record<string, unknown>)[key];
    const [min, max] = LIMIT_BOUNDS[key];
    return Number.isSafeInteger(n) && (n as number) >= min && (n as number) <= max;
  });
}

const VALIDATORS: { [K in Exclude<keyof AppSettings, 'schemaVersion'>]: (value: unknown) => boolean } = {
  language: isLanguage,
  theme: oneOf('light', 'dark'),
  defaultDestination: isAbsolutePath,
  afterOperation: oneOf('stay', 'open_operations', 'open_destination'),
  notificationsEnabled: isBoolean,
  defaultFormat: oneOf('zip', 'tar.zst', 'tar.gz', '7z'),
  defaultLevel: oneOf('fast', 'balanced', 'maximum'),
  preserveStructure: isBoolean,
  includeHiddenFiles: isBoolean,
  maxConcurrentJobs: oneOf(...CONCURRENCY_CHOICES),
  parallelProcessing: isBoolean,
  tempDirectoryPath: isAbsolutePath,
  autoCleanTempOnExit: isBoolean,
  securityLimits: isValidLimits,
  logLevel: oneOf('error', 'info', 'debug'),
};

export function validatePatch(patch: unknown): Partial<AppSettings> {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new AppError('INVALID_REQUEST', 'Paramètres invalides.', null, false);
  }
  for (const [key, value] of Object.entries(patch)) {
    const validate = Object.hasOwn(VALIDATORS, key) ? VALIDATORS[key as keyof typeof VALIDATORS] : undefined;
    if (!validate?.(value)) {
      throw new AppError('INVALID_REQUEST', 'Cette valeur de paramètre n’est pas acceptée.', key, false);
    }
  }
  return patch as Partial<AppSettings>;
}

/**
 * Reprend chaque valeur stockée encore valide, la valeur par défaut sinon.
 * Les migrations de schéma futures s'appliquent ici, avant la fusion.
 */
export function mergeStored(stored: unknown, defaults: AppSettings): AppSettings {
  const merged: Record<string, unknown> = { ...defaults };
  if (stored !== null && typeof stored === 'object') {
    for (const [key, validate] of Object.entries(VALIDATORS)) {
      const value = (stored as Record<string, unknown>)[key];
      if (validate(value)) merged[key] = value;
    }
  }
  return merged as unknown as AppSettings;
}

export class SettingsRepository {
  private current: AppSettings;

  constructor(
    private readonly storage: StorageClient,
    private readonly defaults: AppSettings
  ) {
    this.current = defaults;
  }

  get(): AppSettings {
    return this.current;
  }

  async load(): Promise<AppSettings> {
    this.current = mergeStored(await this.storage.request('get_settings'), this.defaults);
    return this.current;
  }

  async update(patch: unknown): Promise<AppSettings> {
    return this.save({ ...this.current, ...validatePatch(patch) });
  }

  /** Ne rétablit que les préférences : l'historique et les fichiers sont intacts. */
  reset(): Promise<AppSettings> {
    return this.save(this.defaults);
  }

  private async save(next: AppSettings): Promise<AppSettings> {
    const previous = this.current;
    this.current = next;
    try {
      await this.storage.request('save_settings', next);
    } catch (error) {
      this.current = previous;
      throw error;
    }
    return next;
  }
}
