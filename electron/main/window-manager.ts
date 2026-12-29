import path from 'node:path';
import { BrowserWindow, type Session, type WebContents, type WebPreferences } from 'electron';
import { APP_ORIGIN } from './app-protocol';

/** Réglages obligatoires de la section 9.4, vérifiés par `tests/e2e/security.test.mjs`. */
export function webPreferences(preload: string): WebPreferences {
  return {
    preload,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webviewTag: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    navigateOnDragDrop: false,
    // Le correcteur orthographique télécharge ses dictionnaires sur Internet.
    spellcheck: false,
  };
}

export function isTrustedUrl(url: string, devServerUrl: string | null): boolean {
  try {
    const { protocol, host } = new URL(url);
    return `${protocol}//${host}` === (devServerUrl ? new URL(devServerUrl).origin : APP_ORIGIN);
  } catch {
    return false;
  }
}

/** Seule permission accordée : copier un chemin dans le presse-papiers. */
export function denyPermissions(session: Session): void {
  const allowed = 'clipboard-sanitized-write';
  session.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === allowed));
  session.setPermissionCheckHandler((_contents, permission) => permission === allowed);
  session.setDevicePermissionHandler(() => false);
}

export function lockNavigation(contents: WebContents, devServerUrl: string | null): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('will-navigate', (event) => {
    if (!isTrustedUrl(event.url, devServerUrl)) event.preventDefault();
  });
  contents.on('will-redirect', (event) => event.preventDefault());
}

export async function createMainWindow(options: {
  preload: string;
  icon: string;
  dark: boolean;
  devServerUrl: string | null;
}): Promise<BrowserWindow> {
  const window = new BrowserWindow({
    title: 'Project Archive',
    width: 1360,
    height: 860,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: options.dark ? '#0D1117' : '#F4F5F7',
    icon: path.resolve(options.icon),
    webPreferences: webPreferences(options.preload),
  });
  window.once('ready-to-show', () => window.show());
  await window.loadURL(options.devServerUrl ?? `${APP_ORIGIN}/`);
  return window;
}
