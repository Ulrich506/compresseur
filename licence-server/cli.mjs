/**
 * Administration et démarrage. Voir docs/LICENSING.md.
 *   create-key <fichier>                      nouvelle clé privée chiffrée
 *   issue <offre> [fichier]                   licence hors paiement, écrite dans un fichier .key
 *   revoke <identifiant> <raison>
 *   list | revocations | serve
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { checkOffer, createKey, createLicence, createRevocations, loadKey } from './documents.mjs';
import * as paddle from './paddle.mjs';
import { createLicenceServer } from './server.mjs';
import { LicenceStore } from './store.mjs';

const { env } = process;
const need = (name) => env[name] || fail(`Variable d'environnement manquante : ${name}`);
function fail(message) {
  console.error(message);
  process.exit(1);
}

const key = () => loadKey(need('LICENCE_KEY_FILE'), need('LICENCE_KEY_PASSPHRASE'));
const store = () => new LicenceStore(need('LICENCE_DATABASE'));
/** { "demo-24h": { "priceId": "pri_…", "type": "demo", "durationHours": 24, "features": […] } } */
function offers() {
  const all = JSON.parse(readFileSync(need('LICENCE_OFFERS'), 'utf8'));
  for (const offer of Object.values(all)) checkOffer(offer);
  return all;
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'create-key') {
    const { pem, kid, publicKey } = createKey(need('LICENCE_KEY_PASSPHRASE'));
    // « wx » : une clé existante n'est jamais écrasée.
    writeFileSync(args[0] ?? fail('Indiquez le fichier de la clé.'), pem, { mode: 0o600, flag: 'wx' });
    console.log(`Clé privée chiffrée : ${args[0]}\nÀ ajouter dans config/product.json, licensing.publicKeys :\n  "${kid}": "${publicKey}"`);
  } else if (command === 'issue') {
    const offer = offers()[args[0]] ?? fail(`Offre inconnue : ${args[0]}`);
    const licence = createLicence(offer, key());
    const file = args[1] ?? `licence-${licence.id}.key`;
    writeFileSync(file, `${licence.document}\n`, { mode: 0o600, flag: 'wx' });
    store().save(licence);
    console.log(`${licence.id} (${licence.type}, fin : ${licence.expiresAt ?? 'aucune'}) → ${file}`);
  } else if (command === 'revoke') {
    if (args.length < 2) fail('Usage : revoke <identifiant> <raison>');
    if (!store().revoke(args[0], args.slice(1).join(' '))) fail('Licence inconnue ou déjà révoquée.');
    console.log('Licence révoquée. Les postes le sauront à leur prochaine consultation de la liste.');
  } else if (command === 'list') {
    console.table(store().list());
  } else if (command === 'revocations') {
    console.log(createRevocations(store().revokedIds(), key()));
  } else if (command === 'serve') {
    const products = Object.fromEntries(Object.values(offers()).filter((offer) => offer.priceId).map(({ priceId, ...offer }) => [priceId, offer]));
    const server = createLicenceServer({
      store: store(), key: key(), provider: paddle, webhookSecret: need('PADDLE_WEBHOOK_SECRET'), products,
      allowedOrigin: env.ALLOWED_ORIGIN ?? null, trustProxy: env.TRUST_PROXY === '1',
    });
    // Boucle locale par défaut : HTTPS est assuré par le proxy inverse placé devant.
    server.listen(Number(env.PORT ?? 8787), env.HOST ?? '127.0.0.1', () => console.log('Service de licences démarré', server.address()));
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
  } else {
    fail('Usage : node licence-server/cli.mjs create-key | issue | revoke | list | revocations | serve');
  }
} catch (error) {
  fail(error.message);
}
