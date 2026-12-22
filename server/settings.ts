import type { SqlDriver } from './db/driver.js';
import { DEFAULT_RTP, GAME_IDS, type GameId, type GameSettings } from '../shared/catalog.js';
import { clock } from './clock.js';

export const DEFAULT_LIMITS = { minBet: 100, maxBet: 1_000_000, maxPayout: 50_000_000 };
/** Tope absoluto: con esto los cálculos de pagos nunca pasan de 2^53. */
export const HARD_MAX_BET = 100_000_000;
export const HARD_MAX_PAYOUT = 10_000_000_000;

interface Row { game: string; enabled: number; min_bet: number; max_bet: number; max_payout: number; min_vip?: number }

const toSettings = (r: Row): GameSettings => ({
  game: r.game as GameId, enabled: r.enabled === 1, minVip: r.min_vip ?? 0, rtpBps: DEFAULT_RTP[r.game as GameId], minBet: r.min_bet, maxBet: r.max_bet, maxPayout: r.max_payout,
});

export async function seedSettings(db: SqlDriver) {
  // Un juego nuevo toma los límites que el staff ya usa en los demás (los más repetidos); si no hay ninguno, los de fábrica.
  const used = await db.get<{ min_bet: number; max_bet: number; max_payout: number }>(
    'SELECT min_bet, max_bet, max_payout FROM game_settings GROUP BY min_bet, max_bet, max_payout ORDER BY COUNT(*) DESC, MAX(updated_at) DESC LIMIT 1',
  );
  const lim = used ? { minBet: used.min_bet, maxBet: used.max_bet, maxPayout: used.max_payout } : DEFAULT_LIMITS;
  for (const g of GAME_IDS) {
    await db.run(
      'INSERT INTO game_settings (game, enabled, min_bet, max_bet, max_payout, updated_at) VALUES (?, 1, ?, ?, ?, ?) ON CONFLICT (game) DO NOTHING',
      [g, lim.minBet, lim.maxBet, lim.maxPayout, clock.now()],
    );
  }
}

export async function getSettings(db: SqlDriver, game: GameId): Promise<GameSettings> {
  const r = await db.get<Row>('SELECT * FROM game_settings WHERE game = ?', [game]);
  if (!r) throw new Error('juego_sin_configuracion');
  return toSettings(r);
}

export async function allSettings(db: SqlDriver): Promise<GameSettings[]> {
  const rows = await db.all<Row>('SELECT * FROM game_settings');
  return GAME_IDS.map((g) => toSettings(rows.find((r) => r.game === g)!));
}

export async function writeSettings(tx: SqlDriver, s: GameSettings, actorId: number) {
  await tx.run('UPDATE game_settings SET enabled = ?, min_vip = ?, min_bet = ?, max_bet = ?, max_payout = ?, updated_at = ?, updated_by = ? WHERE game = ?', [
    s.enabled ? 1 : 0, s.minVip, s.minBet, s.maxBet, s.maxPayout, clock.now(), actorId, s.game,
  ]);
}

/** Registro de auditoría. No guarda la IP (reglas de VW-RP); el parámetro queda por compatibilidad. */
export async function audit(tx: SqlDriver, actorId: number | null, action: string, target: string, before: unknown, after: unknown, _ip?: string | null) {
  await tx.run('INSERT INTO audit_log (actor_id, action, target, before_json, after_json, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    actorId, action, target, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), null, clock.now(),
  ]);
}
