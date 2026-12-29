import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { AppError, toErrorData, toResult } from '../errors';
import type { Logger } from '../logger';

export type Handle = (channel: string, handler: (...args: unknown[]) => unknown) => void;

/** Chaque message est accepté seulement s'il vient du cadre principal de l'interface. */
export function createHandle(isTrustedSender: (event: IpcMainInvokeEvent) => boolean, logger: Logger): Handle {
  return (channel, handler) => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      if (!isTrustedSender(event)) {
        logger.error(`message IPC refusé sur ${channel}`);
        return { ok: false, error: toErrorData(new AppError('FORBIDDEN', 'Demande refusée.', null, false)) };
      }
      const result = await toResult(() => handler(...args));
      if (!result.ok && result.error.code === 'INTERNAL') logger.error(`${channel} : ${result.error.details}`);
      return result;
    });
  };
}
