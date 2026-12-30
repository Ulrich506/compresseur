/** Licences émises et paiements traités. Aucune donnée bancaire, aucun nom, aucune adresse. */
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, openSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createLicence } from './documents.mjs';

/** Seule l'empreinte du code de retrait est conservée. */
export const hashClaim = (claim) => createHash('sha256').update(claim).digest('hex');

export class LicenceStore {
  constructor(file) {
    if (file !== ':memory:') {
      closeSync(openSync(file, 'a', 0o600));
      if (process.platform !== 'win32') chmodSync(file, 0o600);
    }
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS licences (
        id TEXT PRIMARY KEY, type TEXT NOT NULL, issued_at TEXT NOT NULL, expires_at TEXT,
        document TEXT NOT NULL, order_id TEXT UNIQUE, claim_hash TEXT UNIQUE, revoked_at TEXT, revoked_reason TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS cancelled_orders (order_id TEXT PRIMARY KEY, reason TEXT NOT NULL) STRICT;
    `);
  }

  save({ id, type, issuedAt, expiresAt, document }, orderId = null, claimHash = null) {
    this.db
      .prepare('INSERT INTO licences (id, type, issued_at, expires_at, document, order_id, claim_hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, type, issuedAt, expiresAt, document, orderId, claimHash);
  }

  /** Une commande payée donne une seule licence, même si l'avis arrive plusieurs fois. */
  fulfil(orderId, claim, offer, key, now) {
    return this.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM licences WHERE order_id = ?').get(orderId)) return 'already_issued';
      if (this.db.prepare('SELECT 1 FROM cancelled_orders WHERE order_id = ?').get(orderId)) return 'cancelled';
      this.save(createLicence(offer, key, now), orderId, hashClaim(claim));
      return 'issued';
    });
  }

  /** Remboursement : vaut aussi si l'avis arrive avant celui du paiement. */
  cancelOrder(orderId, reason, now = Date.now()) {
    this.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO cancelled_orders VALUES (?, ?)').run(orderId, reason);
      this.db
        .prepare('UPDATE licences SET revoked_at = ?, revoked_reason = ? WHERE order_id = ? AND revoked_at IS NULL')
        .run(new Date(now).toISOString(), reason, orderId);
    });
  }

  findByClaim(claim) {
    return this.db.prepare('SELECT id, document, revoked_at FROM licences WHERE claim_hash = ?').get(hashClaim(claim));
  }

  revoke(id, reason, now = Date.now()) {
    const { changes } = this.db
      .prepare('UPDATE licences SET revoked_at = ?, revoked_reason = ? WHERE id = ? AND revoked_at IS NULL')
      .run(new Date(now).toISOString(), reason, id);
    return changes === 1;
  }

  /** Une licence expirée n'a plus besoin de figurer dans la liste publique. */
  revokedIds(now = Date.now()) {
    return this.db
      .prepare('SELECT id FROM licences WHERE revoked_at IS NOT NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY id')
      .all(new Date(now).toISOString())
      .map(({ id }) => id);
  }

  list() {
    return this.db.prepare('SELECT id, type, issued_at, expires_at, order_id, revoked_at, revoked_reason FROM licences ORDER BY issued_at').all();
  }

  close() {
    this.db.close();
  }

  transaction(action) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
