import { CHANNELS } from '../../preload/api.types';
import type { Services } from '../services';
import { asId } from '../validation';
import type { Handle } from './register';

export function registerHistoryHandlers(handle: Handle, { history }: Services): void {
  handle(CHANNELS.getHistory, () => history.list());
  handle(CHANNELS.deleteHistoryEntry, async (id) => {
    await history.delete(asId(id));
  });
  handle(CHANNELS.clearHistory, async () => {
    await history.clear();
  });
}
