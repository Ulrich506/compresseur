/**
 * Avis de paiement Paddle Billing. Un autre prestataire s'ajoute en écrivant un
 * module qui exporte `verify` et `read` avec les mêmes résultats.
 * https://developer.paddle.com/webhooks/signature-verification
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'paddle-signature';
/** Paddle conseille 5 s ; une minute tolère une horloge imparfaite, et un avis rejoué est sans effet. */
const TOLERANCE_SECONDS = 60;

export function verify(rawBody, header, secret, now = Date.now()) {
  const parts = String(header ?? '').split(';').map((part) => part.split('='));
  const ts = parts.find(([name]) => name === 'ts')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${ts}:`).update(rawBody).digest();
  // Pendant le renouvellement du secret, plusieurs signatures peuvent être présentes.
  return parts
    .filter(([name, value]) => name === 'h1' && /^[0-9a-f]{64}$/.test(value ?? ''))
    .some(([, value]) => timingSafeEqual(Buffer.from(value, 'hex'), expected));
}

/** Traduit l'avis en { kind: 'paid' | 'cancelled' | 'ignored', … }. */
export function read(event) {
  const data = event?.data;
  if (event?.event_type === 'transaction.completed' && data?.status === 'completed') {
    const items = Array.isArray(data.items) ? data.items : [];
    return {
      kind: 'paid',
      orderId: data.id,
      priceId: items.length === 1 && items[0]?.quantity === 1 ? items[0]?.price?.id : undefined,
      claim: data.custom_data?.claim,
    };
  }
  // Un remboursement en attente ne révoque rien ; un remboursement partiel non plus.
  if (/^adjustment\.(created|updated)$/.test(event?.event_type) && data?.status === 'approved') {
    if (data.action === 'chargeback' || (data.action === 'refund' && data.type === 'full')) {
      return { kind: 'cancelled', orderId: data.transaction_id, reason: data.action };
    }
  }
  return { kind: 'ignored' };
}
