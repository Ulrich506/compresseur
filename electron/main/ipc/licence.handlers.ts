import { dialog, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { t } from '../../../shared/i18n';
import { CHANNELS } from '../../preload/api.types';
import type { Services } from '../services';
import type { Handle } from './register';

/** L'interface ne fournit aucun chemin : seul le dialogue natif désigne le fichier de licence. */
export function registerLicenceHandlers(handle: Handle, { licence }: Services, window: () => BrowserWindow | null): void {
  handle(CHANNELS.getLicence, () => licence.info());
  handle(CHANNELS.importLicence, async () => {
    const options: OpenDialogOptions = {
      title: t('Choisir un fichier de licence'),
      buttonLabel: t('Installer'),
      properties: ['openFile'],
      filters: [
        { name: t('Licence'), extensions: ['key'] },
        { name: t('Tous les fichiers'), extensions: ['*'] },
      ],
    };
    const parent = window();
    const { canceled, filePaths } = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return canceled || !filePaths[0] ? null : licence.install(filePaths[0]);
  });
  handle(CHANNELS.removeLicence, () => licence.remove());
}
