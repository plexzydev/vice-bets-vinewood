import type { SqlDriver } from './db/driver.js';
import { Errors } from './errors.js';
import { clock } from './clock.js';

export type LedgerKind = 'deposit' | 'withdraw' | 'withdraw_refund' | 'bet' | 'win' | 'adjust' | 'shop';
export type BonusKind = 'link_bonus' | 'bet' | 'adjust';

function assertAmount(amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('monto_invalido_interno');
}

/**
 * Descuenta saldo. La condición `balance >= ?` va en el mismo UPDATE: si dos pedidos llegan a la vez,
 * la base de datos aplica uno y el otro no encuentra saldo. Nunca se lee y después se escribe a ciegas.
 * Tiene que llamarse dentro de una transacción (tx) junto con el registro de la apuesta.
 *
 * Saldo de bono: solo las apuestas lo usan, y lo usan primero. Retiros, tienda y ajustes descuentan
 * únicamente el saldo normal, así el bono nunca sale del casino. Lo que se cobra va siempre al saldo normal.
 * Devuelve el saldo normal que queda.
 */
export async function debit(tx: SqlDriver, userId: number, amount: number, kind: LedgerKind, ref: string): Promise<number> {
  assertAmount(amount);
  const now = clock.now();
  if (kind === 'bet') {
    const w = await tx.get<{ bonus: number }>('SELECT bonus FROM wallets WHERE user_id = ?', [userId]);
    const fromBonus = Math.min(w?.bonus ?? 0, amount);
    const fromCash = amount - fromBonus;
    // Las dos condiciones van en el UPDATE: si algo cambió entre la lectura y la escritura, no se aplica.
    const row = await tx.get<{ balance: number; bonus: number }>(
      'UPDATE wallets SET bonus = bonus - ?, balance = balance - ?, updated_at = ? WHERE user_id = ? AND bonus >= ? AND balance >= ? RETURNING balance, bonus',
      [fromBonus, fromCash, now, userId, fromBonus, fromCash],
    );
    if (!row) throw Errors.insufficient();
    if (fromCash > 0) await tx.run('INSERT INTO ledger (user_id, kind, amount, balance_after, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, kind, -fromCash, row.balance, ref, now]);
    if (fromBonus > 0) await tx.run('INSERT INTO bonus_ledger (user_id, kind, amount, bonus_after, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, 'bet', -fromBonus, row.bonus, ref, now]);
    return row.balance;
  }
  const row = await tx.get<{ balance: number }>(
    'UPDATE wallets SET balance = balance - ?, updated_at = ? WHERE user_id = ? AND balance >= ? RETURNING balance',
    [amount, now, userId, amount],
  );
  if (!row) throw Errors.insufficient();
  await tx.run('INSERT INTO ledger (user_id, kind, amount, balance_after, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, kind, -amount, row.balance, ref, now]);
  return row.balance;
}

export async function credit(tx: SqlDriver, userId: number, amount: number, kind: LedgerKind, ref: string): Promise<number> {
  if (amount === 0) return getBalance(tx, userId);
  assertAmount(amount);
  const now = clock.now();
  const row = await tx.get<{ balance: number }>('UPDATE wallets SET balance = balance + ?, updated_at = ? WHERE user_id = ? RETURNING balance', [amount, now, userId]);
  if (!row) throw new Error('billetera_inexistente');
  await tx.run('INSERT INTO ledger (user_id, kind, amount, balance_after, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, kind, amount, row.balance, ref, now]);
  return row.balance;
}

/** Suma saldo de bono (solo para apostar). Devuelve el bono que queda. */
export async function creditBonus(tx: SqlDriver, userId: number, amount: number, kind: BonusKind, ref: string): Promise<number> {
  assertAmount(amount);
  const now = clock.now();
  const row = await tx.get<{ bonus: number }>('UPDATE wallets SET bonus = bonus + ?, updated_at = ? WHERE user_id = ? RETURNING bonus', [amount, now, userId]);
  if (!row) throw new Error('billetera_inexistente');
  await tx.run('INSERT INTO bonus_ledger (user_id, kind, amount, bonus_after, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, kind, amount, row.bonus, ref, now]);
  return row.bonus;
}

export async function getBalance(db: SqlDriver, userId: number): Promise<number> {
  const r = await db.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = ?', [userId]);
  return r?.balance ?? 0;
}

/**
 * Parte del saldo que es dinero depositado y todavía está (es lo único que sirve para comprar pases VIP).
 * Se recorre el libro de movimientos en orden: lo que se pierde o se retira sale primero de las ganancias,
 * así que lo depositado baja solo cuando el saldo queda por debajo. Ganancias, bono y ajustes del staff no suman.
 */
export async function depositedLeft(db: SqlDriver, userId: number): Promise<number> {
  const rows = await db.all<{ kind: LedgerKind; amount: number; balance_after: number; ref: string }>(
    'SELECT kind, amount, balance_after, ref FROM ledger WHERE user_id = ? ORDER BY id', [userId],
  );
  let left = 0;
  const taken = new Map<string, number>(); // lo depositado que se llevó cada retiro, por si se devuelve
  for (const r of rows) {
    const before = left;
    if (r.kind === 'deposit' || r.kind === 'shop') left += r.amount; // en la tienda, amount es negativo
    else if (r.kind === 'withdraw_refund') left += taken.get(r.ref) ?? 0;
    left = Math.max(0, Math.min(left, r.balance_after));
    if (r.kind === 'withdraw') taken.set(r.ref, before - left);
  }
  return left;
}

export async function getBonus(db: SqlDriver, userId: number): Promise<number> {
  const r = await db.get<{ bonus: number }>('SELECT bonus FROM wallets WHERE user_id = ?', [userId]);
  return r?.bonus ?? 0;
}
