import type { SqlDriver } from '../db/driver.js';
import type { GameId, GameSettings } from '../../shared/catalog.js';
import { isRetired } from '../../shared/catalog.js';
import type { FloatSource } from '../../shared/fair.js';
import { getSettings } from '../settings.js';
import { capWin } from '../../shared/money.js';
import { consumeNonce, floatsFor, floatAt, type SeedRow } from '../fair.js';
import { credit, debit } from '../wallet.js';
import { AppError, Errors } from '../errors.js';
import { clock } from '../clock.js';
import { vipLevelOf } from '../profile.js';
import { vipName } from '../../shared/profile.js';
import { maybeBigWin } from '../botEvents.js';

export interface FairRef { serverSeedHash: string; clientSeed: string; nonce: number }

export interface BetSummary {
  id: number;
  game: GameId;
  amount: number;
  payout: number;
  m100: number;
  status: 'open' | 'settled';
  createdAt: number;
  /** La ganancia llegó al tope y se recortó. */
  capped?: boolean;
}

export function multOf(amount: number, payout: number): number {
  return amount > 0 ? Math.floor((payout * 100) / amount) : 0;
}

/** Configuración del juego, si el jugador puede jugarlo (activo y con el nivel VIP que pide). */
export async function enabledSettings(db: SqlDriver, game: GameId, userId: number): Promise<GameSettings> {
  if (isRetired(game)) throw Errors.badRequest('juego_retirado', 'Este juego ya no está disponible. Tus apuestas anteriores siguen en tu historial.');
  const s = await getSettings(db, game);
  if (!s.enabled) throw Errors.gameDisabled();
  if (s.minVip > 0 && (await vipLevelOf(db, userId)) < s.minVip) throw Errors.forbidden(`Este juego es para miembros VIP ${vipName(s.minVip)} o más.`);
  return s;
}

export function checkAmount(s: GameSettings, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw Errors.badRequest('monto_invalido', 'El monto tiene que ser un número entero positivo.');
  if (amount < s.minBet) throw Errors.badRequest('monto_bajo', `La apuesta mínima es $${s.minBet.toLocaleString('es-AR')}.`);
  if (amount > s.maxBet) throw Errors.badRequest('monto_alto', `La apuesta máxima es $${s.maxBet.toLocaleString('es-AR')}.`);
}


const fairOf = (seed: SeedRow): FairRef => ({ serverSeedHash: seed.server_seed_hash, clientSeed: seed.client_seed, nonce: seed.nonce });

/**
 * Apuesta de un solo paso. Todo pasa en una transacción: validar, tomar nonce, calcular el resultado,
 * descontar, registrar y pagar. Si algo falla no queda nada a medias.
 */
export async function instantBet<P extends object, R extends object>(
  db: SqlDriver,
  userId: number,
  game: GameId,
  amount: number,
  potential: (s: GameSettings) => number,
  params: P,
  run: (next: FloatSource, s: GameSettings) => { result: R; payout: number },
) {
  return db.transaction(async (tx) => {
    const s = await enabledSettings(tx, game, userId);
    checkAmount(s, amount);
    // Valida la jugada (por ejemplo, el mínimo por ficha). El premio no se limita acá: se recorta la ganancia al pagar.
    potential(s);
    const seed = await consumeNonce(tx, userId);
    const { result, payout: full } = run(floatsFor(seed.server_seed, seed.client_seed, seed.nonce), s);
    if (!Number.isSafeInteger(full) || full < 0) throw new Error('pago_invalido');
    const payout = capWin(amount, full, s.maxPayout);
    const now = clock.now();
    const ins = await tx.run(
      `INSERT INTO bets (user_id, game, amount, payout, status, seed_id, nonce, rtp_bps, params, result, created_at, settled_at)
       VALUES (?, ?, ?, ?, 'settled', ?, ?, ?, ?, ?, ?, ?)`,
      [userId, game, amount, payout, seed.id, seed.nonce, s.rtpBps, JSON.stringify(params), JSON.stringify(result), now, now],
    );
    await debit(tx, userId, amount, 'bet', `bet:${ins.lastId}`);
    const balance = await credit(tx, userId, payout, 'win', `bet:${ins.lastId}`);
    await maybeBigWin(tx, userId, game, amount, payout);
    const bet: BetSummary = { id: ins.lastId, game, amount, payout, m100: multOf(amount, payout), status: 'settled', createdAt: now, ...(payout < full ? { capped: true } : {}) };
    return { bet, result, balance, fair: fairOf(seed) };
  });
}

export interface OpenBet<S> {
  id: number;
  amount: number;
  rtpBps: number;
  version: number;
  state: S;
  params: Record<string, unknown>;
  seed: SeedRow;
  createdAt: number;
  /** Número k de esta apuesta. */
  floatAt: (k: number) => number;
}

