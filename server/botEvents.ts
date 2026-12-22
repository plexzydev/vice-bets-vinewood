import type { SqlDriver } from './db/driver.js';
import { clock } from './clock.js';
import { publicName } from './routes/info.js';

/**
 * Avisos para el bot de Discord. Se guardan en la misma transacción que el cambio que los provoca
 * (si el cambio se deshace, el aviso también) y el bot los lee de a tandas con GET /api/bot/events.
 * La web no se conecta a Discord: así un problema con Discord nunca frena una apuesta ni un retiro.
 */
export type BotEventKind =
  | 'deposit_done' // depósito acreditado → mensaje privado al jugador
  | 'withdraw_done' // retiro pagado → mensaje privado
  | 'transfer_failed' // depósito o retiro rechazado → mensaje privado
  | 'withdraw_manual' // retiro que espera al staff (o congelado por el monto) → canal del staff con botones, y aviso al jugador
  | 'withdraw_closed' // el staff lo aprobó, transfirió o rechazó → se actualiza el mensaje del staff
  | 'support_reply' // el staff respondió un ticket → aviso al jugador (con el texto)
  | 'support_new' // consulta nueva → hilo en el canal de soporte
  | 'support_msg' // mensaje nuevo en una consulta (jugador, staff o nota interna) → se copia en el hilo
  | 'support_status' // consulta cerrada o reabierta → se actualiza el hilo
  | 'big_win' // premio grande → canal público
  | 'vip_changed'; // cambió el nivel VIP → se actualiza el rol en Discord

/** Premio grande: al menos 10x lo apostado y al menos este monto cobrado. */
export const BIG_WIN_MULT = 10;
export const BIG_WIN_MIN_PAYOUT = 10_000;
const KEEP_MS = 7 * 24 * 3600_000;

export async function emitBot(tx: SqlDriver, kind: BotEventKind, userId: number | null, payload: Record<string, unknown> = {}) {
  await tx.run('INSERT INTO bot_events (kind, user_id, payload, created_at) VALUES (?, ?, ?, ?)', [kind, userId, JSON.stringify(payload), clock.now()]);
}

/**
 * Avisa un premio grande si corresponde. Mismo nombre que en las apuestas en vivo de la web:
 * nombre e inicial del apellido, o "Un jugador" si eligió ocultar su nombre.
 */
export async function maybeBigWin(tx: SqlDriver, userId: number, game: string, amount: number, payout: number) {
  if (amount <= 0 || payout < BIG_WIN_MIN_PAYOUT || payout < amount * BIG_WIN_MULT) return;
  const u = await tx.get<{ display_name: string; hide_name: number | null }>(
    'SELECT u.display_name, p.hide_name FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?', [userId],
  );
  if (!u) return;
  await emitBot(tx, 'big_win', userId, { game, amount, payout, name: u.hide_name === 1 ? 'Un jugador' : publicName(u.display_name) });
}

export async function pruneBotEvents(db: SqlDriver) {
  await db.run('DELETE FROM bot_events WHERE created_at < ?', [clock.now() - KEEP_MS]);
}
