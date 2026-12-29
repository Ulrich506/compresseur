var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});

// electron/main/main.ts
import { app, BrowserWindow, ipcMain, dialog, shell, protocol, session } from "electron";
import { join } from "path";
import { fileURLToPath } from "url";
import { existsSync, mkdirSync } from "fs";
var __dirname = join(fileURLToPath(import.meta.url), "..");
var isDev = process.env.NODE_ENV === "development" || !app.isPackaged;
app.commandLine.appendSwitch("disable-features", "OutOfBlinkCors");
app.commandLine.appendSwitch("disable-site-isolation-trials");
app.commandLine.appendSwitch("disable-gpu");
app.commandLine.appendSwitch("disable-gpu-compositing");
app.commandLine.appendSwitch("disable-software-rasterizer");
app.commandLine.appendSwitch("disable-gpu-rasterization");
app.commandLine.appendSwitch("disable-accelerated-2d-canvas");
app.commandLine.appendSwitch("disable-accelerated-video-decode");
app.commandLine.appendSwitch("disable-accelerated-video-encode");
app.commandLine.appendSwitch("use-gl", "swiftshader");
app.setAppUserModelId("com.project-archive");
var mainWindow = null;
function createMainWindow() {
  const preloadPath = join(__dirname, "..", "preload", "index.js");
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1040,
    minHeight: 680,
    title: "Project Archive",
    show: false,
    frame: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      webviewTag: false,
      devTools: isDev
    }
  });
  window.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        ]
      }
    });
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https:") || url.startsWith("http:")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file:") && !url.startsWith("app:")) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  if (isDev) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || "http://localhost:3003";
    window.loadURL(devUrl);
    window.webContents.openDevTools({ mode: "detach" });
  } else {
    const indexPath = join(__dirname, "..", "..", "dist", "index.html");
    window.loadFile(indexPath);
  }
  window.once("ready-to-show", () => {
    window.show();
  });
  window.on("closed", () => {
    mainWindow = null;
  });
  return window;
}
app.whenReady().then(() => {
  const tempDir = join(app.getPath("userData"), "tmp");
  if (!existsSync(tempDir)) {
    mkdirSync(tempDir, { recursive: true });
  }
  protocol.handle("app", (request) => {
    const url = new URL(request.url);
    const filePath = join(__dirname, "..", "renderer", url.pathname);
    return new Response(null, { status: 404 });
  });
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        ]
      }
    });
  });
  mainWindow = createMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
