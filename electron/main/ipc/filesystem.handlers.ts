import { promises as fs } from 'node:fs';
import { dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { CHANNELS } from '../../preload/api.types';
import { AppError } from '../errors';
import type { Services } from '../services';
import { asPath } from '../validation';
import type { Handle } from './register';
import { t } from '../../../shared/i18n';

const ARCHIVE_EXTENSIONS = ['zip', 'zst', 'tzst', 'gz', 'tgz', '7z', 'rar', '001'];

export function registerFilesystemHandlers(
  handle: Handle,
  { jobs, history }: Services,
  window: () => BrowserWindow | null
): void {
  const choose = async (options: OpenDialogOptions): Promise<string[]> => {
    const parent = window();
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  };

  /**
   * Seuls les emplacements d'une opération connue s'ouvrent : l'interface ne
   * peut pas faire ouvrir un chemin arbitraire par le système.
   */
  const requireKnown = async (value: unknown): Promise<string> => {
    const target = asPath(value, 'path');
    const known = [...jobs.list(), ...(await history.list())];
    if (!known.some((item) => target === item.outputPath || target === item.destinationPath)) {
      throw new AppError('FORBIDDEN', 'Cet emplacement ne correspond à aucune opération connue.', null, false);
    }
    return target;
  };

  const statOf = async (target: string) => {
    const stat = await fs.stat(target).catch(() => null);
    if (!stat) throw new AppError('SOURCE_NOT_FOUND', 'Cet élément a été déplacé ou supprimé.');
    return stat;
  };

  handle(CHANNELS.selectFiles, () =>
    choose({ title: t('Ajouter des fichiers'), buttonLabel: t('Ajouter'), properties: ['openFile', 'multiSelections', 'showHiddenFiles'] })
  );
  handle(CHANNELS.selectFolder, () =>
    choose({ title: t('Ajouter un dossier'), buttonLabel: t('Ajouter'), properties: ['openDirectory', 'multiSelections', 'showHiddenFiles'] })
  );
  handle(CHANNELS.selectArchive, async () => {
    const [file] = await choose({
      title: t('Choisir une archive'),
      buttonLabel: t('Inspecter'),
      properties: ['openFile'],
      filters: [
        { name: t('Archives'), extensions: ARCHIVE_EXTENSIONS },
        { name: t('Tous les fichiers'), extensions: ['*'] },
      ],
    });
    return file ?? null;
  });
  handle(CHANNELS.selectDestination, async (current) => {
    const defaultPath = typeof current === 'string' && current ? asPath(current, 'current') : undefined;
    const [folder] = await choose({
      title: t('Choisir un dossier'),
      buttonLabel: t('Choisir'),
      defaultPath,
      properties: ['openDirectory', 'createDirectory'],
    });
    return folder ?? null;
  });

  handle(CHANNELS.openPath, async (value) => {
    const target = await requireKnown(value);
    if (!(await statOf(target)).isDirectory()) {
      throw new AppError('INVALID_REQUEST', 'Seul un dossier peut être ouvert.', null, false);
    }
    // Sous macOS, un dossier « .app » serait exécuté : il est seulement montré.
    if (process.platform === 'darwin') return shell.showItemInFolder(target);
    const failure = await shell.openPath(target);
    if (failure) throw new AppError('IO_ERROR', 'Le système n’a pas pu ouvrir ce dossier.', failure);
  });
  handle(CHANNELS.revealPath, async (value) => {
    const target = await requireKnown(value);
    // Une archive en volumes n'existe que sous la forme de ses parties.
    const shown = (await fs.stat(target).catch(() => null)) ? target : `${target}.001`;
    await statOf(shown);
    shell.showItemInFolder(shown);
  });
}
