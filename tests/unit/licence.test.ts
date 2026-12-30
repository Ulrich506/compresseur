/** Licences et intégrité : l'application vérifie des documents produits par le vrai émetteur (`licence-server`). */
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArchiveProcessManager } from '../../electron/main/archive-process-manager';
import { verifiedEngine } from '../../electron/main/engine-integrity';
import { LicenceManager } from '../../electron/main/licence';
import { parseProductConfig } from '../../electron/main/product-config';
import { StorageClient } from '../../electron/main/storage-client';
import type { Feature, LicenceType } from '../../shared/licensing';

interface Issuer {
  createLicence(offer: { type: LicenceType; features: Feature[]; durationHours?: number; maxMajor?: number }, key: KeyObject, now?: number): { id: string; document: string };
  createRevocations(ids: string[], key: KeyObject, now?: number): string;
  describeKey(key: KeyObject): { kid: string; publicKey: string };
}
// Module JavaScript sans déclarations de types : l'adresse calculée évite une déclaration en double.
const issuer = (await import(/* @vite-ignore */ path.resolve('licence-server/documents.mjs'))) as Issuer;

const HOUR = 3_600_000;
const NOW = Date.UTC(2027, 0, 15);
const URL_LIST = 'https://licences.example/v1/revocations';
const key = generateKeyPairSync('ed25519').privateKey;
const { kid, publicKey } = issuer.describeKey(key);

let directory: string;
let clock: number;
let network: ReturnType<typeof vi.fn<typeof fetch>>;
const messages: string[] = [];
const logger = { error: (m: string) => void messages.push(m), info: (m: string) => void messages.push(m), debug: () => {} };
const at = (name: string) => path.join(directory, name);