interface BetRow { id: number; amount: number; rtp_bps: number; version: number; state: string; params: string; nonce: number; created_at: number; server_seed: string; server_seed_hash: string; client_seed: string; seed_id: number }

export async function loadOpen<S>(tx: SqlDriver, userId: number, game: GameId): Promise<OpenBet<S> | null> {
  const r = await tx.get<BetRow>(
    `SELECT b.id, b.amount, b.rtp_bps, b.version, b.state, b.params, b.nonce, b.created_at, b.seed_id, f.server_seed, f.server_seed_hash, f.client_seed
     FROM bets b JOIN fair_seeds f ON f.id = b.seed_id WHERE b.user_id = ? AND b.game = ? AND b.status = 'open'`,
    [userId, game],
  );
  if (!r) return null;
  const seed: SeedRow = { id: r.seed_id, server_seed: r.server_seed, server_seed_hash: r.server_seed_hash, client_seed: r.client_seed, nonce: r.nonce };
  return {
    id: r.id, amount: r.amount, rtpBps: r.rtp_bps, version: r.version, state: JSON.parse(r.state) as S, params: JSON.parse(r.params),
    seed, createdAt: r.created_at, floatAt: (k) => floatAt(seed.server_seed, seed.client_seed, seed.nonce, k),
  };
}

/** Abre un juego de varios pasos (blackjack, póker, minas, crash). Uno abierto por juego y por usuario. */
export async function openBet<S>(
  tx: SqlDriver,
  userId: number,
  game: GameId,
  amount: number,
  s: GameSettings,
  params: object,
  init: (floatAt: (k: number) => number, seed: SeedRow) => S,
): Promise<{ bet: OpenBet<S>; fair: FairRef; balance: number }> {
  const existing = await tx.get('SELECT id FROM bets WHERE user_id = ? AND game = ? AND status = ?', [userId, game, 'open']);
  if (existing) throw Errors.conflict('juego_en_curso', 'Ya tenés una partida en curso en este juego.');
  const seed = await consumeNonce(tx, userId);
  const fa = (k: number) => floatAt(seed.server_seed, seed.client_seed, seed.nonce, k);
  const state = init(fa, seed);
  const now = clock.now();
  const ins = await tx.run(
    `INSERT INTO bets (user_id, game, amount, status, seed_id, nonce, rtp_bps, params, state, created_at) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
    [userId, game, amount, seed.id, seed.nonce, s.rtpBps, JSON.stringify(params), JSON.stringify(state), now],
  );
  const balance = await debit(tx, userId, amount, 'bet', `bet:${ins.lastId}`);
  return {
    bet: { id: ins.lastId, amount, rtpBps: s.rtpBps, version: 0, state, params: params as Record<string, unknown>, seed, createdAt: now, floatAt: fa },
    fair: fairOf(seed),
    balance,
  };
}

/** Guarda el estado nuevo con control de versión (si otro pedido lo cambió antes, falla). */
export async function saveState<S>(tx: SqlDriver, bet: OpenBet<S>, state: S, extraStake = 0) {
  const r = await tx.run('UPDATE bets SET state = ?, amount = amount + ?, version = version + 1 WHERE id = ? AND status = ? AND version = ?', [
    JSON.stringify(state), extraStake, bet.id, 'open', bet.version,
  ]);
  if (r.changes !== 1) throw new AppError(409, 'conflicto', 'La partida cambió mientras tanto. Recargá.');
  bet.version++;
  bet.amount += extraStake;
}

export async function settleBet<S>(tx: SqlDriver, userId: number, bet: OpenBet<S>, game: GameId, state: S, result: object, full: number): Promise<{ balance: number; summary: BetSummary }> {
  if (!Number.isSafeInteger(full) || full < 0) throw new Error('pago_invalido');
  // Ganancia máxima por jugada, con el tope vigente al cobrar
  const payout = capWin(bet.amount, full, (await getSettings(tx, game)).maxPayout);
  const now = clock.now();
  const r = await tx.run(
    `UPDATE bets SET status = 'settled', payout = ?, state = ?, result = ?, settled_at = ?, version = version + 1 WHERE id = ? AND status = 'open' AND version = ?`,
    [payout, JSON.stringify(state), JSON.stringify(result), now, bet.id, bet.version],
  );
  if (r.changes !== 1) throw new AppError(409, 'conflicto', 'La partida ya terminó.');
  const balance = await credit(tx, userId, payout, 'win', `bet:${bet.id}`);
  await maybeBigWin(tx, userId, game, bet.amount, payout);
  return { balance, summary: { id: bet.id, game, amount: bet.amount, payout, m100: multOf(bet.amount, payout), status: 'settled', createdAt: bet.createdAt, ...(payout < full ? { capped: true } : {}) } };
}
