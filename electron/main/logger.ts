import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

export type LogLevel = 'error' | 'info' | 'debug';
const RANK: Record<LogLevel, number> = { error: 0, info: 1, debug: 2 };
const MAX_BYTES = 1024 * 1024;
const KEPT_FILES = 3;

/** Remplace tout chemin absolu par sa seule extension : ni dossier ni nom de fichier. */
export function maskPaths(text: string): string {
  return text.replace(
    /(?:\b[A-Za-z]:[\\/]|\\\\|(?<![\w.:/])~?\/)[^\n"'«»<>|]*/g,
    (found) => `<chemin${/\.[A-Za-z0-9]{1,8}(?=\s*$)/.exec(found)?.[0].trim() ?? ''}>`
  );
}

export interface Logger {
  error(message: string): void;
  info(message: string): void;
  debug(message: string): void;
}

/** Journal local à rotation. Reçoit des messages, jamais de requête complète. */
export class FileLogger implements Logger {
  private readonly file: string;

  constructor(
    readonly directory: string,
    public level: LogLevel = 'info',
    private readonly maxBytes = MAX_BYTES
  ) {
    this.file = path.join(directory, 'project-archive.log');
  }

  error(message: string): void {
    this.write('error', message);
  }

  info(message: string): void {
    this.write('info', message);
  }

  debug(message: string): void {
    this.write('debug', message);
  }

  private write(level: LogLevel, message: string): void {
    if (RANK[level] > RANK[this.level]) return;
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${maskPaths(message).replace(/\s*\n\s*/g, ' ⏎ ')}\n`;
    try {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      this.rotate(Buffer.byteLength(line));
      appendFileSync(this.file, line, { mode: 0o600 });
    } catch {
      // Un journal indisponible ne doit jamais bloquer une opération.
    }
  }

  private rotate(incoming: number): void {
    if (!existsSync(this.file) || statSync(this.file).size + incoming <= this.maxBytes) return;
    rmSync(`${this.file}.${KEPT_FILES - 1}`, { force: true });
    for (let i = KEPT_FILES - 2; i >= 1; i -= 1) {
      if (existsSync(`${this.file}.${i}`)) renameSync(`${this.file}.${i}`, `${this.file}.${i + 1}`);
    }
    renameSync(this.file, `${this.file}.1`);
  }
}
