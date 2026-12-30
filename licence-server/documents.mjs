/**
 * Documents signés Ed25519 : « préfixe.contenu.signature », en base64url.
 * Le préfixe fait partie du texte signé, ce qui interdit d'employer un type de
 * document à la place d'un autre. Vérification : electron/main/licence.ts.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

export const TYPES = ['demo', 'temporary', 'permanent'];
export const FEATURES = ['create-7z', 'encryption', 'multipart'];

const signDocument = (prefix, payload, key) => {
  const text = `${prefix}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${text}.${sign(null, Buffer.from(text), key).toString('base64url')}`;
};

/** Identifiant de clé : début de l'empreinte de la clé publique. */
export function describeKey(privateKey) {
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return { kid: createHash('sha256').update(spki).digest('hex').slice(0, 12), publicKey: spki.toString('base64') };
}

export function createKey(passphrase) {
  if (!passphrase || passphrase.length < 12) throw new Error('Phrase secrète de 12 caractères au moins exigée.');
  const { privateKey } = generateKeyPairSync('ed25519');
  return { ...describeKey(privateKey), pem: privateKey.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase }) };
}

/** Clé de signature lue dans un fichier réservé à son propriétaire. */
export function loadKey(file, passphrase) {
  if (process.platform !== 'win32' && statSync(file).mode & 0o077) throw new Error(`${file} est lisible par d'autres comptes : chmod 600.`);
  const key = createPrivateKey({ key: readFileSync(file), passphrase });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Une clé Ed25519 est attendue.');
  return key;
}

/** Contrôle une offre : une erreur de configuration ne doit pas produire de licence inutilisable. */
export function checkOffer({ type, features, durationHours, maxMajor = null }) {
  if (!TYPES.includes(type)) throw new Error(`Type inconnu : ${type}`);
  if (!Array.isArray(features) || features.some((feature) => !FEATURES.includes(feature))) throw new Error('Fonction inconnue.');
  if (type === 'permanent' ? durationHours !== undefined : !(Number.isFinite(durationHours) && durationHours > 0)) {
    throw new Error('Durée exigée pour demo et temporary, interdite pour permanent.');
  }
  if (maxMajor !== null && !Number.isSafeInteger(maxMajor)) throw new Error('maxMajor doit être un entier.');
  return { type, features, durationHours, maxMajor };
}

export function createLicence(offer, key, now = Date.now()) {
  const { type, features, durationHours, maxMajor } = checkOffer(offer);
  const payload = {
    kid: describeKey(key).kid,
    id: randomUUID(),
    type,
    issuedAt: new Date(now).toISOString(),
    expiresAt: durationHours === undefined ? null : new Date(now + durationHours * 3_600_000).toISOString(),
    features,
    maxMajor,
  };
  return { ...payload, document: signDocument('PAL1', payload, key) };
}

export function createRevocations(ids, key, now = Date.now()) {
  return signDocument('PAR1', { kid: describeKey(key).kid, issuedAt: new Date(now).toISOString(), revoked: ids }, key);
}
