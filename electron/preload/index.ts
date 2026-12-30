import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { OperationJob } from '../../shared/contracts';
import { CHANNELS, JOB_EVENT_CHANNEL, type JobEventListener, type ProjectArchiveApi } from './api.types';

const api: ProjectArchiveApi = {
  selectFiles: () => ipcRenderer.invoke(CHANNELS.selectFiles),
  selectFolder: () => ipcRenderer.invoke(CHANNELS.selectFolder),
  selectArchive: () => ipcRenderer.invoke(CHANNELS.selectArchive),
  selectDestination: (current) => ipcRenderer.invoke(CHANNELS.selectDestination, current),
  resolveDroppedPaths: (files) => files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
  analyzeSources: (paths) => ipcRenderer.invoke(CHANNELS.analyzeSources, paths),
  inspectArchive: (path, password) => ipcRenderer.invoke(CHANNELS.inspectArchive, path, password),
  cancelInspection: () => ipcRenderer.invoke(CHANNELS.cancelInspection),
  startCompression: (request) => ipcRenderer.invoke(CHANNELS.startCompression, request),
  startExtraction: (request) => ipcRenderer.invoke(CHANNELS.startExtraction, request),
  cancelJob: (jobId) => ipcRenderer.invoke(CHANNELS.cancelJob, jobId),
  retryJob: (jobId, password) => ipcRenderer.invoke(CHANNELS.retryJob, jobId, password),
  getJob: (jobId) => ipcRenderer.invoke(CHANNELS.getJob, jobId),
  getJobs: () => ipcRenderer.invoke(CHANNELS.getJobs),
  clearFinishedJobs: () => ipcRenderer.invoke(CHANNELS.clearFinishedJobs),
  subscribeToJobEvents: (listener: JobEventListener) => {
    const handler = (_event: IpcRendererEvent, job: OperationJob) => listener(job);
    ipcRenderer.on(JOB_EVENT_CHANNEL, handler);
    return () => {
      ipcRenderer.removeListener(JOB_EVENT_CHANNEL, handler);
    };
  },
  openPath: (path) => ipcRenderer.invoke(CHANNELS.openPath, path),
  revealPath: (path) => ipcRenderer.invoke(CHANNELS.revealPath, path),
  getHistory: () => ipcRenderer.invoke(CHANNELS.getHistory),
  deleteHistoryEntry: (id) => ipcRenderer.invoke(CHANNELS.deleteHistoryEntry, id),
  clearHistory: () => ipcRenderer.invoke(CHANNELS.clearHistory),
  getSettings: () => ipcRenderer.invoke(CHANNELS.getSettings),
  updateSettings: (patch) => ipcRenderer.invoke(CHANNELS.updateSettings, patch),
  resetSettings: () => ipcRenderer.invoke(CHANNELS.resetSettings),
  cleanTemporaryFiles: () => ipcRenderer.invoke(CHANNELS.cleanTemporaryFiles),
  getAppInfo: () => ipcRenderer.invoke(CHANNELS.getAppInfo),
  getLicence: () => ipcRenderer.invoke(CHANNELS.getLicence),
  importLicence: () => ipcRenderer.invoke(CHANNELS.importLicence),
  removeLicence: () => ipcRenderer.invoke(CHANNELS.removeLicence),
  openDownloadPage: () => ipcRenderer.invoke(CHANNELS.openDownloadPage),
};

contextBridge.exposeInMainWorld('projectArchive', api);
