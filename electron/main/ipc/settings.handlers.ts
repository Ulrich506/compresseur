import type { AppSettings, CleanupReport } from '../../../shared/contracts';
import { setLanguage } from '../../../shared/i18n';
import { CHANNELS } from '../../preload/api.types';
import type { Services } from '../services';
import { requireWritableDirectory } from '../validation';
import type { Handle } from './register';

/** Efface les restes d'opérations abandonnées, jamais ceux des tâches actives. */
export function cleanTemporary({ storage, jobs }: Services, tempDirectory: string): Promise<CleanupReport> {
  return storage.request('clean_temporary', { tempDirectory, activeJobs: jobs.runningIds() });
}

export function registerSettingsHandlers(handle: Handle, services: Services): void {
  const { settings, jobs, logger } = services;

  const applied = async (previous: AppSettings, next: AppSettings): Promise<AppSettings> => {
    logger.level = next.logLevel;
    setLanguage(next.language);
    jobs.pump();
    if (previous.tempDirectoryPath !== next.tempDirectoryPath) {
      await cleanTemporary(services, previous.tempDirectoryPath).catch((error) => logger.error(`nettoyage : ${error}`));
    }
    return next;
  };

  handle(CHANNELS.getSettings, () => settings.get());
  handle(CHANNELS.updateSettings, async (patch) => {
    const previous = settings.get();
    const folder = (patch as Partial<AppSettings> | null)?.defaultDestination;
    if (typeof folder === 'string') await requireWritableDirectory(folder);
    return applied(previous, await settings.update(patch));
  });
  handle(CHANNELS.resetSettings, async () => applied(settings.get(), await settings.reset()));
  handle(CHANNELS.cleanTemporaryFiles, () => cleanTemporary(services, settings.get().tempDirectoryPath));
  handle(CHANNELS.getAppInfo, () => services.appInfo());
}
