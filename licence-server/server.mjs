/**
 * Service HTTP public, trois routes seulement. L'administration passe par
 * `cli.mjs`, sur la machine elle-même : aucune route d'administration à attaquer.
 */
import { createServer } from 'node:http';
import { createRevocations } from './documents.mjs';

const MAX_BODY_BYTES = 256 * 1024;
const REVOCATION_CACHE_MS = 60_000;
const WINDOW_MS = 60_000;
/** Au moins 128 bits en hexadécimal ou base64url : un code plus faible serait devinable. */
const CLAIM = /^[A-Za-z0-9_-]{32,128}$/;

/** Fenêtre fixe d'une minute par adresse ; la mémoire est vidée à chaque fenêtre. */
export function createLimiter(limit, now = Date.now) {
  let windowStart = 0;
  let counts = new Map();
  return (key) => {
    if (now() - windowStart >= WINDOW_MS) {
      windowStart = now();
      counts = new Map();
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
}

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseJson(body) {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

/**
 * @param products  { [identifiant de prix]: offre }
 * @param allowedOrigin  seul site autorisé à retirer une licence depuis un navigateur
 * @param trustProxy  vrai derrière un proxy inverse qui écrit X-Forwarded-For
 */
export function createLicenceServer({ store, key, provider, webhookSecret, products, allowedOrigin = null, trustProxy = false, limit = 30, now = Date.now, log = console.log }) {
  const allowed = createLimiter(limit, now);
  let revocations = { at: -Infinity, document: '' };

  const routes = {
    'GET /healthz': () => [200, { status: 'ok' }],

    'GET /v1/revocations': () => {
      if (now() - revocations.at >= REVOCATION_CACHE_MS) {
        revocations = { at: now(), document: createRevocations(store.revokedIds(now()), key, now()) };
      }
      return [200, revocations.document, { 'Cache-Control': 'public, max-age=300' }];
    },

    /** L'authentification est la signature du prestataire, vérifiée sur les octets reçus. */
    'POST /v1/payments': async (request) => {
      const body = await readBody(request);
      if (!provider.verify(body, request.headers[provider.SIGNATURE_HEADER], webhookSecret, now())) throw new HttpError(401, 'bad_signature');
      const event = provider.read(parseJson(body));
      if (event.kind === 'ignored') return [200, { status: 'ignored' }];
      if (typeof event.orderId !== 'string' || !event.orderId) throw new HttpError(422, 'missing_order');
      if (event.kind === 'cancelled') {
        store.cancelOrder(event.orderId, event.reason, now());
        revocations.at = -Infinity;
        log(`commande ${event.orderId} annulée (${event.reason})`);
        return [200, { status: 'revoked' }];
      }
      // Un paiement inconnu est refusé et journalisé, jamais transformé en licence.
      if (!Object.hasOwn(products, event.priceId ?? '')) {
        log(`commande ${event.orderId} : produit inconnu, à traiter à la main`);
        throw new HttpError(422, 'unknown_product');
      }
      if (!CLAIM.test(event.claim ?? '')) {
        log(`commande ${event.orderId} : code de retrait absent, à traiter à la main`);
        throw new HttpError(422, 'missing_claim');
      }
      const status = store.fulfil(event.orderId, event.claim, products[event.priceId], key, now());
      log(`commande ${event.orderId} : ${status}`);
      return [200, { status }];
    },

    /** Le code de retrait, tiré au hasard par la page de paiement, prouve que le demandeur est l'acheteur. */
    'POST /v1/claim': async (request) => {
      const { claim } = parseJson(await readBody(request)) ?? {};
      const found = typeof claim === 'string' && CLAIM.test(claim) ? store.findByClaim(claim) : undefined;
      if (!found) throw new HttpError(404, 'not_found_or_not_paid');
      if (found.revoked_at) throw new HttpError(410, 'revoked');
      return [200, { id: found.id, licence: found.document }];
    },
  };

  const server = createServer(async (request, response) => {
    const path = request.url.split('?')[0];
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    let status = 500;
    let body = { error: 'internal' };
    try {
      const forwarded = trustProxy ? request.headers['x-forwarded-for']?.split(',').at(-1).trim() : undefined;
      // Les avis de paiement sont signés : les limiter ferait perdre des commandes.
      if (path !== '/v1/payments' && !allowed(forwarded ?? request.socket.remoteAddress)) throw new HttpError(429, 'too_many_requests');
      if (path === '/v1/claim' && allowedOrigin && request.headers.origin === allowedOrigin) {
        Object.assign(headers, { 'Access-Control-Allow-Origin': allowedOrigin, Vary: 'Origin' });
      }
      if (request.method === 'OPTIONS' && headers['Access-Control-Allow-Origin']) {
        Object.assign(headers, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' });
        [status, body] = [204, ''];
      } else {
        const route = routes[`${request.method} ${path}`];
        if (!route) throw new HttpError(404, 'not_found');
        const [routeStatus, routeBody, extra] = await route(request);
        [status, body] = [routeStatus, routeBody];
        Object.assign(headers, extra);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        [status, body] = [error.status, { error: error.message }];
      } else {
        // Le détail reste dans le journal du serveur.
        log(`erreur interne sur ${request.method} ${path} : ${error?.message}`);
      }
    }
    if (response.destroyed) return;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    response.writeHead(status, { ...headers, 'Content-Type': `${typeof body === 'string' ? 'text/plain' : 'application/json'}; charset=utf-8` });
    response.end(text);
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}
