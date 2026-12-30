import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac, createPublicKey, verify as verifySignature } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { createKey, describeKey, loadKey } from '../documents.mjs';
import * as paddle from '../paddle.mjs';
import { createLicenceServer } from '../server.mjs';
import { LicenceStore } from '../store.mjs';

const PASSPHRASE = 'phrase de test uniquement';
const SECRET = 'secret-de-test';
const ORIGIN = 'https://boutique.example';
const CLAIM = 'a'.repeat(43);
const OFFER = { type: 'demo', durationHours: 24, features: ['encryption'] };

const directory = mkdtempSync(path.join(os.tmpdir(), 'pa-licences-'));
const at = (name) => path.join(directory, name);
let key, store, server, base, clock, logs;

before(() => {
  writeFileSync(at('cle.pem'), createKey(PASSPHRASE).pem, { mode: 0o600 });
  key = loadKey(at('cle.pem'), PASSPHRASE);
});
const start = async (options = {}) => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  store = new LicenceStore(':memory:');
  clock = Date.now();
  logs = [];
  server = createLicenceServer({
    store, key, provider: paddle, webhookSecret: SECRET, products: { pri_demo: OFFER },
    allowedOrigin: ORIGIN, limit: 1000, now: () => clock, log: (line) => logs.push(line), ...options,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
};
beforeEach(() => start());
after(() => {
  server.close();
  rmSync(directory, { recursive: true, force: true });
});

const post = (route, body, headers = {}) => fetch(base + route, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });
const notify = (event, { secret = SECRET, at: time = clock, tamper = (text) => text } = {}) => {
  const body = JSON.stringify(event);
  const ts = Math.floor(time / 1000);
  const h1 = createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex');
  return post('/v1/payments', tamper(body), { 'Paddle-Signature': `ts=${ts};h1=${h1}` });
};
const paid = (extra = {}) => ({
  event_type: 'transaction.completed',
  data: { id: 'txn_1', status: 'completed', items: [{ price: { id: 'pri_demo' }, quantity: 1 }], custom_data: { claim: CLAIM }, ...extra },
});
const refund = (extra = {}) => ({ event_type: 'adjustment.updated', data: { action: 'refund', type: 'full', status: 'approved', transaction_id: 'txn_1', ...extra } });
const claim = (code = CLAIM) => post('/v1/claim', { claim: code });
const revoked = async () => JSON.parse(Buffer.from((await (await fetch(`${base}/v1/revocations`)).text()).split('.')[1], 'base64url')).revoked;

test('un paiement confirmé donne une licence signée, limitée à 24 h', async () => {
  assert.equal((await claim()).status, 404, 'rien avant le paiement');
  assert.deepEqual(await (await notify(paid())).json(), { status: 'issued' });
  const { licence } = await (await claim()).json();
  const [prefix, body, signature] = licence.split('.');
  assert.ok(verifySignature(null, Buffer.from(`${prefix}.${body}`), createPublicKey(key), Buffer.from(signature, 'base64url')));
  const payload = JSON.parse(Buffer.from(body, 'base64url'));
  assert.equal(Date.parse(payload.expiresAt) - Date.parse(payload.issuedAt), 24 * 3_600_000);
  assert.deepEqual(Object.keys(payload).sort(), ['expiresAt', 'features', 'id', 'issuedAt', 'kid', 'maxMajor', 'type']);
});

test('un avis répété ne donne pas de seconde licence', async () => {
  await notify(paid());
  assert.deepEqual(await (await notify(paid())).json(), { status: 'already_issued' });
  assert.equal(store.list().length, 1);
});

test('avis falsifié, altéré, périmé ou non signé : aucune licence', async () => {
  assert.equal((await notify(paid(), { secret: 'autre' })).status, 401);
  assert.equal((await notify(paid(), { tamper: (text) => text.replace('txn_1', 'txn_2') })).status, 401);
  assert.equal((await notify(paid(), { at: clock - 10 * 60_000 })).status, 401);
  assert.equal((await post('/v1/payments', paid())).status, 401);
  assert.equal((await post('/v1/payments', paid(), { 'Paddle-Signature': 'ts=;h1=zz' })).status, 401);
  assert.equal(store.list().length, 0);
});

test('paiement en échec, produit inconnu ou code absent : aucune activation fictive', async () => {
  assert.deepEqual(await (await notify({ ...paid(), event_type: 'transaction.payment_failed' })).json(), { status: 'ignored' });
  assert.deepEqual(await (await notify(paid({ status: 'past_due' }))).json(), { status: 'ignored' });
  assert.equal((await notify(paid({ items: [{ price: { id: 'pri_autre' }, quantity: 1 }] }))).status, 422);
  assert.equal((await notify(paid({ items: [{ price: { id: '__proto__' }, quantity: 1 }] }))).status, 422);
  assert.equal((await notify(paid({ custom_data: null }))).status, 422);
  assert.equal((await notify(paid({ custom_data: { claim: 'court' } }))).status, 422);
  assert.equal(store.list().length, 0);
  assert.equal(logs.length, 4);
});

