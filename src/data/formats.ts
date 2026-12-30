/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ArchiveFormat, CompressionLevel, ConflictPolicy } from '../../shared/contracts';
import { t, type TextKey } from '../../shared/i18n';

export interface FormatDefinition {
  id: ArchiveFormat;
  label: string;
  description: TextKey;
  strength: TextKey;
  canCreate: boolean;
  canEncrypt: boolean;
}

export const FORMAT_DEFINITIONS: FormatDefinition[] = [
  {
    id: 'zip',
    label: 'ZIP',
    description: 'Lisible sans logiciel supplémentaire sur Windows, macOS et Linux.',
    strength: 'Partage rapide',
    canCreate: true,
    canEncrypt: true,
  },
  {
    id: 'tar.zst',
    label: 'TAR.ZST',
    description: 'Rapide, avec permissions conservées et somme de contrôle du contenu.',
    strength: 'Recommandé',
    canCreate: true,
    canEncrypt: false,
  },
  {
    id: 'tar.gz',
    label: 'TAR.GZ',
    description: 'Standard éprouvé pour serveurs, sauvegardes et dépôts UNIX.',
    strength: 'Interopérable',
    canCreate: true,
    canEncrypt: false,
  },
  {
    id: '7z',
    label: '7Z',
    description: 'Compression LZMA2, plus lente, adaptée à l’archivage long terme.',
    strength: 'Haute densité',
    canCreate: true,
    canEncrypt: true,
  },
  {
    id: 'rar',
    label: 'RAR',
    description: 'Format propriétaire : sa licence n’autorise que la lecture et l’extraction.',
    strength: 'Lecture seule',
    canCreate: false,
    canEncrypt: false,
  },
];

export const COMPRESSION_LEVELS: Array<{ id: CompressionLevel; label: TextKey; description: TextKey }> = [
  {
    id: 'fast',
    label: 'Rapide',
    description: 'Priorité à la vitesse d’exécution avec un taux de réduction modéré.',
  },
  {
    id: 'balanced',
    label: 'Équilibré',
    description: 'Compromis recommandé entre rapidité, charge CPU et taille finale.',
  },
  {
    id: 'maximum',
    label: 'Maximum',
    description: 'Réduction de taille la plus poussée, nécessitant plus de temps.',
  },
];

export const CONFLICT_POLICIES: Array<{ id: ConflictPolicy; label: TextKey; description: TextKey }> = [
  {
    id: 'rename',
    label: 'Renommer',
    description: 'Conserve les deux fichiers en ajoutant un suffixe (ex. rapport-2.pdf).',
  },
  {
    id: 'skip',
    label: 'Ignorer',
    description: 'Préserve le fichier déjà présent et passe l’élément en conflit.',
  },
  {
    id: 'overwrite',
    label: 'Remplacer',
    description: 'Écrase le fichier existant uniquement après votre choix explicite.',
  },
];

const MO = 1024 * 1024;

export const VOLUME_CHOICES: Array<{ label: TextKey; bytes: number | null }> = [
  { label: 'Un seul fichier', bytes: null },
  { label: 'Volumes de 25 Mo', bytes: 25 * MO },
  { label: 'Volumes de 100 Mo', bytes: 100 * MO },
  { label: 'Volumes de 700 Mo', bytes: 700 * MO },
  { label: 'Volumes de 4 Go (FAT32)', bytes: 4096 * MO - 1 },
];

export const READABLE_FORMATS: TextKey = 'ZIP, TAR.ZST, TAR.GZ, 7Z et RAR';

export function levelLabel(level: CompressionLevel): string {
  return t(COMPRESSION_LEVELS.find((item) => item.id === level)!.label);
}

export function conflictLabel(policy: ConflictPolicy): string {
  return t(CONFLICT_POLICIES.find((item) => item.id === policy)!.label);
}
