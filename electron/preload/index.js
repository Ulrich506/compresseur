// electron/preload/index.ts
var import_electron = require("electron");
var electronAPI = {
  dialog: {
    openFiles: () => import_electron.ipcRenderer.invoke("dialog:openFiles"),
    openDirectory: () => import_electron.ipcRenderer.invoke("dialog:openDirectory"),
    saveFile: (options) => import_electron.ipcRenderer.invoke("dialog:saveFile", options),
    openDestination: (defaultPath) => import_electron.ipcRenderer.invoke("dialog:openDestination", defaultPath)
  },
  shell: {
    openPath: (path) => import_electron.ipcRenderer.invoke("shell:openPath", path),
    showItemInFolder: (path) => import_electron.ipcRenderer.invoke("shell:showItemInFolder", path)
  },
  app: {
    getPaths: () => import_electron.ipcRenderer.invoke("app:getPaths"),
    getVersion: () => import_electron.ipcRenderer.invoke("app:getVersion"),
    quit: () => import_electron.ipcRenderer.invoke("app:quit")
  },
  webUtils: {
    getPathForFile: (file) => import_electron.webUtils.getPathForFile(file)
  },
  archiveWorker: {
    startJob: (request) => import_electron.ipcRenderer.invoke("archive:startJob", request),
    cancelJob: (jobId) => import_electron.ipcRenderer.invoke("archive:cancelJob", jobId),
    getJobStatus: (jobId) => import_electron.ipcRenderer.invoke("archive:getJobStatus", jobId),
    onProgress: (callback) => {
      const handler = (_event, update) => callback(update);
      import_electron.ipcRenderer.on("archive:progress", handler);
      return () => import_electron.ipcRenderer.off("archive:progress", handler);
    },
    onJobCompleted: (callback) => {
      const handler = (_event, result) => callback(result);
      import_electron.ipcRenderer.on("archive:jobCompleted", handler);
      return () => import_electron.ipcRenderer.off("archive:jobCompleted", handler);
    },
    onJobError: (callback) => {
      const handler = (_event, error) => callback(error);
      import_electron.ipcRenderer.on("archive:jobError", handler);
      return () => import_electron.ipcRenderer.off("archive:jobError", handler);
    },
    onJobCancelled: (callback) => {
      const handler = (_event, result) => callback(result);
      import_electron.ipcRenderer.on("archive:jobCancelled", handler);
      return () => import_electron.ipcRenderer.off("archive:jobCancelled", handler);
    }
  }
};
import_electron.contextBridge.exposeInMainWorld("electronAPI", electronAPI);
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Electron Preload Script - Project Archive
 * Pont sécurisé entre le renderer (React) et le main process.
 * Expose uniquement les APIs nécessaires via contextBridge.
 */
//# sourceMappingURL=index.js.map
