// @vitest-environment jsdom
/** Composants de l'interface avec une façade factice (tests uniquement). */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ArchiveInfo, HistoryEntry, OperationJob } from '../../shared/contracts';
import { defaultSettings } from '../../electron/main/settings-repository';
import App from '../../src/App';
import { ArchiveServiceError, type ArchiveService } from '../../src/services/archiveService';

let emit: (job: OperationJob) => void;
let service: ArchiveService;

const job = (patch: Partial<OperationJob>): OperationJob => ({
  id: 'j1', name: 'photos.zip', type: 'compress', format: 'zip', status: 'processing', phase: 'compressing', progress: 40,
  processedBytes: 40, totalBytes: 100, processedEntries: 1, totalEntries: 2, speedBytesPerSec: 10, elapsedMs: 1000, etaMs: null,
  currentItem: 'a.jpg', sourcePaths: ['/s/a.jpg'], destinationPath: '/d', outputPath: '/d/photos.zip', itemCount: 2, folderCount: 0,
  createdAt: '2026-01-01T10:00:00Z', warnings: [], encrypted: false, tempDirectory: '', stages: [], ...patch,
});
const entry = (id: string, patch: Partial<HistoryEntry>): HistoryEntry => ({
  id, jobId: id, name: `${id}.zip`, type: 'compress', format: 'zip', date: '2026-01-01T10:00:00Z', durationMs: 1, originalBytes: 1,
  finalBytes: 1, status: 'completed', sourcePaths: [], destinationPath: '/d', outputPath: `/d/${id}.zip`, itemCount: 1, folderCount: 0,
  warnings: [], encrypted: false, ...patch,
});

beforeEach(() => {
  const settings = defaultSettings('/home/x/Documents', '/tmp/pa');
  const unused = async () => { throw new Error('appel inattendu'); };
  service = {
    getSettings: vi.fn(async () => settings),
    getAppInfo: vi.fn(async () => ({
      version: '9.9.9', engineVersion: '9.9.9', engineError: null, engineAltered: false, electron: '1', chromium: '1', platform: 'linux', arch: 'x64',
      dataDirectory: '/data', logDirectory: '/logs', onlineLicenceCheck: false, formats: {}, suggestedDestinations: [],
    })),
    getLicence: vi.fn(async () => ({
      available: false, status: 'none', id: null, type: null, issuedMs: null, expiresMs: null, paidFeatures: [], unlockedFeatures: [],
    })),
    importLicence: vi.fn(unused), removeLicence: vi.fn(unused), openDownloadPage: vi.fn(unused),
    getJobs: vi.fn(async () => []),
    getHistory: vi.fn(async () => []),
    subscribeToJobEvents: vi.fn((listener) => ((emit = listener), () => {})),
    resolveDroppedPaths: vi.fn(() => []),
    updateSettings: vi.fn(async (patch) => Object.assign(settings, patch)),
    analyzeSources: vi.fn(unused), inspectArchive: vi.fn(unused), cancelInspection: vi.fn(unused), startCompression: vi.fn(unused),
    startExtraction: vi.fn(unused), cancelJob: vi.fn(async () => {}), retryJob: vi.fn(unused), getJob: vi.fn(unused),
    clearFinishedJobs: vi.fn(unused), openPath: vi.fn(unused), revealPath: vi.fn(async () => {}), deleteHistoryEntry: vi.fn(unused),
    clearHistory: vi.fn(unused), resetSettings: vi.fn(unused), cleanTemporaryFiles: vi.fn(unused), selectFiles: vi.fn(unused),
    selectFolder: vi.fn(unused), selectArchive: vi.fn(unused), selectDestination: vi.fn(unused),
  } as unknown as ArchiveService;
});
afterEach(cleanup);

const open = async (section?: string) => {
  render(<App service={service} />);
  const nav = await screen.findByRole('navigation');
  if (section) fireEvent.click(within(nav).getByRole('button', { name: new RegExp(`^${section}`) }));
};

it('ne montre plus aucune trace de simulation', async () => {
  await open();
  for (const section of ['Accueil', 'Opérations', 'Historique', 'Paramètres']) {
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: new RegExp(`^${section}`) }));
    expect(document.body.textContent).not.toMatch(/simul(é|ation|er)|prototype|démonstration|futur /i);
  }
  fireEvent.click(screen.getByRole('button', { name: /À propos/ }));
  expect(screen.getByRole('dialog').textContent).toContain('Version 9.9.9');
});

