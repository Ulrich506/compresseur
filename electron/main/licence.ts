import { createPublicKey, verify } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  LICENCE_TYPES,
  LICENSABLE_FEATURES,
  type Feature,
  type LicenceInfo,
  type LicenceStatus,
  type LicenceType,
} from '../../shared/licensing';
import { AppError } from './errors';
import type { Logger } from './logger';
import type { LicensingConfig } from './product-config';

const DAY_MS = 24 * 3600 * 1000;
const CLOCK_TOLERANCE_MS = DAY_MS;
const MAX_LICENCE_BYTES = 16 * 1024;
const MAX_REVOCATION_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const LICENCE_PREFIX = 'PAL1';
const REVOCATION_PREFIX = 'PAR1';

interface Licence {
  id: string;
  type: LicenceType;
  issuedMs: number;
  expiresMs: number | null;
  features: Feature[];
  /** Dernière version majeure couverte ; `null` : toutes. */
  maxMajor: number | null;
}

interface Revocations {
  issuedMs: number;
  ids: Set<string>;
}

/**
 * Contenu d'un document « préfixe.contenu.signature », ou `null` si la signature
 * n'est pas celle d'une clé connue. Le préfixe est signé : une liste de
 * révocation ne peut pas passer pour une licence.
 */
function openSigned(document: string, prefix: string, keys: Record<string, string>): Record<string, unknown> | null {
  const [found, body, signature, ...rest] = document.trim().split('.');
  if (found !== prefix || !body || !signature || rest.length > 0) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown> | null;
    const kid = payload?.kid;
    if (!payload || typeof kid !== 'string' || !Object.hasOwn(keys, kid)) return null;
    const key = createPublicKey({ key: Buffer.from(keys[kid], 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519') return null;
    return verify(null, Buffer.from(`${prefix}.${body}`), key, Buffer.from(signature, 'base64url')) ? payload : null;
  } catch {
    return null;
  }
}

const asDate = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? Date.parse(value) : null);

export function parseLicence(document: string, keys: Record<string, string>): Licence | null {
  const payload = openSigned(document, LICENCE_PREFIX, keys);
  if (!payload) return null;
  const { id, type, issuedAt, expiresAt, features, maxMajor } = payload;
  const issuedMs = asDate(issuedAt);
  const expiresMs = expiresAt === null ? null : asDate(expiresAt);
  if (typeof id !== 'string' || !LICENCE_TYPES.includes(type as LicenceType) || issuedMs === null || !Array.isArray(features)) return null;
  // Seule une licence permanente peut ne pas avoir de fin.
  if (expiresMs === null && (expiresAt !== null || type !== 'permanent')) return null;
  if (maxMajor !== null && !Number.isSafeInteger(maxMajor)) return null;
  return {
    id,
    type: type as LicenceType,
    issuedMs,
    expiresMs,
    features: LICENSABLE_FEATURES.filter((feature) => features.includes(feature)),
    maxMajor: maxMajor as number | null,
  };
}

export function parseRevocations(document: string, keys: Record<string, string>): Revocations | null {
  const payload = openSigned(document, REVOCATION_PREFIX, keys);
  const issuedMs = asDate(payload?.issuedAt);
  if (!payload || issuedMs === null || !Array.isArray(payload.revoked)) return null;
  return { issuedMs, ids: new Set(payload.revoked.filter((id): id is string => typeof id === 'string')) };
}

export interface LicenceDeps {
  config: LicensingConfig;
  directory: string;
  appVersion: string;
  logger: Logger;
  now?: () => number;
  fetch?: typeof fetch;
}

/** Licence installée sur ce poste. Aucune donnée de la machine ou de l'utilisateur n'est lue ni envoyée. */
export class LicenceManager {
  private readonly licenceFile: string;
  private readonly revocationFile: string;
  private licence: Licence | null = null;
  private unreadable = false;
  private revocations: Revocations | null = null;

  constructor(private readonly deps: LicenceDeps) {
    this.licenceFile = path.join(deps.directory, 'licence.key');
    this.revocationFile = path.join(deps.directory, 'revocations.txt');
    const stored = this.read(this.licenceFile, MAX_LICENCE_BYTES);
    if (stored !== null) {
      this.licence = parseLicence(stored, deps.config.publicKeys);
      this.unreadable = this.licence === null;
      if (this.unreadable) deps.logger.error('licence : fichier local altéré ou signé par une clé inconnue');
    }
    const list = this.read(this.revocationFile, MAX_REVOCATION_BYTES);
    if (list !== null) this.revocations = parseRevocations(list, deps.config.publicKeys);
  }

  info(): LicenceInfo {
    const { publicKeys, paidFeatures } = this.deps.config;
    const status = this.licence ? this.statusOf(this.licence) : this.unreadable ? 'invalid' : 'none';
    return {
      available: Object.keys(publicKeys).length > 0,
      status,
      id: this.licence?.id ?? null,
      type: this.licence?.type ?? null,
      issuedMs: this.licence?.issuedMs ?? null,
      expiresMs: this.licence?.expiresMs ?? null,
      paidFeatures,
      unlockedFeatures: status === 'valid' ? paidFeatures.filter((feature) => this.licence!.features.includes(feature)) : [],
    };
  }

  /** Lève une erreur si une fonction demandée est payante et n'est pas ouverte. */
  require(features: Feature[]): void {
    const { paidFeatures, unlockedFeatures } = this.info();
    if (features.some((feature) => paidFeatures.includes(feature) && !unlockedFeatures.includes(feature))) {
      throw new AppError('LICENCE_REQUIRED', 'Cette fonction demande une licence valide. Voir Paramètres, section Licence.', null, false);
    }
  }

  /** Vérifie puis enregistre une licence ; l'ancienne reste en place si la nouvelle est refusée. */
  async install(file: string): Promise<LicenceInfo> {
    const document = this.read(file, MAX_LICENCE_BYTES);
    const licence = document === null ? null : parseLicence(document, this.deps.config.publicKeys);
    if (!licence) throw new AppError('LICENCE_INVALID', 'Ce fichier n’est pas une licence authentique de RAUV SOCIETY.', null, false);
    await this.refresh(true, licence);
    const status = this.statusOf(licence);
    if (status !== 'valid') throw refusal(status);
    this.write(this.licenceFile, document!.trim());
    this.licence = licence;
    this.unreadable = false;
    this.deps.logger.info(`licence installée (${licence.type})`);
    return this.info();
  }

  remove(): LicenceInfo {
    rmSync(this.licenceFile, { force: true });
    this.licence = null;
    this.unreadable = false;
    return this.info();
  }

  /**
   * Télécharge la liste publique des révocations, sans transmettre l'identifiant
   * de la licence. Sans licence, aucune connexion. Un échec ne bloque rien : la
   * dernière liste connue reste appliquée.
   */
  async refresh(force = false, licence = this.licence): Promise<void> {
    const { config, logger } = this.deps;
    if (!config.revocationUrl || !licence) return;
    if (!force && this.revocations && Date.now() - (statSync(this.revocationFile, { throwIfNoEntry: false })?.mtimeMs ?? 0) < DAY_MS) return;
    try {
      const response = await (this.deps.fetch ?? fetch)(config.revocationUrl, {
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`réponse ${response.status}`);
      const document = await readLimited(response, MAX_REVOCATION_BYTES);
      const list = parseRevocations(document, config.publicKeys);
      if (!list) throw new Error('liste non authentique');
      if (this.revocations && list.issuedMs < this.revocations.issuedMs) throw new Error('liste plus ancienne que la précédente');
      this.write(this.revocationFile, document);
      this.revocations = list;
    } catch (error) {
      logger.info(`licence : liste des révocations indisponible (${error instanceof Error ? error.message : error})`);
    }
  }

  private statusOf(licence: Licence): LicenceStatus {
    // Une horloge reculée avant la dernière liste signée ne prolonge pas une licence.
    const now = Math.max((this.deps.now ?? Date.now)(), this.revocations?.issuedMs ?? 0);
    if (this.revocations?.ids.has(licence.id)) return 'revoked';
    if (licence.issuedMs > now + CLOCK_TOLERANCE_MS) return 'not_yet_valid';
    if (licence.expiresMs !== null && now >= licence.expiresMs) return 'expired';
    if (licence.maxMajor !== null && Number.parseInt(this.deps.appVersion, 10) > licence.maxMajor) return 'incompatible';
    return 'valid';
  }

  private read(file: string, maxBytes: number): string | null {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    return stat.isFile() && stat.size <= maxBytes ? readFileSync(file, 'utf8') : '';
  }

  private write(file: string, content: string): void {
    mkdirSync(this.deps.directory, { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.tmp`, content, { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }
}

function refusal(status: LicenceStatus): AppError {
  switch (status) {
    case 'expired':
      return new AppError('LICENCE_EXPIRED', 'Cette licence est arrivée à expiration.', null, false);
    case 'revoked':
      return new AppError('LICENCE_REVOKED', 'Cette licence a été révoquée.', null, false);
    case 'incompatible':
      return new AppError('LICENCE_INCOMPATIBLE', 'Cette licence ne couvre pas cette version de l’application.', null, false);
    default:
      return new AppError('LICENCE_INVALID', 'Cette licence n’est pas encore valable. Vérifiez la date de l’ordinateur.', null, false);
  }
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error('réponse trop volumineuse');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
