import { randomUUID } from 'node:crypto';
import type { SqlDriver } from './db/driver.js';
import type { Config } from './config.js';
import type { VwrpProvider } from './vwrp/types.js';
import { clock } from './clock.js';
import { credit, debit } from './wallet.js';
import { emitBot } from './botEvents.js';
import { Errors } from './errors.js';
import { audit } from './settings.js';
import { notOwnAccount } from './guards.js';
import { createSystemTicket, ticketNote } from './support.js';
import { WITHDRAW_REVIEW_DAYS, WITHDRAW_REVIEW_OVER } from '../shared/withdrawals.js';

/**
 * Retiros.
 *
 * 1. Al pedirlo, el monto sale del saldo y queda retenido.
 * 2. Si el retiro, o la suma de los retiros de la cuenta de VW-RP en los últimos días, pasa el límite, se congela
 *    (review = 1): se abre una consulta de soporte sola y no se pueden pedir más retiros hasta que el staff lo resuelva.
 * 3. El staff lo aprueba o lo rechaza. Al rechazarlo, el saldo vuelve.
 * 4. Aprobado, se paga con provider.payout. Mientras VW-RP no tenga pagos de la app al jugador, payout contesta
 *    "manual": el staff transfiere desde Fleeca y confirma la transferencia.
 *
 * provider_ref en un retiro pendiente: 'manual' = espera al staff · NULL o 'paying' = hay que (volver a) pedirle el pago a VW-RP.
 * test = 1: retiro de prueba para ver las alertas. Nunca toca un saldo, ni llama a VW-RP, ni cuenta para el límite.
 */
export interface TransferRow {
  id: number; user_id: number; kind: 'deposit' | 'withdraw'; amount: number; status: string; idempotency_key: string;
  provider_ref: string | null; approval_url: string | null; created_at: number; updated_at: number;
  fleeca: string | null; review: number; approved_by: number | null; approved_at: number | null; ticket_id: number | null; test: number;
}
interface Player { id: number; accountId: string; characterId: string; displayName: string }
type Via = 'web' | 'discord';

const money = (n: number) => `$${n.toLocaleString('es-AR')}`;

