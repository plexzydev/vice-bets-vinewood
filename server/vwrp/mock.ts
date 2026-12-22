import type { SqlDriver } from '../db/driver.js';
import { hashPassword, verifyPassword, dummyVerify } from '../security/password.js';
import type { ChargeResult, VwrpIdentity, VwrpProvider } from './types.js';
import { clock } from '../clock.js';

interface MockRow { username: string; password_hash: string; account_id: string; character_id: string; character_name: string; bank_balance: number }

/**
 * Implementación de prueba. Las cuentas salen de MOCK_ACCOUNTS en .env con el formato
 * usuario:hashScrypt:nombreDelPersonaje:saldoInicialDelBanco (separadas por ";").
 * No se puede usar en producción (config.ts lo impide).
 */
export class MockVwrp implements VwrpProvider {
  readonly loginMode = 'password' as const;
  constructor(private db: SqlDriver) {}

  static async seed(db: SqlDriver, spec: string) {
    let i = 0;
    for (const entry of spec.split(';').map((s) => s.trim()).filter(Boolean)) {
      i++;
      const [username, hash, name, bank] = entry.split('|');
      if (!username || !hash) continue;
      const passwordHash = hash.startsWith('scrypt$') ? hash : await hashPassword(hash);
      await db.run(
        `INSERT INTO mock_accounts (username, password_hash, account_id, character_id, character_name, bank_balance) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (username) DO UPDATE SET password_hash = excluded.password_hash`,
        [username, passwordHash, `mock-${i}`, `pj-${i}`, name || username, Number(bank) || 250_000],
      );
    }
  }

  async loginWithPassword(username: string, password: string): Promise<VwrpIdentity | null> {
    const r = await this.db.get<MockRow>('SELECT * FROM mock_accounts WHERE username = ?', [username]);
    if (!r) {
      await dummyVerify(password);
      return null;
    }
    if (!(await verifyPassword(password, r.password_hash))) return null;
    return { accountId: r.account_id, username: r.username, characters: [{ id: r.character_id, name: r.character_name }] };
  }

  async characterBalance(accountId: string): Promise<number> {
    const r = await this.db.get<{ bank_balance: number }>('SELECT bank_balance FROM mock_accounts WHERE account_id = ?', [accountId]);
    return r?.bank_balance ?? 0;
  }

  async charge(accountId: string, _c: string, amount: number, key: string): Promise<ChargeResult> {
    return this.db.transaction(async (tx) => {
      const seen = await tx.get('SELECT 1 FROM mock_ops WHERE idempotency_key = ?', [key]);
      if (seen) return { status: 'completed', providerRef: `mock:${key}` };
      const r = await tx.run('UPDATE mock_accounts SET bank_balance = bank_balance - ? WHERE account_id = ? AND bank_balance >= ?', [amount, accountId, amount]);
      if (r.changes !== 1) return { status: 'failed', providerRef: `mock:${key}` };
      await tx.run('INSERT INTO mock_ops (idempotency_key, username, amount, created_at) VALUES (?, ?, ?, ?)', [key, accountId, -amount, clock.now()]);
      return { status: 'completed', providerRef: `mock:${key}` };
    });
  }

  async chargeStatus(ref: string): Promise<ChargeResult> {
    const key = ref.replace(/^mock:/, '');
    const seen = await this.db.get('SELECT 1 FROM mock_ops WHERE idempotency_key = ?', [key]);
    return { status: seen ? 'completed' : 'failed', providerRef: ref };
  }

  async payout(accountId: string, _c: string, amount: number, key: string) {
    return this.db.transaction(async (tx) => {
      const seen = await tx.get('SELECT 1 FROM mock_ops WHERE idempotency_key = ?', [key]);
      if (!seen) {
        await tx.run('UPDATE mock_accounts SET bank_balance = bank_balance + ? WHERE account_id = ?', [amount, accountId]);
        await tx.run('INSERT INTO mock_ops (idempotency_key, username, amount, created_at) VALUES (?, ?, ?, ?)', [key, accountId, amount, clock.now()]);
      }
      return { status: 'completed' as const, providerRef: `mock:${key}` };
    });
  }
}
