import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, Menu, session, shell, type IpcMainInvokeEvent } from 'electron';
import type { AppInfo } from '../../shared/contracts';
import { languageFor, setLanguage, t } from '../../shared/i18n';
import { CHANNELS, JOB_EVENT_CHANNEL } from '../preload/api.types';
import { blockNetwork, registerAppScheme, serveInterface } from './app-protocol';
import { verifiedEngine, type EngineLocator } from './engine-integrity';
import { ArchiveProcessManager } from './archive-process-manager';
import { AppError } from './errors';
import { HistoryRepository } from './history-repository';
import { registerArchiveHandlers } from './ipc/archive.handlers';
import { registerFilesystemHandlers } from './ipc/filesystem.handlers';
import { registerHistoryHandlers } from './ipc/history.handlers';
import { createHandle } from './ipc/register';
import { cleanTemporary, registerSettingsHandlers } from './ipc/settings.handlers';
import { registerLicenceHandlers } from './ipc/licence.handlers';
import { JobManager } from './job-manager';
import { LicenceManager } from './licence';
import { FileLogger } from './logger';
import { loadProductConfig } from './product-config';
import type { Services } from './services';
import { defaultSettings, SettingsRepository } from './settings-repository';
import { StorageClient } from './storage-client';
import { createMainWindow, denyPermissions, isTrustedUrl, lockNavigation } from './window-manager';

const here = path.dirname(fileURLToPath(import.meta.url)); // electron/dist
const projectRoot = path.resolve(here, '../..');
const devServerUrl = app.isPackaged ? null : (process.env.PROJECT_ARCHIVE_DEV_URL ?? null);

/** Remplacement réservé au développement et aux tests ; ignoré dans un paquet. */
const product = loadProductConfig(app.isPackaged ? null : (process.env.PROJECT_ARCHIVE_PRODUCT_CONFIG ?? null));

let mainWindow: BrowserWindow | null = null;
let services: Services | null = null;
let quitAllowed = false;
let quitWhenIdle = false;

registerAppScheme();
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'project-archive'));
}

function workerPath(): string {
  const name = process.platform === 'win32' ? 'archive-worker.exe' : 'archive-worker';
  return app.isPackaged
    ? path.join(process.resourcesPath, 'binaries', name)
    : path.join(projectRoot, 'electron/resources/binaries', process.platform, name);
}

/** Hors paquet, le moteur vient d'être compilé : il n'a pas d'empreinte de fabrication. */
function locateEngine(logger: FileLogger): EngineLocator {
  const manifest = app.isPackaged ? path.join(here, 'integrity.json') : process.env.PROJECT_ARCHIVE_INTEGRITY;
  return manifest ? verifiedEngine(workerPath(), manifest, logger) : workerPath;
}

/** Propre à l'utilisateur : le moteur refuse une racine qui ne lui appartient pas. */
function defaultTempDirectory(): string {
  const owner = process.getuid?.() ?? os.userInfo().username.replace(/[^\w-]/g, '_');
  return path.join(app.getPath('temp'), `ProjectArchive-temp-${owner}`);
}

function usualFolders(): AppInfo['suggestedDestinations'] {
  const candidates = [
    ['Documents', 'documents'],
    ['Téléchargements', 'downloads'],
    ['Bureau', 'desktop'],
  ] as const;
  return candidates.flatMap(([label, key]) => {
    try {
      const folder = app.getPath(key);
      return existsSync(folder) && folder !== app.getPath('home') ? [{ label, path: folder }] : [];
    } catch {
      return [];
    }
  });
}

async function createServices(): Promise<Services> {
  const dataDirectory = path.join(app.getPath('userData'), 'data');
  const logger = new FileLogger(path.join(app.getPath('userData'), 'logs'));
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const engine = locateEngine(logger);
  const processes = new ArchiveProcessManager(engine, logger);
  const storage = new StorageClient(engine, dataDirectory, logger);
  const licence = new LicenceManager({ config: product.licensing, directory: dataDirectory, appVersion: app.getVersion(), logger });
  void licence.refresh();
  const history = new HistoryRepository(storage);
  const folders = usualFolders();
  const systemLanguage = languageFor(app.getPreferredSystemLanguages());
  setLanguage(systemLanguage);
  const settings = new SettingsRepository(
    storage,
    defaultSettings(folders[0]?.path ?? app.getPath('home'), defaultTempDirectory(), systemLanguage)
  );
  const jobs = new JobManager({
    processes,
    history,
    settings: () => settings.get(),
    requireFeatures: (features) => licence.require(features),
    logger,
    onJob: (job) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(JOB_EVENT_CHANNEL, job);
    },
    onCrash: () => cleanTemporary(created, settings.get().tempDirectoryPath),
  });
  const appInfo = async (): Promise<AppInfo> => {
    const engine = await storage
      .request<{ version: string; formats: AppInfo['formats'] }>('capabilities')
      .catch((error: Error) => error);
    const failed = engine instanceof Error;
    return {
      version: app.getVersion(),
      engineVersion: failed ? null : engine.version,
      engineError: failed ? engine.message : null,
      engineAltered: engine instanceof AppError && engine.code === 'ENGINE_ALTERED',
      electron: process.versions.electron,
      chromium: process.versions.chrome,
      platform: process.platform,
      arch: process.arch,
      dataDirectory,
      logDirectory: logger.directory,
      onlineLicenceCheck: product.licensing.revocationUrl !== null,
      formats: failed ? {} : engine.formats,
      suggestedDestinations: folders,
    };
  };
  const created: Services = { processes, storage, history, settings, jobs, licence, logger, appInfo };

  // Un stockage en panne n'empêche pas l'application de s'ouvrir : l'interface l'affiche.
  try {
    await settings.load();
    setLanguage(settings.get().language);
    logger.level = settings.get().logLevel;
    const interrupted = await history.markInterrupted();
    const report = await cleanTemporary(created, settings.get().tempDirectoryPath);
    logger.info(
      `démarrage ${app.getVersion()} : ${interrupted} opération(s) interrompue(s), ${report.deletedCount} temporaire(s) effacé(s)`
    );
  } catch (error) {
    logger.error(`démarrage : ${error}`);
  }
  return created;
}

