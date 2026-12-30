import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ protocol: {}, BrowserWindow: class {} }));

import { resolveAsset } from '../../electron/main/app-protocol';
import { readLines } from '../../electron/main/line-reader';
import { FileLogger, maskPaths } from '../../electron/main/logger';
import { defaultSettings, DEFAULT_LIMITS, mergeStored, validatePatch } from '../../electron/main/settings-repository';
import { asPath, parseCompressionRequest, parseExtractionRequest } from '../../electron/main/validation';
import { isTrustedUrl, webPreferences } from '../../electron/main/window-manager';

const directories: string[] = [];
const temporary = () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'pa-unit-'));
  directories.push(directory);
  return directory;
};
afterEach(() => directories.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('paramètres', () => {
  const defaults = defaultSettings('/home/x/Documents', '/tmp/pa');

  it('reste prudent par défaut', () => {
    expect(defaults.maxConcurrentJobs).toBe(1);
    expect(defaults.includeHiddenFiles).toBe(true);
    expect(defaults.preserveStructure).toBe(true);
    expect(defaults.defaultLevel).toBe('balanced');
  });

  it('refuse clés inconnues et valeurs hors bornes', () => {
    for (const patch of [
      { inconnu: 1 }, { __proto__: null, constructor: 1 }, { maxConcurrentJobs: 99 }, { theme: 'rose' },
      { defaultFormat: 'rar' }, { language: 'de' }, { defaultDestination: 'relatif' }, { tempDirectoryPath: '' },
      { schemaVersion: 2 }, { securityLimits: { ...DEFAULT_LIMITS, maxEntries: 0 } },
      { securityLimits: { maxEntries: 5 } }, null, [], 'x',
    ]) {
      expect(() => validatePatch(patch), JSON.stringify(patch)).toThrow();
    }
    expect(validatePatch({ theme: 'dark', maxConcurrentJobs: 4 })).toEqual({ theme: 'dark', maxConcurrentJobs: 4 });
  });

  it('récupère ce qui est valide dans une configuration abîmée', () => {
    const merged = mergeStored({ theme: 'dark', maxConcurrentJobs: 'beaucoup', autre: true }, defaults);
    expect(merged).toEqual({ ...defaults, theme: 'dark' });
    expect(mergeStored(null, defaults)).toEqual(defaults);
  });
});

describe('validation des demandes IPC', () => {
  const compress = {
    sourcePaths: ['/a/b', '/a/b', '/a/c/../d'], format: 'zip', level: 'fast', archiveName: ' photos ',
    destinationPath: '~/sortie', preserveStructure: true, includeHiddenFiles: true,
  };

  it('normalise une demande valide', () => {
    const parsed = parseCompressionRequest({ ...compress, champInconnu: 'x' });
    expect(parsed.sourcePaths).toEqual([path.normalize('/a/b'), path.normalize('/a/d')]);
    expect(parsed.archiveName).toBe('photos');
    expect(parsed.destinationPath).toBe(path.join(os.homedir(), 'sortie'));
    expect(parsed).not.toHaveProperty('champInconnu');
  });

  it('refuse les demandes malformées', () => {
    for (const patch of [
      { sourcePaths: [] }, { sourcePaths: ['relatif'] }, { sourcePaths: [42] }, { sourcePaths: '/a' }, { format: 'rar' },
      { level: 'ultra' }, { archiveName: '../x' }, { archiveName: 'a/b' }, { destinationPath: 'a\0b' },
      { preserveStructure: 'oui' }, { volumeBytes: 10 }, { volumeBytes: -1 }, { format: 'tar.gz', password: 'x' }, { password: 12 },
    ]) {
      expect(() => parseCompressionRequest({ ...compress, ...patch }), JSON.stringify(patch)).toThrow();
    }
    const extract = {
      archivePath: '/a.zip', format: 'zip', selectedEntries: null, expectedBytes: null, expectedEntries: 1,
      destinationPath: '/tmp', conflictPolicy: 'rename',
    };
    expect(parseExtractionRequest(extract).selectedEntries).toBeNull();
    for (const patch of [{ selectedEntries: [] }, { selectedEntries: [1] }, { conflictPolicy: 'écraser' }, { expectedBytes: -5 }]) {
      expect(() => parseExtractionRequest({ ...extract, ...patch }), JSON.stringify(patch)).toThrow();
    }
    expect(() => asPath('~autre/x', 'p')).toThrow();
  });
});

describe('journal', () => {
  it('masque tous les chemins', () => {
    for (const text of ['échec /home/alice/Impôts 2025/secret.pdf', 'C:\\Users\\alice\\secret.pdf', '\\\\serveur\\alice\\secret.pdf', '~/alice/secret.pdf']) {
      const masked = maskPaths(text);
      expect(masked).not.toMatch(/alice|secret|Impôts/);
      expect(masked).toContain('<chemin.pdf>');
    }
    expect(maskPaths('code 1, 3/4 terminé')).toBe('code 1, 3/4 terminé');
  });

  it('respecte le niveau et tourne sans croître', () => {
    const directory = temporary();
    const logger = new FileLogger(directory, 'info', 500);
    logger.debug('invisible');
    for (let i = 0; i < 200; i += 1) logger.info(`ligne ${i}`);
    const files = readdirSync(directory).sort();
    expect(files).toEqual(['project-archive.log', 'project-archive.log.1', 'project-archive.log.2']);
    const all = files.map((f) => readFileSync(path.join(directory, f), 'utf8'));
    expect(all.join('')).not.toContain('invisible');
    expect(all[0]).toContain('ligne 199');
    all.forEach((content) => expect(content.length).toBeLessThanOrEqual(500));
  });
});

describe('flux JSONL', () => {
  const collect = async (chunks: Buffer[], max: number) => {
    const lines: string[] = [];
    let overflow = 0;
    const stream = Readable.from(chunks);
    readLines(stream, max, (line) => lines.push(line), () => (overflow += 1));
    await new Promise((resolve) => stream.on('end', resolve));
    return { lines, overflow };
  };

  it('recolle les lignes et caractères coupés entre deux blocs', async () => {
    const bytes = Buffer.from('{"a":"é"}\n\n{"b":1}\n{"c"');
    const chunks = Array.from(bytes, (byte) => Buffer.from([byte]));
    expect((await collect(chunks, 100)).lines).toEqual(['{"a":"é"}', '{"b":1}']);
  });

  it('borne la mémoire retenue', async () => {
    const result = await collect([Buffer.alloc(80, 97), Buffer.alloc(80, 97), Buffer.from('\nok\n')], 100);
    expect(result).toEqual({ lines: [], overflow: 1 });
  });
});

describe('interface servie localement', () => {
  it('ne sort jamais du dossier de l’interface', () => {
    const root = path.resolve('/opt/app/dist');
    expect(resolveAsset(root, 'app://project-archive/')).toBe(path.join(root, 'index.html'));
    expect(resolveAsset(root, 'app://project-archive/assets/a.js')).toBe(path.join(root, 'assets', 'a.js'));
    for (const url of ['/%2e%2e/secret.js', '/..%2f..%2fetc/a.js', '/%2Fetc/passwd', '/a.exe', '/%', '/assets']) {
      const resolved = resolveAsset(root, `app://project-archive${url}`);
      expect(resolved === null || resolved.startsWith(root + path.sep), url).toBe(true);
    }
    expect(resolveAsset(root, 'app://project-archive/..%2f..%2fetc/a.js')).toBeNull();
  });

  it('ne fait confiance qu’à sa propre origine', () => {
    expect(isTrustedUrl('app://project-archive/', null)).toBe(true);
    for (const url of ['https://example.org/', 'app://autre/', 'file:///etc/passwd', 'about:blank', 'x', 'http://127.0.0.1:5173/']) {
      expect(isTrustedUrl(url, null), url).toBe(false);
    }
    expect(isTrustedUrl('http://127.0.0.1:5173/', 'http://127.0.0.1:5173/')).toBe(true);
  });

  it('applique les réglages de la section 9.4', () => {
    expect(webPreferences('/p.cjs')).toMatchObject({
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, webSecurity: true, spellcheck: false,
    });
  });
});
