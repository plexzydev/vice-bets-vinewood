import { EventEmitter } from 'node:events';
import type { FastifyInstance } from 'fastify';
import type { AppCtx } from '../context.js';
import { AMOUNT } from '../context.js';
import type { SqlDriver } from '../db/driver.js';
import { checkAmount, enabledSettings, loadOpen, openBet, settleBet, type OpenBet } from './engine.js';
import { Errors } from '../errors.js';
import { payoutFor, capWin } from '../../shared/money.js';
import { floatList } from '../../shared/fair.js';
import { CRASH_K, CRASH_MAX_M100, CRASH_MIN_TARGET_M100, crashMultiplierAt, crashPoint, crashTimeFor } from '../../shared/games/crash.js';
import { clock } from '../clock.js';

/**
 * Crash de un jugador. El punto de explosión se fija al apostar (provably fair) y nunca sale del servidor
 * antes de tiempo. El retiro manual usa la hora del servidor: la demora de red nunca juega a favor del jugador.
 */
interface CrashStored {
  crashM100: number;
  /** Retiro automático efectivo (el del jugador o el tope por ganancia máxima). */
  autoM100: number;
  userAutoM100: number | null;
  startedAt: number;
  crashAt: number;
  autoAt: number;
  maxPayout: number;
}

const events = new EventEmitter();
events.setMaxListeners(0);

function dueAt(st: CrashStored) {
  return st.autoM100 <= st.crashM100 ? st.autoAt : st.crashAt;
}

async function settleCrash(tx: SqlDriver, userId: number, bet: OpenBet<CrashStored>, cashM100: number | null) {
  const st = bet.state;
  const payout = cashM100 === null ? 0 : capWin(bet.amount, payoutFor(bet.amount, cashM100), st.maxPayout);
  const result = { crashM100: st.crashM100, cashedM100: cashM100, startedAt: st.startedAt, userAutoM100: st.userAutoM100 };
  const out = await settleBet(tx, userId, bet, 'crash', st, result, payout);
  queueMicrotask(() => events.emit(`done:${bet.id}`));
  return { ...out, result };
}

/** Cierra la ronda si ya llegó su momento (retiro automático o explosión). */
async function settleIfDue(tx: SqlDriver, userId: number, bet: OpenBet<CrashStored>) {
  const st = bet.state;
  if (clock.now() < dueAt(st)) return null;
  return settleCrash(tx, userId, bet, st.autoM100 <= st.crashM100 ? st.autoM100 : null);
}