ipcMain.handle("dialog:openFiles", async () => {
  if (!mainWindow) return { canceled: true, filePaths: [] };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "S\xE9lectionner des fichiers",
    properties: ["openFile", "multiSelections"],
    buttonLabel: "Ajouter"
  });
  return result;
});
ipcMain.handle("dialog:openDirectory", async () => {
  if (!mainWindow) return { canceled: true, filePaths: [] };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "S\xE9lectionner un dossier",
    properties: ["openDirectory", "createDirectory"],
    buttonLabel: "S\xE9lectionner"
  });
  return result;
});
ipcMain.handle("dialog:saveFile", async (_event, options) => {
  if (!mainWindow) return { canceled: true, filePath: void 0 };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Enregistrer l'archive",
    defaultPath: options.defaultPath,
    filters: options.filters,
    buttonLabel: "Enregistrer"
  });
  return result;
});
ipcMain.handle("dialog:openDestination", async (_event, defaultPath) => {
  if (!mainWindow) return { canceled: true, filePaths: [] };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choisir le dossier de destination",
    defaultPath: defaultPath || app.getPath("documents"),
    properties: ["openDirectory", "createDirectory"],
    buttonLabel: "Choisir"
  });
  return result;
});
ipcMain.handle("shell:openPath", async (_event, path) => {
  try {
    await shell.openPath(path);
    return { success: true };
  } catch (error) {
    console.error("Erreur ouverture chemin:", error);
    return { success: false, error: String(error) };
  }
});
ipcMain.handle("shell:showItemInFolder", async (_event, path) => {
  try {
    shell.showItemInFolder(path);
    return { success: true };
  } catch (error) {
    console.error("Erreur reveal:", error);
    return { success: false, error: String(error) };
  }
});
ipcMain.handle("app:getPaths", async () => {
  return {
    documents: app.getPath("documents"),
    downloads: app.getPath("downloads"),
    desktop: app.getPath("desktop"),
    temp: app.getPath("temp"),
    userData: app.getPath("userData"),
    home: app.getPath("home")
  };
});
ipcMain.handle("app:getVersion", async () => {
  return app.getVersion();
});
ipcMain.handle("app:quit", async () => {
  app.quit();
});
var workerProcess = null;
var workerPath = join(__dirname, "..", "resources", "binaries", "archive-worker");
var activeJobs = /* @__PURE__ */ new Map();
function startWorker() {
  const { spawn } = __require("child_process");
  const wp = spawn(workerPath, [], {
    stdio: ["pipe", "pipe", "pipe"]
  });
  workerProcess = wp;
  wp.stdout.on("data", (data) => {
    const lines = data.toString().trim().split("\n");
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const message = JSON.parse(line);
        handleWorkerMessage(message);
      } catch (e) {
        console.error("Failed to parse worker message:", line, e);
      }
    }
  });
  wp.stderr.on("data", (data) => {
    console.error("Worker stderr:", data.toString());
  });
  wp.on("close", (code) => {
    console.log(`Worker process exited with code ${code}`);
    workerProcess = null;
  });
  wp.on("error", (err) => {
    console.error("Worker process error:", err);
    workerProcess = null;
  });
}
function assertWorkerProcess() {
  if (!workerProcess) {
    throw new Error("Worker process not started");
  }
  return workerProcess;
}
function sendToWorker(message) {
  const wp = assertWorkerProcess();
  if (!wp.killed && wp.stdin) {
    wp.stdin.write(JSON.stringify(message) + "\n");
  }
}
function handleWorkerMessage(message) {
  switch (message.type) {
    case "Ready":
      console.log("Worker ready");
      break;
    case "JobStarted":
      console.log("Job started:", message.job_id);
      break;
    case "Progress":
      if (mainWindow) {
        mainWindow.webContents.send("archive:progress", message);
      }
      break;
    case "JobCompleted":
      const jobResolve = activeJobs.get(message.job_id);
      if (jobResolve) {
        jobResolve.resolve(message);
        activeJobs.delete(message.job_id);
      }
      if (mainWindow) {
        mainWindow.webContents.send("archive:jobCompleted", message);
      }
      break;
    case "JobFailed":
      const jobReject = activeJobs.get(message.job_id);
      if (jobReject) {
        jobReject.reject(new Error(message.error));
        activeJobs.delete(message.job_id);
      }
      if (mainWindow) {
        mainWindow.webContents.send("archive:jobError", message);
      }
      break;
    case "JobCancelled":
      const jobCancelResolve = activeJobs.get(message.job_id);
      if (jobCancelResolve) {
        jobCancelResolve.resolve({ cancelled: true });
        activeJobs.delete(message.job_id);
      }
      if (mainWindow) {
        mainWindow.webContents.send("archive:jobCancelled", message);
      }
      break;
    case "ShuttingDown":
      console.log("Worker shutting down");
      break;
    default:
      console.warn("Unknown worker message type:", message.type);
  }
}
ipcMain.handle("archive:startJob", async (_event, request) => {
  try {
    const wp = assertWorkerProcess();
    if (wp.killed) {
      startWorker();
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } catch {
    startWorker();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return new Promise((resolve, reject) => {
    const jobId = request.jobId || `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    activeJobs.set(jobId, { resolve, reject });
    sendToWorker({
      type: "StartJob",
      jobId,
      config: request.config
    });
  });
});
ipcMain.handle("archive:cancelJob", async (_event, jobId) => {
  sendToWorker({
    type: "CancelJob",
    jobId
  });
  return { success: true };
});
ipcMain.handle("archive:getJobStatus", async (_event, jobId) => {
  sendToWorker({
    type: "GetStatus",
    jobId
  });
  return { success: true };
});
ipcMain.on("archive:progress", (_event, update) => {
  if (mainWindow) {
    mainWindow.webContents.send("archive:progress", update);
  }
});
ipcMain.on("archive:jobCompleted", (_event, result) => {
  if (mainWindow) {
    mainWindow.webContents.send("archive:jobCompleted", result);
  }
});
ipcMain.on("archive:jobError", (_event, error) => {
  if (mainWindow) {
    mainWindow.webContents.send("archive:jobError", error);
  }
});
ipcMain.on("archive:jobCancelled", (_event, result) => {
  if (mainWindow) {
    mainWindow.webContents.send("archive:jobCancelled", result);
  }
});
process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
});
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Electron Main Process - Project Archive
 * Point d'entrée principal de l'application desktop.
 */
//# sourceMappingURL=main.js.map
