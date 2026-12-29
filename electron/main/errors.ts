import type { AppErrorData, Result } from '../../shared/contracts';

/** Erreur dont le message est destiné à l'utilisateur. */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: string | null = null,
    readonly retryable = true
  ) {
    super(message);
    this.name = 'AppError';
  }

  static from(data: AppErrorData): AppError {
    return new AppError(data.code, data.message, data.details ?? null, data.retryable);
  }
}

export function toErrorData(error: unknown): AppErrorData {
  if (error instanceof AppError) {
    const { code, message, details, retryable } = error;
    return { code, message, details, retryable };
  }
  return {
    code: 'INTERNAL',
    message: 'Une erreur interne est survenue.',
    details: error instanceof Error ? error.message : String(error),
    retryable: true,
  };
}

export async function toResult<T>(action: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await action() };
  } catch (error) {
    return { ok: false, error: toErrorData(error) };
  }
}
