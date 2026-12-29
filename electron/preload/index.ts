/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Electron Preload Script - Project Archive
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';

const electronAPI = {
  dialog: {
    openFiles: () => ipcRenderer.invoke('dialog:openFiles'),
    openDirectory: () => ipcRenderer.invoke('dialog:openDirectory'),
    saveFile: (options: any) => ipcRenderer.invoke('dialog:saveFile', options),
    openDestination: (defaultPath?: string) => ipcRenderer.invoke('dialog:openDestination', defaultPath),
  },
  shell: {
    openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
    showItemInFolder: (path: string) => ipcRenderer.invoke('shell:showItemInFolder', path),
  },
  app: {
    getPaths: () => ipcRenderer.invoke('app:getPaths'),
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
    quit: () => ipcRenderer.invoke('app:quit'),
  },
  webUtils: {
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
  },
  fs: {
    collectEntries: (paths: string[]) => ipcRenderer.invoke('fs:collectEntries', paths),
  },
  archive: {
    inspect: (filePath: string) => ipcRenderer.invoke('archive:inspect', filePath),
  },
  storage: {
    getSettings: () => ipcRenderer.invoke('storage:getSettings'),
    saveSettings: (settings: unknown) => ipcRenderer.invoke('storage:saveSettings', settings),
    listHistory: () => ipcRenderer.invoke('storage:listHistory'),
    addHistory: (entry: unknown) => ipcRenderer.invoke('storage:addHistory', entry),
    deleteHistory: (id: string) => ipcRenderer.invoke('storage:deleteHistory', id),
    clearHistory: () => ipcRenderer.invoke('storage:clearHistory'),
    cleanupTemp: () => ipcRenderer.invoke('cache:cleanup'),
  },
  archiveWorker: {
    startJob: (request: unknown) => ipcRenderer.invoke('archive:startJob', request),
    cancelJob: (jobId: string) => ipcRenderer.invoke('archive:cancelJob', jobId),
    getJobStatus: (jobId: string) => ipcRenderer.invoke('archive:getJobStatus', jobId),
    onProgress: (callback: (update: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, update: unknown) => callback(update);
      ipcRenderer.on('archive:progress', handler);
      return () => ipcRenderer.off('archive:progress', handler);
    },
    onJobCompleted: (callback: (result: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, result: unknown) => callback(result);
      ipcRenderer.on('archive:jobCompleted', handler);
      return () => ipcRenderer.off('archive:jobCompleted', handler);
    },
    onJobError: (callback: (error: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, error: unknown) => callback(error);
      ipcRenderer.on('archive:jobError', handler);
      return () => ipcRenderer.off('archive:jobError', handler);
    },
    onJobCancelled: (callback: (result: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, result: unknown) => callback(result);
      ipcRenderer.on('archive:jobCancelled', handler);
      return () => ipcRenderer.off('archive:jobCancelled', handler);
    },
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

declare global {
  interface Window {
    electronAPI: typeof electronAPI;
  }
}