async function openWindow({ settings }: Services): Promise<void> {
  mainWindow = await createMainWindow({
    preload: path.join(here, 'preload.cjs'),
    icon: path.join(app.isPackaged ? process.resourcesPath : path.join(projectRoot, 'electron/resources'), 'icon.png'),
    dark: settings.get().theme === 'dark',
    devServerUrl,
  });
}

/** Fermeture avec des tâches actives : revenir, attendre, ou annuler et quitter. */
async function confirmQuit({ jobs }: Services): Promise<void> {
  const count = jobs.activeCount();
  const options = {
    type: 'warning' as const,
    title: t('Opérations en cours'),
    message: count > 1 ? t('{0} opérations sont encore en cours.', count) : t('Une opération est encore en cours.'),
    detail: t(
      'Une opération annulée ne laisse aucun fichier partiel et vos fichiers d’origine restent intacts. Elle ne reprendra pas à la prochaine ouverture.'
    ),
    buttons: [t('Revenir à l’application'), t('Attendre la fin puis quitter'), t('Annuler les opérations et quitter')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = mainWindow ? await dialog.showMessageBox(mainWindow, options) : await dialog.showMessageBox(options);
  quitWhenIdle = response !== 0;
  mainWindow?.setTitle(quitWhenIdle ? t('Project Archive — fermeture à la fin des opérations') : 'Project Archive');
  if (response === 2) jobs.cancelAll();
  if (quitWhenIdle) {
    void jobs.whenIdle().then(() => {
      if (quitWhenIdle) app.quit();
    });
  }
}

async function shutDown(active: Services): Promise<void> {
  const { settings, storage, logger, processes } = active;
  processes.disconnectAll();
  try {
    if (settings.get().autoCleanTempOnExit) await cleanTemporary(active, settings.get().tempDirectoryPath);
  } catch (error) {
    logger.error(`nettoyage à la fermeture : ${error}`);
  }
  await storage.close();
}

/** Vrai pendant l'affichage de la question ou l'arrêt des services. */
let closing = false;
app.on('before-quit', (event) => {
  if (quitAllowed || !services) return;
  event.preventDefault();
  if (closing) return;
  closing = true;
  const active = services;
  const quitNow = active.jobs.activeCount() === 0;
  (quitNow ? shutDown(active) : confirmQuit(active))
    .catch((error) => active.logger.error(`fermeture : ${error}`))
    .finally(() => {
      closing = false;
      quitAllowed = quitNow;
      if (quitNow) setImmediate(() => app.quit());
    });
});

app.on('window-all-closed', () => app.quit());

app.on('web-contents-created', (_event, contents) => lockNavigation(contents, devServerUrl));

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

if (!app.requestSingleInstanceLock()) {
  quitAllowed = true;
  app.quit();
} else {
  void app
    .whenReady()
    .then(async () => {
      Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
      denyPermissions(session.defaultSession);
      blockNetwork(session.defaultSession, devServerUrl);
      serveInterface(session.defaultSession, path.join(projectRoot, 'dist'));

      services = await createServices();
      const trusted = ({ sender, senderFrame }: IpcMainInvokeEvent) =>
        senderFrame !== null && senderFrame === sender.mainFrame && isTrustedUrl(senderFrame.url, devServerUrl);
      const handle = createHandle(trusted, services.logger);
      registerArchiveHandlers(handle, services);
      registerFilesystemHandlers(handle, services, () => mainWindow);
      registerHistoryHandlers(handle, services);
      registerSettingsHandlers(handle, services);
      registerLicenceHandlers(handle, services, () => mainWindow);
      handle(CHANNELS.openDownloadPage, () => shell.openExternal(product.downloadUrl));
      await openWindow(services);
      mainWindow!.on('close', (event) => {
        if (quitAllowed) return;
        event.preventDefault();
        app.quit();
      });
    })
    .catch((error) => {
      dialog.showErrorBox('Project Archive', `${t('L’application n’a pas pu démarrer.')}\n${error}`);
      quitAllowed = true;
      app.quit();
    });
}
