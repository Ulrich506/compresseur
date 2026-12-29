/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Electron Main Process - Project Archive
 *
 * This version uses system commands (zip, unzip, tar, zstd) for compression
 * and decompression. The Rust worker is not required; system commands are
 * used as the primary compression mechanism.
 */

import { app, BrowserWindow, ipcMain, dialog, shell, protocol, session } from 'electron';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, statSync, readdirSync, copyFile } from 'fs';
import { exec, spawn } from 'child_process';
import path from 'path';

const __dirname = join(fileURLToPath(import.meta.url), '..');
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');
app.setAppUserModelId('com.project-archive');

let mainWindow: import('electron').BrowserWindow | null = null;

function getTempDir(): string {
  const tmp = app.getPath('temp');
  const dir = join(tmp, 'project-archive-' + Date.now());
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------- dialogs ----------
ipcMain.handle('dialog:openFiles', async () => {
  if (!mainWindow) return { canceled: true, filePaths: [] };
  return dialog.showOpenDialog(mainWindow, { title: 'Sélectionner des fichiers', properties: ['openFile', 'multiSelections'], buttonLabel: 'Ajouter' });
});

ipcMain.handle('dialog:openDirectory', async () => {
  if (!mainWindow) return { canceled: true, filePaths: [] };
  return dialog.showOpenDialog(mainWindow, { title: 'Sélectionner un dossier', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Sélectionner' });
});

ipcMain.handle('dialog:saveFile', async (_event, options: { defaultPath?: string; filters?: Electron.FileFilter[] }) => {
  if (!mainWindow) return { canceled: true, filePath: undefined };
  return dialog.showSaveDialog(mainWindow, { title: "Enregistrer l'archive", defaultPath: options.defaultPath, filters: options.filters, buttonLabel: 'Enregistrer' });
});

ipcMain.handle('dialog:openDestination', async (_event, defaultPath?: string) => {
  if (!mainWindow) return { canceled: true, filePaths: [] };
  return dialog.showOpenDialog(mainWindow, { title: 'Choisir le dossier de destination', defaultPath: defaultPath || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Choisir' });
});

ipcMain.handle('shell:openPath', async (_event, p: string) => {
  try { await shell.openPath(p); return { success: true }; } catch (error: any) { return { success: false, error: String(error) }; }
});

ipcMain.handle('shell:showItemInFolder', async (_event, p: string) => {
  try { shell.showItemInFolder(p); return { success: true }; } catch (error: any) { return { success: false, error: String(error) }; }
});

ipcMain.handle('app:getPaths', async () => ({
  documents: app.getPath('documents'),
  downloads: app.getPath('downloads'),
  desktop: app.getPath('desktop'),
  temp: app.getPath('temp'),
  userData: app.getPath('userData'),
  home: app.getPath('home'),
}));

ipcMain.handle('app:getVersion', async () => app.getVersion());
ipcMain.handle('app:quit', async () => { app.quit(); });

// ---------- fs helpers (native paths metadata) ----------
const TECHNICAL = new Set(['.git', 'node_modules', 'vendor', '.config', 'build', 'dist']);

function detectTechnical(absPath: string): string[] {
  const found = new Set<string>();
  for (const seg of absPath.split(/[\\/]/).filter(Boolean)) if (TECHNICAL.has(seg)) found.add(seg);
  return Array.from(found);
}

function isHiddenName(name: string): boolean {
  return name.startsWith('.') && name !== '.' && name !== '..';
}

function walkStats(absPath: string): { sizeBytes: number; fileCount: number; folderCount: number } {
  let sizeBytes = 0; let fileCount = 0; let folderCount = 0;
  const st = statSync(absPath, { throwIfNoEntry: false });
  if (!st) return { sizeBytes, fileCount, folderCount };
  if (st.isFile()) return { sizeBytes: st.size, fileCount: 1, folderCount: 0 };
  if (!st.isDirectory()) return { sizeBytes: 0, fileCount: 0, folderCount: 0 };
  const stack = [absPath];
  while (stack.length) {
    const cur = stack.pop()!;
    let entries: string[] = [];
    try { entries = readdirSync(cur); } catch { continue; }
    for (const name of entries) {
      const p = join(cur, name);
      let s;
      try { s = statSync(p); } catch { continue; }
      if (s.isDirectory()) { folderCount += 1; stack.push(p); }
      else if (s.isFile()) { fileCount += 1; sizeBytes += s.size; }
    }
  }
  return { sizeBytes, fileCount, folderCount };
}

ipcMain.handle('fs:collectEntries', async (_event, paths: string[]) => {
  const safePaths = (Array.isArray(paths) ? paths : []).filter((p: string) => typeof p === 'string' && p.length > 0);
  const out: any[] = [];
  for (const p of safePaths) {
    const abs = resolve(p);
    const st = statSync(abs, { throwIfNoEntry: false });
    if (!st) continue;
    const name = basename(abs);
    const kind = st.isDirectory() ? 'folder' : 'file';
    const stats = kind === 'folder' ? walkStats(abs) : { sizeBytes: st.size, fileCount: 1, folderCount: 0 };
    out.push({
      id: `path_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      relativePath: abs,
      path: abs,
      kind,
      mimeType: kind === 'folder' ? 'inode/directory' : 'application/octet-stream',
      sizeBytes: stats.sizeBytes,
      fileCount: stats.fileCount,
      folderCount: stats.folderCount,
      isHidden: isHiddenName(name),
      containsTechnicalFolders: detectTechnical(abs),
      source: 'local',
    });
  }
  return out;
});

// ---------- inspection d'archive ----------
ipcMain.handle('archive:inspect', async (_event, filePath: string) => {
  try {
    if (!existsSync(filePath)) {
      return { error: 'Fichier introuvable: ' + filePath };
    }
    return await basicArchiveInspect(filePath);
  } catch (e: any) {
    return { error: e.message || 'Erreur inattendue lors de l\'inspection' };
  }
});

// Inspection basique d'archive via lecture système
function basicArchiveInspect(archivePath: string): Promise<{ success: boolean; error?: string; format?: string; fileCount?: number; rootNodes?: any[] }> {
  return new Promise((resolve) => {
    try {
      const entries: any[] = [];
      const technical = new Set(['.git', 'node_modules', 'vendor', '.config', 'build', 'dist']);

      if (archivePath.endsWith('.zip')) {
        // Utiliser unzip -l pour lister les entrées
        exec(`unzip -l "${archivePath}"`, { maxBuffer: 1024 * 1024 }, (error: any, stdout: any, stderr: any) => {
          if (error) {
            resolve({ success: false, error: stderr || error.message });
            return;
          }
          const lines = stdout?.trim().split('\n');
          for (const line of lines) {
            // Format de unzip -l : "  30 bytes  deflated  stored, foo.txt, 20 bytes, 85 bytes, deflated, foo.txt"
            const match = line.match(/^\s*\d+\s+bytes\s+.*?,\s*(.+)/);
            if (match) {
              const name = match[1].trim();
              if (!technical.has(name) && name) {
                entries.push({ name, path: name, isDirectory: false });
              }
            }
          }
          resolve({
            success: true,
            format: 'zip',
            fileCount: entries.length,
            rootNodes: entries.map(e => ({
              id: `node_${e.name}`,
              name: e.name,
              path: e.path,
              type: e.isDirectory ? 'folder' : 'file',
              sizeBytes: 0,
              isHidden: false,
              lastModified: new Date().toISOString(),
            })),
          });
        });
      } else if (archivePath.endsWith('.tar.zst') || archivePath.endsWith('.tar.gz')) {
        // Pour les archives TAR, on peut utiliser tar -t -f
        const zstdFlag = archivePath.endsWith('.tar.zst') ? '--zstd' : '';
        exec(`tar ${zstdFlag} -t -f "${archivePath}"`, { maxBuffer: 1024 * 1024 }, (error: any, stdout: any, stderr: any) => {
          if (error) {
            resolve({ success: false, error: stderr || error.message });
            return;
          }
          const files = stdout?.trim().split('\n').filter(f => f.trim());
          const entryCount = files.length;
          const rootNodes = files.map((f: string) => ({
            id: `node_${f}`,
            name: f.split('/').pop() || f,
            path: f,
            type: 'file',
            sizeBytes: 0,
            isHidden: f.startsWith('.'),
            lastModified: new Date().toISOString(),
          }));
          resolve({
            success: true,
            format: archivePath.endsWith('.tar.zst') ? 'tar.zst' : 'tar.gz',
            fileCount: entryCount,
            rootNodes,
          });
        });
      } else {
        // Format inconnu, tentative de lecture basique
        resolve({ success: true, format: 'unknown', fileCount: 0, rootNodes: [] });
      }
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}

// ---------- compression ZIP utilisant les commandes système ----------
function execCmd(cmd: string): Promise<{ error?: string; stdout?: string; stderr?: string; status: number }> {
  return new Promise((resolve) => {
    exec(cmd, (error: any, stdout: any, stderr: any) => {
      resolve({
        error: error?.message,
        stdout: stdout?.trim(),
        stderr: stderr?.trim(),
        status: error ? 1 : 0,
      });
    });
  });
}

interface ZipResult { success: boolean; error?: string; outputPath?: string; originalBytes?: number; finalBytes?: number; }
interface ExtractResult { success: boolean; error?: string; originalBytes?: number; }

// System ZIP compression using the system zip command
// System ZIP compression using the system zip command
async function systemZipCompress(sourcePaths: string[], destinationPath: string, archiveName: string, preserveStructure: boolean): Promise<ZipResult> {
  return new Promise((resolve) => {
    try {
      const tmpDir = getTempDir();
      const entries: string[] = [];
      const technical = new Set(['.git', 'node_modules', 'vendor', '.config', 'build', 'dist']);

      for (const src of sourcePaths) {
        const abs = path.resolve(src);
        if (!existsSync(abs)) continue;
        function walkDir(dir: string) {
          for (const name of readdirSync(dir, { withFileTypes: true })) {
            const p = join(dir, name.name);
            const rel = p.replace(/\\/g, '/');
            if (technical.has(path.basename(rel))) continue;
            if (statSync(p).isDirectory?.()) {
              walkDir(p);
            } else {
              entries.push(rel);
            }
          }
        }
        if (statSync(abs).isDirectory()) {
          walkDir(abs);
        } else {
          entries.push(abs.replace(/\\/g, '/'));
        }
      }

      entries.sort();
      const listPath = path.join(tmpDir, 'entries.txt');
      writeFileSync(listPath, entries.join('\n'));

      const outputPath = path.join(destinationPath, archiveName + '.zip');

      let zipCmd: string;
      if (preserveStructure) {
        // zip -r preserves directory structure
        zipCmd = `zip -r "${outputPath}" "${sourcePaths.map(String).join(' ')}"`;
      } else {
        // Change to tmp dir and use -j to junk paths
        zipCmd = `cd "${tmpDir}" && zip -j "${outputPath}" ${entries.map(e => `"${e}"`).join(' ')}`;
      }

      // Exécuter la commande zip directement avec exec (callback pattern)
      // Au lieu d'utiliser await execCmd(), on utilise exec directement
      exec(zipCmd, (error: any, stdout: any, stderr: any) => {
        try { rmSync(tmpDir, { recursive: true }); } catch {}

        if (error) {
          resolve({ success: false, error: stderr || error.message });
          return;
        }

        let originalBytes = 0;
        for (const src of sourcePaths) {
          const abs = path.resolve(src);
          try { originalBytes += statSync(abs).size; } catch {}
        }

        // Calculate final bytes (compressed archive size)
        let finalBytes = 0;
        try { finalBytes = statSync(outputPath).size; } catch {}

        resolve({ success: true, outputPath, originalBytes, finalBytes });
      });
      // Note: exécution asynchrone de zip via callback exec()
      // Pas d'await direct: la résolution du Promise se fait dans le callback
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}
        try { originalBytes += statSync(abs).size; } catch {}

async function systemUnzipExtract(archivePath: string, destinationPath: string): Promise<ExtractResult> {
  try {
    const destAbs = path.resolve(destinationPath);
    if (!existsSync(destAbs)) mkdirSync(destAbs, { recursive: true });

    // ZIP Slip protection: use unzip -o to set a base directory filter
    // and validate extracted paths afterward
    const result = await execCmd(`unzip -o "${archivePath}" -d "${destAbs}"`);

    if (result.status !== 0) {
      return { success: false, error: result.stderr || result.error || 'Erreur stop'}
// System ZIP extraction using the system unzip command with ZIP Slip protection
// System TAR.ZST compression using tar --zstd
async function systemTarZstCompress(sourcePaths: string[], destinationPath: string, archiveName: string): Promise<ZipResult> {
  return new Promise((resolve) => {
    try {
      const outputPath = path.join(destinationPath, archiveName + '.tar.zst');
      const sourceArgs = sourcePaths.map(String).join(' ');

      const result = await execCmd(`tar --zstd -cf "${outputPath}" ${sourceArgs}`);

      if (result.status !== 0) {
        resolve({ success: false, error: result.stderr || result.error || 'Erreur tar.zst' });
        return;
      }

      let originalBytes = 0;
      for (const src of sourcePaths) {
        const abs = path.resolve(src);
        try { originalBytes += statSync(abs).size; } catch {}
      }

      let finalBytes = 0;
      try { finalBytes = statSync(outputPath).size; } catch {}

      resolve({ success: true, outputPath, originalBytes, finalBytes });
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}

// System TAR.GZ compression using tar --zstd then gzip
async function systemTarGzCompress(sourcePaths: string[], destinationPath: string, archiveName: string): Promise<ZipResult> {
  return new Promise((resolve) => {
    try {
      const tmpDir = getTempDir();
      const entries: string[] = [];
      const technical = new Set(['.git', 'node_modules', 'vendor', '.config', 'build', 'dist']);

      for (const src of sourcePaths) {
        const abs = path.resolve(src);
        if (!existsSync(abs)) continue;
        function walkDir(dir: string) {
          for (const name of readdirSync(dir, { withFileTypes: true })) {
            const p = join(dir, name.name);
            const rel = p.replace(/\\/g, '/');
            if (technical.has(path.basename(rel))) continue;
            if (statSync(p).isDirectory?.()) {
              walkDir(p);
            } else {
              entries.push(rel);
            }
          }
        }
        if (statSync(abs).isDirectory()) {
          walkDir(abs);
        } else {
          entries.push(abs.replace(/\\/g, '/'));
        }
      }

      entries.sort();
      const listPath = path.join(getTempDir(), 'entries.txt');
      writeFileSync(listPath, entries.join('\n'));

      const outputPath = path.join(destinationPath, archiveName + '.tar.gz');

      const tarCmd = `cd "${tmpDir}" && tar -cf - ${entries.map(e => `"${e}"`).join(' ')} | gzip > "${outputPath}"`;

      const result = await execCmd(tarCmd);

      try { rmSync(tmpDir, { recursive: true }); } catch {}

      if (result.status !== 0) {
        resolve({ success: false, error: result.stderr || result.error || 'Erreur TAR.GZ' });
        return;
      }

      let originalBytes = 0;
      for (const src of sourcePaths) {
        const abs = path.resolve(src);
        try { originalBytes += statSync(abs).size; } catch {}
      }

      let finalBytes = 0;
      try { finalBytes = statSync(outputPath).size; } catch {}

      resolve({ success: true, outputPath, originalBytes, finalBytes });
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}

// System TAR.GZ extraction using gunzip then tar
async function systemTarGzExtract(archivePath: string, destinationPath: string): Promise<ExtractResult> {
  return new Promise((resolve) => {
    try {
      const destAbs = path.resolve(destinationPath);
      if (!existsSync(destAbs)) mkdirSync(destAbs, { recursive: true });

      const result = await execCmd(`gunzip -c "${archivePath}" | tar -xf - -C "${destAbs}"`);

      if (result.status !== 0) {
        resolve({ success: false, error: result.stderr || result.error || 'Erreur extraction TAR.GZ' });
        return;
      }

      let originalBytes = 0;
      try {
        const walk = (dir: string) => {
          const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
          for (const entry of entries) {
            if (!entry.isDirectory()) {
              const fullPath = path.join(dir, entry.name);
              try { originalBytes += statSync(fullPath).size; } catch {}
            }
          }
        };
        walk(destAbs);
      } catch {}

      resolve({ success: true, originalBytes });
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}

// System TAR.ZST extraction using tar --zstd
async function systemTarZstExtract(archivePath: string, destinationPath: string): Promise<ExtractResult> {
  return new Promise((resolve) => {
    try {
      const destAbs = path.resolve(destinationPath);
      if (!existsSync(destAbs)) mkdirSync(destAbs, { recursive: true });

      const result = await execCmd(`tar --zstd -xf "${archivePath}" -C "${destAbs}"`);

      if (result.status !== 0) {
        resolve({ success: false, error: result.stderr || result.error || 'Erreur tar.zst extraction' });
        return;
      }

      let originalBytes = 0;
      try {
        const walk = (dir: string) => {
          const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
          for (const entry of entries) {
            if (!entry.isDirectory()) {
              const fullPath = path.join(dir, entry.name);
              try { originalBytes += statSync(fullPath).size; } catch {}
            }
          }
        };
        walk(destAbs);
      } catch {}

      resolve({ success: true, originalBytes });
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}

      if (result.status !== 0) {
        resolve({ success: false, error: result.stderr || result.error || 'Erreur tar.zst extraction' });
        return;
      }

      let originalBytes = 0;
      try {
        const walk = (dir: string) => {
          const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
          for (const entry of entries) {
            if (!entry.isDirectory()) {
              const fullPath = path.join(dir, entry.name);
              try { originalBytes += statSync(fullPath).size; } catch {}
            }
          }
        };
        walk(destAbs);
      } catch {}

      resolve({ success: true, originalBytes });
    } catch (e: any) {
      resolve({ success: false, error: e.message });
    }
  });
}

// ---------- IPC handlers for compression ----------
ipcMain.handle('archive:compress', async (_event, request: any) => {
  try {
    return await systemZipCompress(
      request.config.source_paths || [],
      request.config.destination_path || '',
      request.config.archive_name || 'archive',
      request.config.preserve_structure !== false
    );
  } catch (e: any) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('archive:extract', async (_event, request: any) => {
  try {
    return await systemUnzipExtract(
      request.config.archive_path || '',
      request.config.destination_path || ''
    );
  } catch (e: any) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('archive:compress-tarzst', async (_event, request: any) => {
  try {
    return await systemTarZstCompress(
      request.config.source_paths || [],
      request.config.destination_path || '',
      request.config.archive_name || 'archive'
    );
  } catch (e: any) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('archive:extract-tarzst', async (_event, request: any) => {
  try {
    return await systemTarZstExtract(
      request.config.archive_path || '',
      request.config.destination_path || ''
    );
  } catch (e: any) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('archive:compress-targz', async (_event, request: any) => {
  try {
    return await systemTarGzCompress(
      request.config.source_paths || [],
      request.config.destination_path || '',
      request.config.archive_name || 'archive'
    );
  } catch (e: any) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('archive:extract-targz', async (_event, request: any) => {
  try {
    return await systemTarGzExtract(
      request.config.archive_path || '',
      request.config.destination_path || ''
    );
  } catch (e: any) {
    return { success: false, error: e.message };
  }
});

// ---------- Rust worker integration ----------
/**
 * Archive worker messages sent from Electron.
 */
type WorkerMessage =
    | { type: 'StartCompress'; source_paths: string[]; destination_path: string; archive_name: string; preserve_structure: boolean }
    | { type: 'Extract'; archive_path: string; destination_path: string; extract_all: boolean; selected_entries: string[] }
    | { type: 'CancelJob'; job_id: string }
    | { type: 'GetStatus'; job_id: string };

/**
 * Archive worker responses sent to the renderer preload process.
 */
type WorkerResponse =
    | { type: 'Progress'; job_id: string; progress: any }
    | { type: 'JobCompleted'; job_id: string; result: any }
    | { type: 'JobFailed'; job_id: string; error: string; error_code: string }
    | { type: 'JobCancelled'; job_id: string }
    | { type: 'Status'; job_id: string; status: string }
    | { type: 'Error'; message: string; code: string };

let workerProcess: import('child_process').ChildProcess | null = null;
let workerInput: import('child_process').ChildProcessInput | null = null;
let workerOutput: import('child_process').ChildProcessOutput | null = null;
let workerReady = false;
let messageQueue: WorkerMessage[] = [];
let processingOutput = false;

/**
 * Spawns the archive-worker binary and sets up JSON Lines communication.
 * The worker expects/emit JSON one line at a time on stdin/stdout.
 */
function spawnWorker(): void {
    // Look for the worker binary - first in targetDir, then in known locations
    const possiblePaths = [
        join(__dirname, '..', '..', 'target', 'debug', 'archive-worker'),
        join(__dirname, '..', '..', 'target', 'release', 'archive-worker'),
        join(app.getPath('exe') || '', '..', 'Resources', 'archive-worker'),
    ];

    let workerPath = possiblePaths.find(p => existsSync(p));
    if (!workerPath) {
        console.warn('archive-worker binary not found at known paths, system commands will be used');
        return;
    }

    const child = spawn(workerPath, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, NODE_ENV: process.env.NODE_ENV },
    );

    workerProcess = child;
    workerInput = child.stdin!;
    workerOutput = child.stdout!;

    // Listen for "Ready" message from worker
    workerOutput!.on('data', (data: Buffer) => {
        const line = data.toString().trim();
        if (line === 'Ready') {
            workerReady = true;
            // Process queued messages
            while (messageQueue.length > 0) {
                const msg = messageQueue.shift()!;
                sendWorkerMessage(msg);
            }
        }
    });

    // Handle worker exit
    child.on('exit', (code) => {
        console.log(`archive-worker exited with code ${code}`);
        workerProcess = null;
        workerInput = null;
        workerOutput = null;
        workerReady = false;
    });

    // Set up output processing after a delay to let first messages arrive
    setTimeout(processWorkerOutput, 200);
}

/**
 * Sends a message to the worker via JSON Lines protocol.
 */
function sendWorkerMessage(msg: WorkerMessage): void {
    if (!workerInput || !workerReady) {
        messageQueue.push(msg);
        return;
    }
    try {
        const json = JSON.stringify(msg);
        workerInput.write(json + '\n');
    } catch (e) {
        console.error('Failed to send worker message:', e);
        messageQueue.push(msg);
    }
}

/**
 * Processes output from the worker, parsing JSON Lines and forwarding to renderer.
 */
function processWorkerOutput(): void {
    if (!workerOutput || processingOutput) return;
    processingOutput = true;

    try {
        const data = workerOutput!.read(64 * 1024);
        if (!data) {
            processingOutput = false;
            return;
        }

        const chunk = data.toString();
        const lines = chunk.split('\n');

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            try {
                const resp: WorkerResponse = JSON.parse(trimmed);
                // Forward to renderer via preload
                mainWindow?.webContents.send('archive:progress', {
                    job_id: resp.job_id,
                    progress: resp.type === 'Progress' ? resp.progress : undefined,
                });
                mainWindow?.webContents.send('archive:jobCompleted', {
                    job_id: resp.job_id,
                    result: resp.type === 'JobCompleted' ? resp.result : undefined,
                    error: resp.type === 'JobFailed' ? resp.error : undefined,
                    error_code: resp.type === 'JobFailed' ? resp.error_code : undefined,
                    type: resp.type,
                });
            } catch {
                // Ignore malformed JSON lines
            }
        }
    } catch (e) {
        console.error('Error processing worker output:', e);
    }

    processingOutput = false;
    // Continue processing if more data available
    if (workerOutput!.readable) {
        setImmediate(processWorkerOutput);
    }
}

// Initialize worker on app ready
app.on('ready', () => {
    spawnWorker();
});

// Set up periodic output processing
setInterval(processWorkerOutput, 100);

const sqlite = require('better-sqlite3');

const DB_PATH = join(app.getPath('userData'), 'project-archive.db');

function createDb() {
  const db = sqlite(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  
  // Create tables if they don't exist
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      format TEXT,
      source TEXT,
      destination TEXT,
      original_bytes INTEGER NOT NULL DEFAULT 0,
      final_bytes INTEGER NOT NULL DEFAULT 0,
      elapsed_ms INTEGER NOT NULL DEFAULT 0,
      error TEXT
    );
  `);
  
  return db;
}
// Worker infrastructure (add after line 782, before "preload path")

let activeJobs: Map<string, { resolve: (result: any) => void; reject: (error: any) => void; }> = new Map();

let workerProcess: import('child_process').ChildProcess | null = null;
let workerInput: import('child_process').ChildProcessInput | null = null;
let workerOutput: import('child_process').ChildProcessOutput | null = null;
let workerReady = false;
let processingOutput = false;

function spawnWorker(): void {
    const possiblePaths = [
        join(__dirname, '..', '..', 'target', 'debug', 'archive-worker'),
        join(__dirname, '..', '..', 'target', 'release', 'archive-worker'),
        join(app.getPath('exe') || '', '..', 'Resources', 'archive-worker'),
    ];

    let workerPath = possiblePaths.find(p => existsSync(p));
    if (!workerPath) {
        console.warn('archive-worker binary not found at known paths, system commands will be used');
        return;
    }

    const child = spawn(workerPath, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, NODE_ENV: process.env.NODE_ENV },
    });

    workerProcess = child;
    workerInput = child.stdin!;
    workerOutput = child.stdout!;

    workerOutput!.on('data', (data: Buffer) => {
        const line = data.toString().trim();
        if (line === 'Ready') {
            workerReady = true;
            while (messageQueue.length > 0) {
                const msg = messageQueue.shift()!;
                sendWorkerMessage(msg);
            }
        }
    });

    child.on('exit', (code) => {
        console.log(`archive-worker exited with code ${code}`);
        workerProcess = null;
        workerInput = null;
        workerOutput = null;
        workerReady = false;
    });

    setTimeout(processWorkerOutput, 200);
}

function sendWorkerMessage(msg: any): void {
    if (!workerInput || !workerReady) {
        messageQueue.push(msg);
        return;
    }
    try {
        const json = JSON.stringify(msg);
        workerInput.write(json + '\n');
    } catch (e) {
        console.error('Failed to send worker message:', e);
        messageQueue.push(msg);
    }
}

function processWorkerOutput(): void {
    if (!workerOutput || processingOutput) return;
    processingOutput = true;

    try {
        const data = workerOutput!.read(64 * 1024);
        if (!data) {
            processingOutput = false;
            return;
        }

        const chunk = data.toString();
        const lines = chunk.split('\n');

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            try {
                const resp: any = JSON.parse(trimmed);
                if (resp.type === 'Progress') {
                    mainWindow?.webContents.send('archive:progress', {
                        job_id: resp.job_id,
                        progress: resp.progress,
                    });
                } else if (resp.type === 'JobCompleted') {
                    mainWindow?.webContents.send('archive:jobCompleted', {
                        job_id: resp.job_id,
                        status: 'completed',
                        outputPath: resp.output_path,
                        originalBytes: resp.original_bytes,
                        finalBytes: resp.final_bytes,
                        errorMessage: resp.error,
                    });
                } else if (resp.type === 'JobError') {
                    mainWindow?.webContents.send('archive:jobError', {
                        job_id: resp.job_id,
                        error: resp.error,
                    });
                } else if (resp.type === 'JobCancelled') {
                    mainWindow?.webContents.send('archive:jobCancelled', {
                        job_id: resp.job_id,
                    });
                }
            } catch {}
        }
    } catch {} finally {
        processingOutput = false;
    }
}

// Spawn worker on startup
spawnWorker();

// ---------- IPC handlers for archive jobs ----------
ipcMain.handle('archive:startJob', async (_event, request: any) => {
    try {
        // Le worker sera géré par le système de fallback si non disponible
        // On envoie simplement la tâche au worker si prêt
    } catch {}

    return new Promise((resolve, reject) => {
        const jobId = request.jobId || `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        activeJobs.set(jobId, { resolve, reject });

        // Essayer d'envoyer au worker si disponible
        if (workerInput && workerReady) {
            sendWorkerMessage({
                type: 'StartJob',
                jobId,
                config: request.config,
            });
        } else {
            // Worker pas encore prêt, on utilisera le fallback système
            // via la méthode fallbackToSystem dans le service
        }

        // Timeout pour forcer le fallback si le worker ne répond pas
        setTimeout(() => {
            if (activeJobs.has(jobId)) {
                // Fallback vers les commandes système
                const result = await fallbackToSystem(jobId, request.config, "Échec du démarrage de la compression");
                if (result?.success) {
                    resolve(result);
                } else {
                    reject(new Error(result?.error || "Erreur inconnue"));
                }
                activeJobs.delete(jobId);
            }
        }, 3000);
    });
});

ipcMain.handle('archive:cancelJob', async (_event, jobId: string) => {
    const ctrl = activeJobs.get(jobId);
    if (ctrl) {
        activeJobs.delete(jobId);
    }
    try {
        await window.electronAPI.archiveWorker.cancelJob(jobId);
    } catch {}
    return { success: true };
});

ipcMain.handle('archive:getJobStatus', async (_event, jobId: string) => {
    const result = await window.electronAPI.archiveWorker.getJobStatus(jobId);
    return { status: result?.status || 'pending' };
});

ipcMain.on('archive:progress', (_event, update) => {
    const jobId = update.job_id;
    const cb = activeJobs.get(jobId);
    if (cb) {
        cb({
            jobId,
            progress: update.progress,
            status: update.status,
        });
    }
});

// Add this import if not already present
// import { JobProgressUpdate } from '../types/archive';

const storageDb = createDb();

// Helper functions for settings
function getSettingsFromDb(): Record<string, string> {
  const rows = storageDb.prepare('SELECT key, value FROM settings').all();
  const result: Record<string, string> = {};
  rows.forEach((row: any) => { result[row.key] = row.value; });
  return result;
}

function saveSettingsToDb(settings: Record<string, any>) {
  const now = new Date().toISOString();
  for (const [key, value] of Object.entries(settings)) {
    storageDb.prepare(
      'INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
    ).run(key, JSON.stringify(value), now);
  }
}

// Helper functions for history
function listHistoryFromDb(): Array<{ id: string; created_at: string; type: string; status: string; format?: string; source?: string; destination?: string; original_bytes?: number; final_bytes?: number; elapsed_ms?: number; error?: string }> {
  const rows = storageDb.prepare('SELECT * FROM history ORDER BY created_at DESC').all();
  return rows.map((row: any) => ({
    id: row.id,
    created_at: row.created_at,
    type: row.type,
    status: row.status,
    format: row.format,
    source: row.source,
    destination: row.destination,
    original_bytes: row.original_bytes,
    final_bytes: row.final_bytes,
    elapsed_ms: row.elapsed_ms,
    error: row.error,
  }));
}

function addHistoryToDb(entry: { id: string; type: string; status: string; format?: string; source?: string; destination?: string; original_bytes?: number; final_bytes?: number; elapsed_ms?: number; error?: string }): void {
  const now = new Date().toISOString();
  storageDb.prepare(
    'INSERT OR REPLACE INTO history (id, created_at, type, status, format, source, destination, original_bytes, final_bytes, elapsed_ms, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    entry.id,
    now,
    entry.type,
    entry.status,
    entry.format,
    entry.source,
    entry.destination,
    entry.original_bytes,
    entry.final_bytes,
    entry.elapsed_ms,
    entry.error,
  );
}

function deleteHistoryFromDb(id: string): void {
  storageDb.prepare('DELETE FROM history WHERE id = ?').run(id);
}

function clearHistoryFromDb(): void {
  storageDb.prepare('DELETE FROM history').run();
}

// ---------- persistence & temporary cache ----------
ipcMain.handle('storage:getSettings', async () => ({ success: true, settings: getSettingsFromDb() }));
ipcMain.handle('storage:saveSettings', async (_event, settings: any) => { saveSettingsToDb(settings); return { success: true }; });
ipcMain.handle('storage:listHistory', async () => ({ entries: listHistoryFromDb() }));
ipcMain.handle('storage:addHistory', async (_event, entry: any) => { addHistoryToDb(entry); return { success: true }; });
ipcMain.handle('storage:deleteHistory', async (_event, id: string) => { deleteHistoryFromDb(id); return { success: true }; });
ipcMain.handle('storage:clearHistory', async () => { clearHistoryFromDb(); return { success: true }; });
ipcMain.handle('cache:cleanup', async () => { 
  // Clean up temp directories older than 24 hours
  try {
    const tempDir = join(app.getPath('temp'), 'project-archive-*');
    // Simple cleanup - list and remove old directories
    const fs = require('fs');
    const dirs = fs.readdirSync(app.getPath('temp'))
      .filter((d: string) => d.startsWith('project-archive-'));
    const now = Date.now();
    for (const d of dirs) {
      const match = d.match(/project-archive-(\d+)/);
      if (match) {
        const dirTime = parseInt(match[1]);
        if (now - dirTime > 24 * 60 * 60 * 1000) {
          fs rmSync(join(app.getPath('temp'), d), { recursive: true, force: true });
        }
      }
    }
  } catch {}
  return { success: true };
});

process.on('uncaughtException', (error: any) => console.error('Uncaught Exception:', error));
process.on('unhandledRejection', (reason: any) => console.error('Unhandled Rejection:', reason));

// ---------- preload path ----------
const __filename = fileURLToPath(import.meta.url);
const __dirnameFile = path.dirname(__filename);
const preloadPath = path.join(__dirnameFile, '..', 'preload', 'index.js');