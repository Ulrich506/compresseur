import { readFileSync } from 'node:fs';
import product from '../../config/product.json';
import { LICENSABLE_FEATURES, type Feature } from '../../shared/licensing';

export interface LicensingConfig {
  /** Identifiant de clé → clé publique Ed25519 (SPKI, base64). Plusieurs clés permettent le renouvellement. */
  publicKeys: Record<string, string>;
  revocationUrl: string | null;
  paidFeatures: Feature[];
}

export interface ProductConfig {
  downloadUrl: string;
  licensing: LicensingConfig;
}

export function parseProductConfig(value: unknown): ProductConfig {
  const { downloadUrl, licensing } = value as ProductConfig;
  const { publicKeys, revocationUrl, paidFeatures } = licensing;
  const secure = (url: string) => new URL(url).protocol === 'https:';
  if (!secure(downloadUrl) || (revocationUrl !== null && !secure(revocationUrl))) throw new Error('config/product.json : adresse non HTTPS');
  if (paidFeatures.some((feature) => !LICENSABLE_FEATURES.includes(feature))) throw new Error('config/product.json : fonction inconnue');
  if (paidFeatures.length > 0 && Object.keys(publicKeys).length === 0) {
    throw new Error('config/product.json : fonctions payantes sans clé publique, personne ne pourrait les ouvrir');
  }
  return { downloadUrl, licensing: { publicKeys, revocationUrl, paidFeatures } };
}

/** `developmentFile` n'est fourni que hors paquet : une version distribuée n'emploie que la configuration embarquée. */
export function loadProductConfig(developmentFile: string | null): ProductConfig {
  return parseProductConfig(developmentFile ? JSON.parse(readFileSync(developmentFile, 'utf8')) : product);
}
