import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { protocol, type Session } from 'electron';

export const APP_SCHEME = 'app';
export const APP_ORIGIN = 'app://project-archive';

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

/** À appeler avant `app.whenReady()`. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }]);
}

/** Fichier de l'interface correspondant à l'URL, ou `null` hors du dossier servi. */
export function resolveAsset(root: string, url: string): string | null {
  const { pathname } = new URL(url);
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = path.resolve(root, `.${relative === '/' ? '/index.html' : relative}`);
  return file.startsWith(root + path.sep) && MIME[path.extname(file)] ? file : null;
}

export function serveInterface(session: Session, root: string): void {
  session.protocol.handle(APP_SCHEME, async (request) => {
    const headers = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' };
    const file = request.url.startsWith(`${APP_ORIGIN}/`) ? resolveAsset(root, request.url) : null;
    const body = file ? await readFile(file).catch(() => null) : null;
    if (!body) return new Response('Introuvable', { status: 404, headers });
    return new Response(new Uint8Array(body), { headers: { ...headers, 'Content-Type': MIME[path.extname(file!)] } });
  });
}

/** Aucune requête réseau : seules l'interface locale et, en développement, Vite. */
export function blockNetwork(session: Session, devServerUrl: string | null): void {
  const devHost = devServerUrl ? new URL(devServerUrl).host : null;
  session.webRequest.onBeforeRequest((details, callback) => {
    const { protocol: scheme, host } = new URL(details.url);
    const local = scheme === `${APP_SCHEME}:` || scheme === 'devtools:' || scheme === 'data:' || scheme === 'blob:';
    callback({ cancel: !local && host !== devHost });
  });
}