beforeEach(() => {
  directory = mkdtempSync(path.join(os.tmpdir(), 'pa-licence-'));
  clock = NOW;
  messages.length = 0;
  network = vi.fn(async () => new Response(issuer.createRevocations([], key, clock)));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const manager = ({ keys = { [kid]: publicKey } as Record<string, string>, revocationUrl = null as string | null, appVersion = '1.4.0' } = {}) =>
  new LicenceManager({
    config: { publicKeys: keys, revocationUrl, paidFeatures: ['create-7z', 'encryption'] },
    directory: at('data'), appVersion, logger, now: () => clock, fetch: network,
  });
const file = (document: string) => (writeFileSync(at('client.key'), `${document}\n`), at('client.key'));
const demo = () => issuer.createLicence({ type: 'demo', durationHours: 24, features: ['create-7z'] }, key, NOW);
const permanent = (extra = {}) => issuer.createLicence({ type: 'permanent', features: ['create-7z', 'encryption'], ...extra }, key, NOW);

describe('licences', () => {
  it('valide : ouvre seulement ses fonctions et survit à un redémarrage', async () => {
    const licences = manager();
    expect(() => licences.require(['create-7z'])).toThrow(/licence valide/);
    expect(() => licences.require(['multipart'])).not.toThrow();
    expect(await licences.install(file(demo().document))).toMatchObject({ status: 'valid', type: 'demo', unlockedFeatures: ['create-7z'] });
    expect(() => manager().require(['create-7z'])).not.toThrow();
    expect(() => manager().require(['encryption'])).toThrow(/licence valide/);
    if (process.platform !== 'win32') expect(statSync(at('data/licence.key')).mode & 0o777).toBe(0o600);
  });

  it('expirée : refusée à l’installation comme après coup', async () => {
    const licences = manager();
    const { document } = demo();
    await licences.install(file(document));
    clock += 24 * HOUR;
    expect(licences.info()).toMatchObject({ status: 'expired', unlockedFeatures: [] });
    await expect(manager().install(file(document))).rejects.toMatchObject({ code: 'LICENCE_EXPIRED' });
  });

  it('révoquée : reconnue dès que la liste est lue, puis hors connexion', async () => {
    const { id, document } = permanent();
    const licences = manager({ revocationUrl: URL_LIST });
    await licences.install(file(document));
    network.mockImplementation(async () => new Response(issuer.createRevocations([id], key, clock + HOUR)));
    await licences.refresh(true);
    expect(licences.info().status).toBe('revoked');
    network.mockRejectedValue(new Error('hors connexion'));
    expect(manager({ revocationUrl: URL_LIST }).info().status).toBe('revoked');
    await expect(licences.install(file(document))).rejects.toMatchObject({ code: 'LICENCE_REVOKED' });
  });

  it('serveur indisponible, liste falsifiée ou ancienne : la licence valide reste utilisable', async () => {
    const { id, document } = permanent();
    const licences = manager({ revocationUrl: URL_LIST });
    await licences.install(file(document));
    const intruder = generateKeyPairSync('ed25519').privateKey;
    for (const answer of [
      async () => { throw new TypeError('fetch failed'); },
      async () => new Response('', { status: 503 }),
      async () => new Response('<html>'),
      async () => new Response(issuer.createRevocations([id], intruder, clock + HOUR)),
      async () => new Response(issuer.createRevocations([id], key, clock - HOUR)),
      async () => new Response('x'.repeat(5 * 1024 * 1024)),
    ]) {
      network.mockImplementationOnce(answer);
      await licences.refresh(true);
      expect(licences.info().status).toBe('valid');
    }
    expect(messages.filter((m) => /indisponible/.test(m))).toHaveLength(6);
  });

  it('n’ouvre aucune connexion sans licence et n’envoie jamais l’identifiant', async () => {
    const licences = manager({ revocationUrl: URL_LIST });
    await licences.refresh(true);
    expect(network).not.toHaveBeenCalled();
    const { id, document } = permanent();
    await licences.install(file(document));
    expect(network).toHaveBeenCalledTimes(1);
    expect(network.mock.calls[0][0]).toBe(URL_LIST);
    expect(JSON.stringify(network.mock.calls)).not.toContain(id);
    await licences.refresh();
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('falsifiée : contenu modifié, autre clé, liste présentée comme licence', async () => {
    const licences = manager();
    const [prefix, body, signature] = demo().document.split('.');
    const longer = Buffer.from(Buffer.from(body, 'base64url').toString().replace('"demo"', '"permanent"')).toString('base64url');
    const foreign = issuer.createLicence({ type: 'permanent', features: ['create-7z'] }, generateKeyPairSync('ed25519').privateKey);
    const list = issuer.createRevocations([], key);
    for (const forged of [`${prefix}.${longer}.${signature}`, foreign.document, list, list.replace('PAR1', 'PAL1'), `${prefix}.${body}.`, 'texte', '', 'A'.repeat(20_000)]) {
      await expect(licences.install(file(forged))).rejects.toMatchObject({ code: 'LICENCE_INVALID' });
    }
    expect(existsSync(at('data/licence.key'))).toBe(false);
  });

  it('fichier local modifié : signalé, sans bloquer le reste', async () => {
    await manager().install(file(permanent().document));
    appendFileSync(at('data/licence.key'), 'x');
    expect(manager().info()).toMatchObject({ status: 'invalid', unlockedFeatures: [] });
    expect(manager().remove().status).toBe('none');
  });

  it('un refus conserve la licence en place', async () => {
    const licences = manager();
    const { id, document } = permanent();
    await licences.install(file(document));
    await expect(licences.install(file('texte'))).rejects.toThrow();
    expect(manager().info()).toMatchObject({ status: 'valid', id });
  });

  it('version non couverte et horloge fausse', async () => {
    const { document } = permanent({ maxMajor: 1 });
    await manager().install(file(document));
    expect(manager({ appVersion: '2.0.0' }).info().status).toBe('incompatible');
    clock -= 48 * HOUR;
    expect(manager().info().status).toBe('not_yet_valid');
  });

  it('une horloge reculée avant la dernière liste signée ne prolonge pas la démonstration', async () => {
    const licences = manager({ revocationUrl: URL_LIST });
    await licences.install(file(demo().document));
    clock += 25 * HOUR;
    await licences.refresh(true);
    clock = NOW;
    expect(manager({ revocationUrl: URL_LIST }).info().status).toBe('expired');
  });

  it('réinstallation ou autre ordinateur : le même fichier suffit', async () => {
    const { document } = permanent();
    await manager().install(file(document));
    rmSync(at('data'), { recursive: true });
    expect((await manager().install(file(document))).status).toBe('valid');
  });

  it('renouvellement de clé : les licences de l’ancienne clé restent valables', async () => {
    const next = generateKeyPairSync('ed25519').privateKey;
    const described = issuer.describeKey(next);
    const keys = { [kid]: publicKey, [described.kid]: described.publicKey };
    expect((await manager({ keys }).install(file(permanent().document))).status).toBe('valid');
    expect((await manager({ keys }).install(file(issuer.createLicence({ type: 'permanent', features: [] }, next, NOW).document))).status).toBe('valid');
    expect(manager({ keys: { [kid]: publicKey } }).info().status).toBe('invalid');
  });
});

describe('configuration du produit', () => {
  it('celle du dépôt est valide et n’enferme aucune fonction', () => {
    const config = parseProductConfig(JSON.parse(readFileSync('config/product.json', 'utf8')));
    if (Object.keys(config.licensing.publicKeys).length === 0) expect(config.licensing.paidFeatures).toEqual([]);
  });

  it('refuse des fonctions payantes que personne ne pourrait ouvrir, et une adresse non chiffrée', () => {
    const licensing = { publicKeys: {}, revocationUrl: null, paidFeatures: [] as string[] };
    const downloadUrl = 'https://example.org/';
    expect(() => parseProductConfig({ downloadUrl, licensing: { ...licensing, paidFeatures: ['encryption'] } })).toThrow(/sans clé/);
    expect(() => parseProductConfig({ downloadUrl, licensing: { ...licensing, revocationUrl: 'http://example.org/' } })).toThrow(/HTTPS/);
  });
});

describe('intégrité du moteur', () => {
  const sealed = async () => {
    writeFileSync(at('moteur'), 'moteur authentique');
    const { sha256 } = (await import(/* @vite-ignore */ path.resolve('scripts/seal-engine.mjs'))) as { sha256(file: string): string };
    writeFileSync(at('integrity.json'), JSON.stringify({ engineSha256: sha256(at('moteur')) }));
    return verifiedEngine(at('moteur'), at('integrity.json'), logger);
  };

  it('accepte le moteur d’origine, refuse un moteur modifié en cours de route', async () => {
    const engine = await sealed();
    expect(engine()).toBe(at('moteur'));
    writeFileSync(at('moteur'), 'moteur frauduleux!');
    expect(engine).toThrow(/modifié ou endommagé/);
    expect(messages.join()).toMatch(/empreinte du moteur/);
    expect(existsSync(at('moteur'))).toBe(true);
    writeFileSync(at('moteur'), 'moteur authentique');
    expect(engine()).toBe(at('moteur'));
  });

  it('refuse le moteur quand le manifeste manque ou est illisible', async () => {
    const engine = await sealed();
    writeFileSync(at('integrity.json'), '{');
    expect(engine).toThrow(/modifié ou endommagé/);
    rmSync(at('integrity.json'));
    expect(verifiedEngine(at('moteur'), at('integrity.json'), logger)).toThrow(/modifié ou endommagé/);
  });

  it('un moteur refusé n’est jamais lancé, ni pour les archives ni pour le stockage', async () => {
    const engine = await sealed();
    writeFileSync(at('moteur'), `#!/bin/sh\ntouch ${at('lance')}\n`, { mode: 0o755 });
    const job = { jobId: 'j', operation: 'inspect' as const, request: {}, tempDirectory: directory };
    expect(await new ArchiveProcessManager(engine, logger).run(job).outcome).toMatchObject({ kind: 'failed', error: { code: 'ENGINE_ALTERED' } });
    await expect(new StorageClient(engine, directory, logger).request('get_settings')).rejects.toMatchObject({ code: 'ENGINE_ALTERED' });
    expect(existsSync(at('lance'))).toBe(false);
  });
});