it('suit une opération et ne propose que les actions valides', async () => {
  await open('Opérations');
  await screen.findByText('Aucune opération en cours');
  act(() => emit(job({})));
  // Balise <progress> native : la valeur exposée est celle du moteur.
  expect(screen.getByRole('progressbar')).toHaveProperty('position', 0.4);
  expect(screen.queryByRole('button', { name: 'Ouvrir le dossier' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(service.cancelJob).toHaveBeenCalledWith('j1');
  act(() => emit(job({ status: 'cancel_requested' })));
  expect(screen.getByText('Annulation…')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
  act(() => emit(job({ status: 'cancelled', phase: null })));
  expect(screen.getAllByText('Annulée').length).toBeGreaterThan(0);
  await waitFor(() => expect(service.getHistory).toHaveBeenCalledTimes(2));
});

it('redemande le mot de passe pour recommencer une opération chiffrée', async () => {
  await open('Opérations');
  act(() => emit(job({ status: 'error', encrypted: true, error: { code: 'IO_ERROR', message: 'Disque débranché', retryable: true } })));
  vi.mocked(service.retryJob)
    .mockRejectedValueOnce(new ArchiveServiceError({ code: 'PASSWORD_REQUIRED', message: '', retryable: true }))
    .mockResolvedValueOnce(job({ id: 'j2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Recommencer' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Mot de passe'), { target: { value: 'abc' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Recommencer' }));
  await waitFor(() => expect(service.retryJob).toHaveBeenLastCalledWith('j1', 'abc'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('trie et filtre l’historique', async () => {
  vi.mocked(service.getHistory).mockResolvedValue([
    entry('b10', { date: '2026-01-03T00:00:00Z', originalBytes: 5 }),
    entry('b2', { date: '2026-01-02T00:00:00Z', originalBytes: 50, format: '7z' }),
    entry('a', { date: '2026-01-01T00:00:00Z', originalBytes: 20, status: 'error' }),
  ]);
  await open('Historique');
  const names = () => screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);
  await waitFor(() => expect(names()).toEqual(['b10.zip', 'b2.zip', 'a.zip']));
  fireEvent.click(screen.getByRole('button', { name: 'Nom' }));
  expect(names()).toEqual(['a.zip', 'b2.zip', 'b10.zip']);
  fireEvent.click(screen.getByRole('button', { name: 'Origine → Final' }));
  expect(names()).toEqual(['b2.zip', 'a.zip', 'b10.zip']);
  fireEvent.change(screen.getByLabelText('Filtrer par état'), { target: { value: 'error' } });
  expect(names()).toEqual(['a.zip']);
});

it('reste fluide avec une archive de 100 000 éléments', async () => {
  const children = Array.from({ length: 100_000 }, (_, i) => ({
    name: `f${i}`, path: `d/f${i}`, kind: 'file' as const, sizeBytes: 1, hidden: false,
  }));
  vi.mocked(service.selectArchive).mockResolvedValue('/a/gros.zip');
  vi.mocked(service.inspectArchive).mockResolvedValue({
    fileName: 'gros.zip', sourcePath: '/a/gros.zip', format: 'zip', sizeBytes: 1, uncompressedBytes: 100_000, fileCount: 100_000,
    folderCount: 1, modifiedMs: null, encrypted: false, volumeCount: 1, warnings: [],
    rootNodes: [{ name: 'd', path: 'd', kind: 'folder', sizeBytes: 0, hidden: false, children }],
  } as unknown as ArchiveInfo);
  await open();
  fireEvent.click(screen.getByRole('tab', { name: 'Décompresser' }));
  fireEvent.click(screen.getByRole('button', { name: 'Parcourir une archive' }));
  await screen.findByText('100000 / 100000 élément(s) sélectionné(s)', {}, { timeout: 5000 });
  expect(screen.getAllByRole('checkbox').length).toBeLessThan(60);

  vi.mocked(service.startExtraction).mockResolvedValue(job({ type: 'extract' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner f0' }));
  expect(screen.getByRole('checkbox', { name: 'Sélectionner d' }).getAttribute('aria-checked')).toBe('mixed');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner d' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lancer l’extraction' }));
  await waitFor(() => expect(service.startExtraction).toHaveBeenCalledWith(expect.objectContaining({ selectedEntries: null, conflictPolicy: 'rename' })));
}, 20_000);