test('un remboursement complet révoque, un remboursement partiel ou en attente non', async () => {
  await notify(paid());
  await notify(refund({ type: 'partial' }));
  await notify(refund({ status: 'pending_approval' }));
  assert.deepEqual(await revoked(), []);
  await notify(refund());
  assert.equal((await revoked()).length, 1);
  assert.equal((await claim()).status, 410);
  clock += 25 * 3_600_000;
  assert.deepEqual(await revoked(), [], 'une licence expirée quitte la liste');
});

test('un remboursement reçu avant le paiement empêche l’émission', async () => {
  await notify(refund());
  assert.deepEqual(await (await notify(paid())).json(), { status: 'cancelled' });
  assert.equal(store.list().length, 0);
});

test('les codes de retrait et les autres clients restent séparés', async () => {
  await notify(paid());
  for (const wrong of ['b'.repeat(43), "' OR 1=1 --", '', null, { $ne: null }, 'a'.repeat(5000)]) assert.equal((await claim(wrong)).status, 404);
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM licences').all()).includes(CLAIM), 'le code n’est jamais enregistré en clair');
});

test('requêtes invalides refusées sans détail interne', async () => {
  assert.equal((await post('/v1/claim', '{')).status, 400);
  assert.equal((await post('/v1/claim', 'null')).status, 404);
  assert.equal((await post('/v1/claim', 'x'.repeat(300_000))).status, 413);
  for (const route of ['/', '/v1/licences', '/admin', '/v1/claim']) assert.equal((await fetch(base + route)).status, 404);
  store.close();
  const failure = await claim();
  assert.equal(failure.status, 500);
  assert.deepEqual(await failure.json(), { error: 'internal' });
});

test('limite de requêtes par adresse, sans bloquer les avis de paiement', async () => {
  await start({ limit: 3 });
  for (let i = 0; i < 3; i += 1) assert.equal((await claim()).status, 404);
  assert.equal((await claim()).status, 429);
  assert.equal((await notify(paid())).status, 200);
  clock += 61_000;
  assert.equal((await claim()).status, 200);
});

test('X-Forwarded-For n’est cru que derrière un proxy déclaré', async () => {
  const from = (ip) => post('/v1/claim', { claim: CLAIM }, { 'X-Forwarded-For': ip });
  await start({ limit: 1 });
  await from('1.1.1.1');
  assert.equal((await from('2.2.2.2')).status, 429);
  await start({ limit: 1, trustProxy: true });
  await from('1.1.1.1');
  assert.equal((await from('2.2.2.2')).status, 404);
  assert.equal((await from('9.9.9.9, 2.2.2.2')).status, 429, 'seule la dernière adresse, écrite par le proxy, compte');
});

test('CORS : seul le site déclaré', async () => {
  const origin = async (value) => (await post('/v1/claim', {}, { Origin: value })).headers.get('access-control-allow-origin');
  assert.equal(await origin(ORIGIN), ORIGIN);
  assert.equal(await origin('https://pirate.example'), null);
  const preflight = await fetch(`${base}/v1/claim`, { method: 'OPTIONS', headers: { Origin: ORIGIN } });
  assert.equal(preflight.status, 204);
});

test('clé privée : chiffrée, réservée au propriétaire, jamais écrasée', () => {
  assert.match(readFileSync(at('cle.pem'), 'utf8'), /ENCRYPTED PRIVATE KEY/);
  assert.throws(() => loadKey(at('cle.pem'), 'mauvaise phrase'));
  assert.throws(() => createKey('courte'));
  if (process.platform !== 'win32') {
    chmodSync(at('cle.pem'), 0o644);
    assert.throws(() => loadKey(at('cle.pem'), PASSPHRASE), /chmod 600/);
    chmodSync(at('cle.pem'), 0o600);
  }
});

test('ligne de commande : créer une clé, émettre, révoquer', () => {
  writeFileSync(at('offres.json'), JSON.stringify({ perm: { type: 'permanent', features: ['create-7z'] } }));
  const run = (...args) =>
    execFileSync(process.execPath, ['--no-warnings', path.resolve(import.meta.dirname, '../cli.mjs'), ...args], {
      encoding: 'utf8', stdio: 'pipe',
      env: { ...process.env, LICENCE_KEY_FILE: at('cli.pem'), LICENCE_KEY_PASSPHRASE: PASSPHRASE, LICENCE_DATABASE: at('licences.sqlite'), LICENCE_OFFERS: at('offres.json') },
    });
  run('create-key', at('cli.pem'));
  assert.throws(() => run('create-key', at('cli.pem')));
  const id = run('issue', 'perm', at('client.key')).split(' ')[0];
  assert.match(run('list'), new RegExp(id));
  run('revoke', id, 'essai');
  assert.throws(() => run('revoke', id, 'essai'));
  const list = JSON.parse(Buffer.from(run('revocations').split('.')[1], 'base64url'));
  assert.deepEqual(list.revoked, [id]);
  assert.equal(list.kid, describeKey(loadKey(at('cli.pem'), PASSPHRASE)).kid);
  if (process.platform !== 'win32') for (const file of ['licences.sqlite', 'client.key', 'cli.pem']) assert.equal(statSync(at(file)).mode & 0o777, 0o600);
});
