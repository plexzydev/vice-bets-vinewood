import type { FastifyInstance } from 'fastify';
import type { AppCtx } from '../context.js';
import { AMOUNT } from '../context.js';
import { instantBet } from './engine.js';
import { Errors } from '../errors.js';
import { payoutFor } from '../../shared/money.js';
import { diceMultiplier, diceRoll, diceWins, isValidDiceBet, type DiceBet } from '../../shared/games/dice.js';
import { isRouletteKey, rouletteCovers, rouletteMultiplier, rouletteSpin } from '../../shared/games/roulette.js';
import { PLINKO_MAX_ROWS, PLINKO_MIN_ROWS, PLINKO_RISKS, plinkoBucket, plinkoPath, plinkoTable, type PlinkoRisk } from '../../shared/games/plinko.js';
import { slotPaytable, slotPrize, slotStops } from '../../shared/games/slots.js';
import { SC_CAP_M100, SCATTER_VERSION, scatterEvaluate } from '../../shared/games/scatter.js';
import { BAC_SIDES, baccaratDeal, baccaratMultipliers, baccaratPayout, type BacSide } from '../../shared/games/baccarat.js';

/** Juegos de un solo paso: dados, ruleta, plinko, tragamonedas, huerta, bóveda y baccarat. */
export function registerSimpleGames(app: FastifyInstance, ctx: AppCtx) {
  const opts = (schema: object) => ({ preValidation: ctx.auth, config: { rateLimit: ctx.betLimit }, schema: { body: schema } });

  // ---------- Dados ----------
  app.post('/api/games/dados/roll', opts({
    type: 'object', additionalProperties: false, required: ['amount', 'bet'],
    properties: {
      amount: AMOUNT,
      bet: { type: 'object', additionalProperties: false, required: ['type'], properties: { type: { type: 'string', maxLength: 10 }, value: { type: 'integer', minimum: 2, maximum: 12 } } },
    },
  }), async (req) => {
    const { amount, bet } = req.body as { amount: number; bet: DiceBet };
    if (!isValidDiceBet(bet) || (bet.type !== 'sum' && 'value' in bet)) throw Errors.badRequest();
    const clean: DiceBet = bet.type === 'sum' ? { type: 'sum', value: bet.value } : { type: bet.type };
    return instantBet(ctx.db, req.user!.id, 'dados', amount, (s) => payoutFor(amount, diceMultiplier(clean, s.rtpBps)), { bet: clean }, (next, s) => {
      const [d1, d2] = diceRoll(next);
      const m100 = diceMultiplier(clean, s.rtpBps);
      const win = diceWins(clean, d1, d2);
      return { result: { dice: [d1, d2], sum: d1 + d2, win, m100 }, payout: win ? payoutFor(amount, m100) : 0 };
    });
  });

  // ---------- Ruleta ----------
  app.post('/api/games/ruleta/spin', opts({
    type: 'object', additionalProperties: false, required: ['bets'],
    properties: {
      bets: {
        type: 'array', minItems: 1, maxItems: 60,
        items: { type: 'object', additionalProperties: false, required: ['key', 'amount'], properties: { key: { type: 'string', maxLength: 8 }, amount: AMOUNT } },
      },
    },
  }), async (req) => {
    const { bets } = req.body as { bets: { key: string; amount: number }[] };
    // Agrupar por casilla y validar cada una
    const byKey = new Map<string, number>();
    for (const b of bets) {
      if (!isRouletteKey(b.key)) throw Errors.badRequest('casilla_invalida', 'Esa casilla no existe.');
      byKey.set(b.key, (byKey.get(b.key) ?? 0) + b.amount);
    }
    const list = [...byKey.entries()].map(([key, amount]) => ({ key, amount }));
    const total = list.reduce((s, b) => s + b.amount, 0);
    if (!Number.isSafeInteger(total)) throw Errors.badRequest();
    const winFor = (n: number, rtp: number) => list.reduce((s, b) => s + (rouletteCovers(b.key, n) ? payoutFor(b.amount, rouletteMultiplier(b.key, rtp)) : 0), 0);
    return instantBet(ctx.db, req.user!.id, 'ruleta', total, (s) => {
      for (const b of list) if (b.amount < s.minBet) throw Errors.badRequest('monto_bajo', `Cada ficha tiene que ser de al menos $${s.minBet.toLocaleString('es-AR')}.`);
      let max = 0;
      for (let n = 0; n <= 36; n++) max = Math.max(max, winFor(n, s.rtpBps));
      return max;
    }, { bets: list }, (next, s) => {
      const number = rouletteSpin(next);
      const payout = winFor(number, s.rtpBps);
      return { result: { number, winningKeys: list.filter((b) => rouletteCovers(b.key, number)).map((b) => b.key) }, payout };
    });
  });

  // ---------- Plinko ----------
  app.post('/api/games/plinko/drop', opts({
    type: 'object', additionalProperties: false, required: ['amount', 'rows', 'risk'],
    properties: { amount: AMOUNT, rows: { type: 'integer', minimum: PLINKO_MIN_ROWS, maximum: PLINKO_MAX_ROWS }, risk: { type: 'string', enum: PLINKO_RISKS } },
  }), async (req) => {
    const { amount, rows, risk } = req.body as { amount: number; rows: number; risk: PlinkoRisk };
    return instantBet(ctx.db, req.user!.id, 'plinko', amount, (s) => payoutFor(amount, Math.max(...plinkoTable(rows, risk, s.rtpBps))), { rows, risk }, (next, s) => {
      const path = plinkoPath(next, rows);
      const bucket = plinkoBucket(path);
      const m100 = plinkoTable(rows, risk, s.rtpBps)[bucket];
      return { result: { path, bucket, m100 }, payout: payoutFor(amount, m100) };
    });
  });

  // ---------- Tragamonedas ----------
  app.post('/api/games/tragamonedas/spin', opts({
    type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: AMOUNT },
  }), async (req) => {
    const { amount } = req.body as { amount: number };
    const strip = ctx.slotStrip;
    return instantBet(ctx.db, req.user!.id, 'tragamonedas', amount, (s) => payoutFor(amount, Math.max(...Object.values(slotPaytable(strip, s.rtpBps)))), {}, (next, s) => {
      const stops = slotStops(next);
      const symbols = stops.map((i) => strip[i]);
      const prize = slotPrize(symbols);
      const m100 = prize ? slotPaytable(strip, s.rtpBps)[prize] ?? 0 : 0;
      return { result: { stops, symbols, prize, m100 }, payout: payoutFor(amount, m100) };
    });
  });

  // ---------- Huerta y Bóveda (6 × 5, paga en cualquier lugar) ----------
  // Cascada y Rodillos se retiraron: sus apuestas viejas se siguen viendo y verificando, pero ya no tienen ruta.
  for (const game of ['huerta', 'boveda'] as const) {
    app.post(`/api/games/${game}/spin`, opts({
      type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: AMOUNT },
    }), async (req) => {
      const { amount } = req.body as { amount: number };
      // params.v: versión de la tabla, para que la apuesta se pueda verificar aunque la tabla cambie después
      return instantBet(ctx.db, req.user!.id, game, amount, () => payoutFor(amount, SC_CAP_M100), { v: SCATTER_VERSION }, (next, s) => {
        const r = scatterEvaluate(game, next, s.rtpBps, SCATTER_VERSION);
        return { result: r, payout: payoutFor(amount, r.m100) };
      });
    });
  }

  // ---------- Baccarat ----------
  app.post('/api/games/baccarat/deal', opts({
    type: 'object', additionalProperties: false, required: ['bets'],
    properties: { bets: { type: 'object', additionalProperties: false, minProperties: 1, properties: { player: AMOUNT, banker: AMOUNT, tie: AMOUNT } } },
  }), async (req) => {
    const { bets } = req.body as { bets: Partial<Record<BacSide, number>> };
    const sides = BAC_SIDES.filter((k) => bets[k]);
    const total = sides.reduce((s, k) => s + bets[k]!, 0);
    return instantBet(ctx.db, req.user!.id, 'baccarat', total, (s) => {
      for (const k of sides) if (bets[k]! < s.minBet) throw Errors.badRequest('monto_bajo', `Cada apuesta tiene que ser de al menos $${s.minBet.toLocaleString('es-AR')}.`);
      const m = baccaratMultipliers(s.rtpBps);
      return Math.max(...(['player', 'banker', 'tie'] as BacSide[]).map((w) => sides.reduce((acc, k) => acc + baccaratPayout(k, bets[k]!, w, m), 0)));
    }, { bets }, (next, s) => {
      const o = baccaratDeal(next);
      const m = baccaratMultipliers(s.rtpBps);
      const payout = sides.reduce((acc, k) => acc + baccaratPayout(k, bets[k]!, o.winner, m), 0);
      return { result: { ...o, multipliers: m }, payout };
    });
  });
}