/** Consulta (o true) que tiene congelados los retiros de una cuenta, o null si no hay ninguno en revisión. */
export async function frozenFor(db: SqlDriver, accountId: string): Promise<{ ticketId: number | null; amount: number } | null> {
  const r = await db.get<{ n: number; amount: number; ticket_id: number | null }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(t.amount), 0) AS amount, MAX(t.ticket_id) AS ticket_id FROM transfers t JOIN users u ON u.id = t.user_id
     WHERE u.account_id = ? AND t.kind = 'withdraw' AND t.status = 'pending' AND t.review = 1 AND t.approved_by IS NULL AND t.test = 0`, [accountId],
  );
  return r && r.n > 0 ? { ticketId: r.ticket_id, amount: r.amount } : null;
}

/**
 * Lo que la cuenta ya retiró (o tiene pedido) y cuenta para el límite: últimos días, sin los rechazados,
 * a partir del último retiro que el staff revisó y aprobó.
 */
async function recentTotal(tx: SqlDriver, accountId: string): Promise<number> {
  const r = await tx.get<{ total: number }>(
    `SELECT COALESCE(SUM(t.amount), 0) AS total FROM transfers t JOIN users u ON u.id = t.user_id
     WHERE u.account_id = ? AND t.kind = 'withdraw' AND t.status <> 'failed' AND t.test = 0 AND t.created_at > ?
       AND t.id > COALESCE((SELECT MAX(r.id) FROM transfers r JOIN users ru ON ru.id = r.user_id
                            WHERE ru.account_id = ? AND r.kind = 'withdraw' AND r.review = 1 AND r.approved_by IS NOT NULL AND r.status <> 'failed' AND r.test = 0), 0)`,
    [accountId, clock.now() - WITHDRAW_REVIEW_DAYS * 86_400_000, accountId],
  );
  return r!.total;
}

/** Guarda el retiro y, si hay que revisarlo, congela también los que estaban esperando y abre la consulta. */
async function insertWithdraw(tx: SqlDriver, u: Player, amount: number, o: { fleeca: string | null; review: { total: number; freezeIds: number[] } | null; test: boolean }) {
  const now = clock.now();
  // En revisión o de prueba no se le pide nada a VW-RP: espera al staff.
  const wait = o.review !== null || o.test;
  const ins = await tx.run(
    `INSERT INTO transfers (user_id, kind, amount, status, idempotency_key, provider_ref, fleeca, review, test, created_at, updated_at)
     VALUES (?, 'withdraw', ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`,
    [u.id, amount, randomUUID(), wait ? 'manual' : null, o.fleeca, o.review ? 1 : 0, o.test ? 1 : 0, now, now],
  );
  const id = ins.lastId;
  if (!o.test) await debit(tx, u.id, amount, 'withdraw', `transfer:${id}`);
  let ticketId: number | null = null;
  if (o.review) {
    const several = o.review.total > amount;
    const list = [...o.review.freezeIds, id].map((x) => `#${x}`).join(', ');
    ticketId = await createSystemTicket(tx, u.id, `${o.test ? 'PRUEBA · ' : ''}Retiro #${id} en revisión`, [
      ...(o.test ? ['Esto es una prueba de las alertas: no hay dinero de verdad en juego.', ''] : []),
      several
        ? `Pediste un retiro de ${money(amount)} (#${id}). Con los otros retiros de los últimos ${WITHDRAW_REVIEW_DAYS} días suma ${money(o.review.total)}.`
        : `Pediste un retiro de ${money(amount)} (#${id}).`,
      `Los retiros que superan ${money(WITHDRAW_REVIEW_OVER)}, solos o sumados, necesitan la aprobación del staff. Retiros congelados: ${list}.`,
      'Hasta que se resuelva no podés pedir otros retiros. Tu dinero está guardado: si se rechaza, vuelve a tu saldo.',
      'El staff te va a escribir por acá. Si querés aclarar algo, contestá en esta consulta.',
    ].join('\n'));
    for (const x of [...o.review.freezeIds, id]) await tx.run('UPDATE transfers SET review = 1, ticket_id = ? WHERE id = ?', [ticketId, x]);
  }
  if (wait) await emitWaiting(tx, id, o.review ? { total: o.review.total, frozenIds: [...o.review.freezeIds, id] } : {});
  return { id, ticketId };
}

/** Aviso al canal del staff (con los botones) y al jugador. */
async function emitWaiting(tx: SqlDriver, id: number, extra: Record<string, unknown> = {}) {
  const t = await tx.get<TransferRow & { display_name: string; character_id: string }>('SELECT t.*, u.display_name, u.character_id FROM transfers t JOIN users u ON u.id = t.user_id WHERE t.id = ?', [id]);
  if (t) await emitBot(tx, 'withdraw_manual', t.user_id, { ...staffItem(t), ...extra });
}

/** Lo que ve el staff de un retiro (panel, canal de Discord). */
export function staffItem(t: TransferRow & { display_name: string; character_id: string }) {
  return {
    transferId: t.id, amount: t.amount, player: t.display_name, characterId: t.character_id, fleeca: t.fleeca,
    review: t.review === 1, approved: t.approved_by !== null, ticketId: t.ticket_id, test: t.test === 1, concept: concept(t.id),
  };
}
const concept = (id: number) => `Retiro de Vices Bets (#${id})`;

