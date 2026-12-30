import type { CompressionRequest } from './contracts';

/**
 * Fonctions qu'une licence peut ouvrir. L'inspection et l'extraction n'y
 * figurent jamais : personne ne doit perdre l'accès à ses propres archives.
 */
export const LICENSABLE_FEATURES = ['create-7z', 'encryption', 'multipart'] as const;
export type Feature = (typeof LICENSABLE_FEATURES)[number];

export const LICENCE_TYPES = ['demo', 'temporary', 'permanent'] as const;
export type LicenceType = (typeof LICENCE_TYPES)[number];

export type LicenceStatus = 'none' | 'valid' | 'expired' | 'revoked' | 'incompatible' | 'not_yet_valid' | 'invalid';

export interface LicenceInfo {
  /** Faux tant qu'aucune clé publique n'est configurée : rien ne peut être activé. */
  available: boolean;
  status: LicenceStatus;
  id: string | null;
  type: LicenceType | null;
  issuedMs: number | null;
  expiresMs: number | null;
  /** Fonctions réservées aux licences dans cette version ; vide : tout est gratuit. */
  paidFeatures: Feature[];
  /** Fonctions réservées actuellement ouvertes. */
  unlockedFeatures: Feature[];
}

export function requiredFeatures({ format, password, volumeBytes }: CompressionRequest): Feature[] {
  const features: Feature[] = [];
  if (format === '7z') features.push('create-7z');
  if (password) features.push('encryption');
  if (volumeBytes) features.push('multipart');
  return features;
}
