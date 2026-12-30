/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Façade utilisée par l'interface. Les composants ne connaissent ni l'IPC
 * ni le protocole du moteur ; un échec se traduit par `ArchiveServiceError`.
 */

import type { AppErrorData, Result } from '../../shared/contracts';
import type { ProjectArchiveApi } from '../../electron/preload/api.types';
import { translateMessage } from '../../shared/i18n';

type Unwrapped<T> = T extends (...args: infer A) => Promise<Result<infer R>> ? (...args: A) => Promise<R> : T;

export type ArchiveService = { [K in keyof ProjectArchiveApi]: Unwrapped<ProjectArchiveApi[K]> };

export class ArchiveServiceError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(data: AppErrorData) {
    super(data.message);
    this.name = 'ArchiveServiceError';
    this.code = data.code;
    this.retryable = data.retryable;
  }
}

export function errorMessage(error: unknown): string {
  return translateMessage(error instanceof ArchiveServiceError ? error.message : 'Une erreur inattendue est survenue.');
}

export function errorCode(error: unknown): string | null {
  return error instanceof ArchiveServiceError ? error.code : null;
}

/** Implémentation Electron : déballe les résultats transmis par le preload. */
export function createElectronArchiveService(api: ProjectArchiveApi): ArchiveService {
  const direct = new Set(['resolveDroppedPaths', 'subscribeToJobEvents']);
  const wrap = (call: (...args: unknown[]) => Promise<Result<unknown>>) => async (...args: unknown[]) => {
    const result = await call(...args);
    if (result.ok) return result.value;
    throw new ArchiveServiceError(result.error);
  };
  return Object.fromEntries(
    Object.entries(api).map(([name, call]) => [name, direct.has(name) ? call : wrap(call as never)])
  ) as unknown as ArchiveService;
}