/** El jugador pide un retiro. */
export async function requestWithdraw(db: SqlDriver, provider: VwrpProvider, u: Player, amount: number, fleeca: string | null): Promise<number> {
  const { id, review } = await db.transaction(async (tx) => {
    const frozen = await frozenFor(tx, u.accountId);
    if (frozen) throw Errors.conflict('retiros_congelados', `Tenés un retiro en revisión: hasta que el staff lo resuelva no podés pedir otro.${frozen.ticketId ? ` Podés escribirle en la consulta #${frozen.ticketId}.` : ''}`);
    const total = (await recentTotal(tx, u.accountId)) + amount;
    const over = total > WITHDRAW_REVIEW_OVER;
    // Si se pasa sumando, también se congelan los que todavía no se aprobaron.
    const waiting = over ? await tx.all<{ id: number }>(
      `SELECT t.id FROM transfers t JOIN users x ON x.id = t.user_id
       WHERE x.account_id = ? AND t.kind = 'withdraw' AND t.status = 'pending' AND t.provider_ref = 'manual' AND t.approved_by IS NULL AND t.test = 0 ORDER BY t.id`, [u.accountId],
    ) : [];
    const r = await insertWithdraw(tx, u, amount, { fleeca, review: over ? { total, freezeIds: waiting.map((w) => w.id) } : null, test: false });
    return { id: r.id, review: over };
  });
  // Sin respuesta puede haberse pagado: queda pendiente y se reintenta con la misma clave. Nunca se devuelve a ciegas.
  if (!review) await runPayout(db, provider, id).catch(() => undefined);
  return id;
}

/** Le pide a VW-RP que pague (idempotente por clave). Nunca paga uno que esté esperando al staff ni uno de prueba. */
export async function runPayout(db: SqlDriver, provider: VwrpProvider, id: number): Promise<void> {
  const t = await db.get<TransferRow & { account_id: string; character_id: string }>(
    `SELECT t.*, u.account_id, u.character_id FROM transfers t JOIN users u ON u.id = t.user_id
     WHERE t.id = ? AND t.kind = 'withdraw' AND t.status = 'pending' AND t.test = 0
       AND (t.provider_ref IS NULL OR t.provider_ref <> 'manual') AND (t.review = 0 OR t.approved_by IS NOT NULL)`, [id],
  );
  if (!t) return;
  const r = await provider.payout(t.account_id, t.character_id, t.amount, t.idempotency_key, concept(t.id));
  if (r.status === 'completed') {
    await db.transaction(async (tx) => {
      const ok = await tx.get("UPDATE transfers SET status = 'completed', provider_ref = ?, updated_at = ? WHERE id = ? AND status = 'pending' RETURNING id", [r.providerRef, clock.now(), id]);
      if (!ok) return;
      await emitBot(tx, 'withdraw_done', t.user_id, { transferId: id, amount: t.amount });
      if (t.approved_by !== null) await emitBot(tx, 'withdraw_closed', t.user_id, { transferId: id, status: 'paid', actor: 'VW-RP', amount: t.amount, via: 'web' });
    });
  } else if (r.status === 'manual') {
    await db.transaction(async (tx) => {
      const ok = await tx.get<{ approved_by: number | null }>(
        "UPDATE transfers SET provider_ref = 'manual', updated_at = ? WHERE id = ? AND status = 'pending' AND (provider_ref IS NULL OR provider_ref <> 'manual') RETURNING approved_by", [clock.now(), id],
      );
      if (ok && ok.approved_by === null) await emitWaiting(tx, id);
    });
  } else await failTransfer(db, id, 'rechazado');
}

/** Depósito o retiro que VW-RP rechazó. En un retiro, el saldo vuelve al casino. */
export async function failTransfer(db: SqlDriver, id: number, error: string) {
  await db.transaction(async (tx) => {
    const t = await tx.get<TransferRow>("UPDATE transfers SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND test = 0 RETURNING *", [error, clock.now(), id]);
    if (!t) return;
    if (t.kind === 'withdraw') await credit(tx, t.user_id, t.amount, 'withdraw_refund', `transfer:${t.id}`);
    await emitBot(tx, 'transfer_failed', t.user_id, { transferId: t.id, kind: t.kind, amount: t.amount });
  });
}

export type WithdrawAction = 'approve' | 'paid' | 'reject';

/**
 * El staff resuelve un retiro, desde la web o desde Discord. Cada paso es un UPDATE con su condición, así que dos
 * administradores a la vez no pueden aprobarlo, pagarlo ni devolverlo dos veces.
 * - approve: lo aprueba y lo paga con VW-RP; si hay que transferirlo a mano, queda esperando la transferencia.
 * - paid: el staff ya transfirió (solo si estaba aprobado).
 * - reject: no se paga y el saldo vuelve.
 * Devuelve el estado que quedó: 'transfer' (falta transferir), 'paying' (VW-RP no contestó), 'completed' o 'failed'.
 */
export async function resolveWithdraw(
  db: SqlDriver, cfg: Config, provider: VwrpProvider, actor: { id: number; accountId: string; name: string }, id: number, action: WithdrawAction, note: string | null, via: Via,
): Promise<{ state: 'transfer' | 'paying' | 'completed' | 'failed'; item: ReturnType<typeof staffItem> }> {
  const now = clock.now();
  await db.transaction(async (tx) => {
    const t = await tx.get<TransferRow>("SELECT * FROM transfers WHERE id = ? AND kind = 'withdraw'", [id]);
    if (!t) throw Errors.notFound();
    // Los de prueba no mueven dinero: cada admin puede resolver los suyos.
    if (t.test === 0) await notOwnAccount(tx, cfg, actor.accountId, 'SELECT u.account_id FROM transfers t JOIN users u ON u.id = t.user_id WHERE t.id = ?', id);
    if (t.status !== 'pending') throw Errors.conflict('ya_resuelto', 'Ese retiro ya está resuelto.');
    const before = { status: t.status, approved: t.approved_by !== null };
    const info = { amount: t.amount, user: t.user_id, via, ...(note ? { note } : {}), ...(t.test ? { prueba: true } : {}) };
    const prefix = t.test ? 'retiro.prueba.' : 'retiro.';

    if (action === 'approve') {
      const ok = await tx.get("UPDATE transfers SET approved_by = ?, approved_at = ?, provider_ref = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND provider_ref = 'manual' AND approved_by IS NULL RETURNING id", [actor.id, now, t.test ? 'manual' : 'paying', now, id]);
      if (!ok) {
        const by = t.approved_by ? await tx.get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', [t.approved_by]) : null;
        // Aprobado pero sin respuesta de VW-RP: volver a tocar Aprobar reintenta con la misma clave.
        if (t.approved_by !== null && t.provider_ref === 'paying') return;
        throw Errors.conflict('ya_aprobado', by ? `Ya lo aprobó ${by.display_name}.` : 'Ese retiro todavía se está procesando.');
      }
      await audit(tx, actor.id, `${prefix}aprobado`, `transfer:${id}`, before, { approved: true, ...info });
      await emitBot(tx, 'withdraw_closed', t.user_id, { transferId: id, status: 'approved', actorId: actor.id, actor: actor.name, amount: t.amount, test: t.test === 1, via });
      await noteTicket(tx, t, actor, `Retiro #${id} de ${money(t.amount)} aprobado por ${actor.name}.`, via);
      return;
    }
    if (action === 'paid') {
      const ok = await tx.get("UPDATE transfers SET status = 'completed', updated_at = ? WHERE id = ? AND status = 'pending' AND provider_ref = 'manual' AND approved_by IS NOT NULL RETURNING id", [now, id]);
      if (!ok) throw Errors.conflict('falta_aprobar', 'Primero hay que aprobar el retiro.');
      await audit(tx, actor.id, `${prefix}pagado`, `transfer:${id}`, before, { status: 'completed', ...info });
      await emitBot(tx, 'withdraw_done', t.user_id, { transferId: id, amount: t.amount, test: t.test === 1 });
    } else {
      const ok = await tx.get("UPDATE transfers SET status = 'failed', error = 'rechazado_por_staff', updated_at = ? WHERE id = ? AND status = 'pending' AND provider_ref = 'manual' RETURNING id", [now, id]);
      if (!ok) throw Errors.conflict('en_proceso', 'El pago de este retiro ya se le pidió a VW-RP: no se puede rechazar.');
      if (t.test === 0) await credit(tx, t.user_id, t.amount, 'withdraw_refund', `transfer:${id}`);
      await audit(tx, actor.id, `${prefix}rechazado`, `transfer:${id}`, before, { status: 'failed', refunded: t.test ? 0 : t.amount, ...info });
      await emitBot(tx, 'transfer_failed', t.user_id, { transferId: id, kind: 'withdraw', amount: t.amount, byStaff: true, note, test: t.test === 1 });
    }
    await emitBot(tx, 'withdraw_closed', t.user_id, { transferId: id, status: action, actorId: actor.id, actor: actor.name, amount: t.amount, test: t.test === 1, via });
    await noteTicket(tx, t, actor, `Retiro #${id} de ${money(t.amount)} ${action === 'paid' ? `transferido por ${actor.name}` : `rechazado por ${actor.name}${note ? `: ${note}` : ''}`}.`, via);
  });
  if (action === 'approve') await runPayout(db, provider, id).catch(() => undefined);
  const t = (await db.get<TransferRow & { display_name: string; character_id: string }>('SELECT t.*, u.display_name, u.character_id FROM transfers t JOIN users u ON u.id = t.user_id WHERE t.id = ?', [id]))!;
  return { state: t.status === 'completed' ? 'completed' : t.status === 'failed' ? 'failed' : t.provider_ref === 'manual' ? 'transfer' : 'paying', item: staffItem(t) };
}

/** Deja asentado en la consulta (nota interna) lo que se hizo con el retiro. */
async function noteTicket(tx: SqlDriver, t: TransferRow, actor: { id: number; name: string }, text: string, via: Via) {
  if (t.ticket_id) await ticketNote(tx, t.ticket_id, actor, text, via);
}

/** Retiros que esperan al staff: para aprobar, o aprobados y sin terminar. */
export async function pendingForStaff(db: SqlDriver, limit = 200) {
  return db.all<TransferRow & { display_name: string; username: string; account_id: string; character_id: string; approver: string | null }>(
    `SELECT t.*, u.display_name, u.username, u.account_id, u.character_id, a.display_name AS approver
       FROM transfers t JOIN users u ON u.id = t.user_id LEFT JOIN users a ON a.id = t.approved_by
      WHERE t.kind = 'withdraw' AND t.status = 'pending' AND (t.provider_ref = 'manual' OR t.approved_by IS NOT NULL) ORDER BY t.id LIMIT ?`, [limit],
  );
}

/**
 * Movimientos de prueba para ver las alertas (Discord y web) sin mover dinero: quedan a nombre del admin que los pide.
 * Un depósito acreditado, un retiro común, uno que pasa el límite y tres en partes que lo pasan sumados.
 */
export async function createTestWithdrawals(db: SqlDriver, u: Player): Promise<{ withdrawals: number[]; tickets: number[] }> {
  return db.transaction(async (tx) => {
    const open = await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM transfers WHERE user_id = ? AND test = 1 AND status = ?', [u.id, 'pending']);
    if (open!.n > 0) throw Errors.conflict('pruebas_pendientes', `Todavía hay ${open!.n} retiros de prueba sin resolver. Aprobalos o rechazalos antes de crear otros.`);
    const fleeca = '0000000000';
    await emitBot(tx, 'deposit_done', u.id, { amount: 25_000, test: true });
    const a = await insertWithdraw(tx, u, 50_000, { fleeca, review: null, test: true });
    const b = await insertWithdraw(tx, u, WITHDRAW_REVIEW_OVER + 50_000, { fleeca, review: { total: WITHDRAW_REVIEW_OVER + 50_000, freezeIds: [] }, test: true });
    const part = 90_000;
    const c1 = await insertWithdraw(tx, u, part, { fleeca, review: null, test: true });
    const c2 = await insertWithdraw(tx, u, part, { fleeca, review: null, test: true });
    const c3 = await insertWithdraw(tx, u, part, { fleeca, review: { total: part * 3, freezeIds: [c1.id, c2.id] }, test: true });
    const withdrawals = [a, b, c1, c2, c3].map((x) => x.id);
    await audit(tx, u.id, 'retiro.prueba.crear', `user:${u.id}`, null, { withdrawals });
    return { withdrawals, tickets: [b.ticketId!, c3.ticketId!] };
  });
}