export function registerCrash(app: FastifyInstance, ctx: AppCtx) {
  const db = ctx.db;
  const fairOf = (b: OpenBet<CrashStored>) => ({ serverSeedHash: b.seed.server_seed_hash, clientSeed: b.seed.client_seed, nonce: b.seed.nonce });
  const running = (b: OpenBet<CrashStored>) => ({
    status: 'running', betId: b.id, amount: b.amount, startedAt: b.state.startedAt, serverNow: clock.now(), k: CRASH_K, userAutoM100: b.state.userAutoM100,
  });

  app.post('/api/games/crash/start', {
    preValidation: ctx.auth, config: { rateLimit: ctx.betLimit },
    schema: { body: { type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: AMOUNT, autoCashout: { type: 'integer', minimum: CRASH_MIN_TARGET_M100, maximum: CRASH_MAX_M100 } } } },
  }, async (req) => {
    const { amount, autoCashout } = req.body as { amount: number; autoCashout?: number };
    const userId = req.user!.id;
    return db.transaction(async (tx) => {
      const s = await enabledSettings(tx, 'crash', userId);
      checkAmount(s, amount);
      // Retiro automático al llegar a la ganancia máxima (apuesta + tope)
      const cap = Math.max(CRASH_MIN_TARGET_M100, Math.floor(((s.maxPayout + amount) * 100) / amount));
      const { bet, fair, balance } = await openBet<CrashStored>(tx, userId, 'crash', amount, s, { autoCashout: autoCashout ?? null }, (fa) => {
        const crashM100 = crashPoint(floatList([fa(0)]), s.rtpBps);
        const autoM100 = Math.min(autoCashout ?? CRASH_MAX_M100, cap, CRASH_MAX_M100);
        const startedAt = clock.now() + 600; // pequeño margen para que el navegador arranque la animación a tiempo
        return { crashM100, autoM100, userAutoM100: autoCashout ?? null, startedAt, crashAt: startedAt + crashTimeFor(crashM100), autoAt: startedAt + crashTimeFor(autoM100), maxPayout: s.maxPayout };
      });
      return { balance, round: running(bet), fair };
    });
  });

  app.post('/api/games/crash/cashout', {
    preValidation: ctx.auth, config: { rateLimit: ctx.betLimit },
    schema: { body: { type: 'object', additionalProperties: false, properties: {} } },
  }, async (req) => {
    const userId = req.user!.id;
    return db.transaction(async (tx) => {
      const bet = await loadOpen<CrashStored>(tx, userId, 'crash');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una ronda en curso.');
      const due = await settleIfDue(tx, userId, bet);
      if (due) return { balance: due.balance, bet: due.summary, result: due.result };
      const now = clock.now();
      const st = bet.state;
      if (now < st.startedAt) throw Errors.badRequest('todavia_no', 'La ronda todavía no arrancó.');
      const m = Math.min(crashMultiplierAt(now - st.startedAt), st.crashM100);
      const done = await settleCrash(tx, userId, bet, m);
      return { balance: done.balance, bet: done.summary, result: done.result };
    });
  });

  app.get('/api/games/crash/active', { preValidation: ctx.authRead }, async (req) => {
    const userId = req.user!.id;
    return db.transaction(async (tx) => {
      const bet = await loadOpen<CrashStored>(tx, userId, 'crash');
      if (!bet) return { active: null };
      const due = await settleIfDue(tx, userId, bet);
      if (due) return { active: null, finished: { bet: due.summary, result: due.result, balance: due.balance } };
      return { active: { round: running(bet), fair: fairOf(bet) } };
    });
  });

  /** Espera larga: responde cuando la ronda termina (o a los 25 s, y el navegador vuelve a preguntar). */
  app.get('/api/games/crash/wait/:id', {
    preValidation: ctx.authRead,
    config: { rateLimit: { max: 120, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } },
    schema: { params: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } },
  }, async (req, reply) => {
    const userId = req.user!.id;
    const id = (req.params as { id: number }).id;
    const finished = async () => {
      const r = await db.get<{ status: string; amount: number; payout: number; result: string; created_at: number }>(
        'SELECT status, amount, payout, result, created_at FROM bets WHERE id = ? AND user_id = ? AND game = ?', [id, userId, 'crash'],
      );
      if (!r) throw Errors.notFound();
      if (r.status !== 'settled') return null;
      const { balance } = (await db.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = ?', [userId]))!;
      return { status: 'settled', result: JSON.parse(r.result), bet: { id, game: 'crash', amount: r.amount, payout: r.payout, m100: Math.floor((r.payout * 100) / r.amount), status: 'settled', createdAt: r.created_at }, balance };
    };
    const first = await finished();
    if (first) return first;
    const bet = await loadOpen<CrashStored>(db, userId, 'crash');
    if (!bet || bet.id !== id) return (await finished()) ?? { status: 'running' };
    const wait = Math.max(0, Math.min(dueAt(bet.state) - clock.now(), 25_000));
    await new Promise<void>((resolve) => {
      const t = setTimeout(done, wait);
      function done() {
        clearTimeout(t);
        events.off(`done:${id}`, done);
        reply.raw.off('close', done);
        resolve();
      }
      events.once(`done:${id}`, done);
      // Ojo: el 'close' del pedido (req.raw) se dispara apenas se terminó de leer el pedido.
      // El de la respuesta sí indica que el navegador cortó la conexión.
      reply.raw.once('close', done);
    });
    await db.transaction(async (tx) => {
      const b = await loadOpen<CrashStored>(tx, userId, 'crash');
      if (b && b.id === id) await settleIfDue(tx, userId, b);
    });
    return (await finished()) ?? { status: 'running', serverNow: clock.now() };
  });
}

/** Barrido periódico: cierra rondas vencidas aunque nadie esté mirando. */
export function startCrashSweeper(db: SqlDriver): () => void {
  const timer = setInterval(async () => {
    try {
      const open = await db.all<{ user_id: number }>("SELECT user_id FROM bets WHERE game = 'crash' AND status = 'open'");
      for (const { user_id } of open) {
        await db.transaction(async (tx) => {
          const b = await loadOpen<CrashStored>(tx, user_id, 'crash');
          if (b) await settleIfDue(tx, user_id, b);
        });
      }
    } catch {
      /* se reintenta en el próximo ciclo */
    }
  }, 2000);
  timer.unref();
  return () => clearInterval(timer);
}
