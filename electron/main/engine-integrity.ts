import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { AppError } from './errors';
import type { Logger } from './logger';

/** Rend le chemin du moteur, ou lève une erreur si son intégrité n'est pas établie. */
export type EngineLocator = () => string;

export interface EngineManifest {
  /** SHA-256 du moteur ; `null` quand la signature du système le protège (Mac signé). */
  engineSha256: string | null;
}

/**
 * Compare le moteur à l'empreinte calculée à la fabrication et rangée dans
 * `app.asar`. Le contrôle est refait dès que le fichier change.
 */
export function verifiedEngine(enginePath: string, manifestPath: string, logger: Logger): EngineLocator {
  let checked = '';
  let intact = false;
  return () => {
    const stat = statSync(enginePath, { throwIfNoEntry: false });
    // Un moteur absent est signalé par le lancement lui-même.
    if (!stat) return enginePath;
    const state = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    if (state !== checked) {
      intact = matches(enginePath, manifestPath, logger);
      checked = state;
    }
    if (!intact) {
      throw new AppError(
        'ENGINE_ALTERED',
        'Le moteur d’archivage a été modifié ou endommagé : il n’est pas utilisé. Réinstallez Project Archive depuis la page officielle.',
        null,
        false
      );
    }
    return enginePath;
  };
}

function matches(enginePath: string, manifestPath: string, logger: Logger): boolean {
  try {
    const { engineSha256 } = JSON.parse(readFileSync(manifestPath, 'utf8')) as EngineManifest;
    if (engineSha256 === null) return true;
    const found = createHash('sha256').update(readFileSync(enginePath)).digest('hex');
    if (found === engineSha256) return true;
    logger.error(`intégrité : empreinte du moteur ${found}, attendue ${engineSha256}`);
  } catch (error) {
    logger.error(`intégrité : contrôle du moteur impossible (${error})`);
  }
  return false;
}
