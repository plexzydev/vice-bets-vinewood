import type { FastifyInstance } from 'fastify';
import type { AppCtx } from '../context.js';
import { AMOUNT } from '../context.js';
import { checkAmount, enabledSettings, loadOpen, openBet, saveState, settleBet, multOf, type OpenBet } from './engine.js';
import { Errors } from '../errors.js';
import { debit } from '../wallet.js';
import { payoutFor, capWin } from '../../shared/money.js';
import { drawInfinite } from '../../shared/cards.js';
import { floatList } from '../../shared/fair.js';
import { bjAct, bjExtraStake, bjFinish, bjMultipliers, bjPublic, bjStart, type BJAction, type BJState } from '../../shared/games/blackjack.js';
import { evaluatePoker, pokerDeck, pokerDraw, pokerPaytable } from '../../shared/games/poker.js';
import { MINES_TILES, minePositions, minesMultiplier } from '../../shared/games/mines.js';
import { CHICKEN_LEVELS, CHICKEN_LEVEL_IDS, chickenCrash, chickenMultiplier, type ChickenLevel } from '../../shared/games/chicken.js';

/** Juegos de varios pasos: blackjack, póker, minas y pollito. El estado completo queda en el servidor. */
export function registerMultiStepGames(app: FastifyInstance, ctx: AppCtx) {
  const post = (schema: object) => ({ preValidation: ctx.auth, config: { rateLimit: ctx.betLimit }, schema: { body: schema } });
  const read = { preValidation: ctx.authRead };
  const EMPTY = { type: 'object', additionalProperties: false, properties: {} };

  // ---------- Blackjack ----------
  type BJStored = BJState & { m: { win: number; blackjack: number } };
  const bjCards = (bet: OpenBet<unknown> | { floatAt: (k: number) => number }) => (k: number) => drawInfinite(bet.floatAt(k));
  const bjView = (s: BJStored) => ({ ...bjPublic(s), multipliers: s.m });

  async function bjSettleIfDone(tx: any, userId: number, bet: OpenBet<BJStored>, s: BJStored, fair: object | null) {
    if (s.phase !== 'done') {
      await saveState(tx, bet, s);
      return { state: bjView(s), bet: { id: bet.id, amount: bet.amount, status: 'open' }, fair };
    }
    const payout = bjFinish(s, bjCards(bet), s.m.win, s.m.blackjack);
    const view = bjView(s);
    const { balance, summary } = await settleBet(tx, userId, bet, 'blackjack', s, view, payout);
    return { state: view, bet: summary, balance, fair };
  }

  app.post('/api/games/blackjack/start', post({ type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: AMOUNT } }), async (req) => {
    const { amount } = req.body as { amount: number };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const s = await enabledSettings(tx, 'blackjack', userId);
      checkAmount(s, amount);
      const m = bjMultipliers(s.rtpBps);
      // Peor caso: dividir y doblar las dos manos (4 apuestas) y ganar todas.
      const { bet, fair, balance } = await openBet<BJStored>(tx, userId, 'blackjack', amount, s, {}, (fa) => ({ ...bjStart(amount, (k) => drawInfinite(fa(k))), m }));
      const out = await bjSettleIfDone(tx, userId, bet, bet.state, fair);
      return { balance, ...out };
    });
  });

  app.post('/api/games/blackjack/action', post({
    type: 'object', additionalProperties: false, required: ['action'], properties: { action: { type: 'string', enum: ['hit', 'stand', 'double', 'split'] } },
  }), async (req) => {
    const { action } = req.body as { action: BJAction };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const bet = await loadOpen<BJStored>(tx, userId, 'blackjack');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una mano en curso.');
      const s = bet.state;
      const extra = bjExtraStake(s, action);
      let balance: number | undefined;
      if (extra > 0) {
        balance = await debit(tx, userId, extra, 'bet', `bet:${bet.id}`);
        await saveState(tx, bet, s, extra);
      }
      try {
        bjAct(s, action, bjCards(bet));
      } catch {
        throw Errors.badRequest('accion_invalida', 'Esa jugada no está disponible ahora.');
      }
      const out = await bjSettleIfDone(tx, userId, bet, s, null);
      return { balance, ...out };
    });
  });

  app.get('/api/games/blackjack/active', read, async (req) => {
    const bet = await loadOpen<BJStored>(ctx.db, req.user!.id, 'blackjack');
    if (!bet) return { active: null };
    return { active: { state: bjView(bet.state), bet: { id: bet.id, amount: bet.amount, status: 'open' }, fair: { serverSeedHash: bet.seed.server_seed_hash, clientSeed: bet.seed.client_seed, nonce: bet.seed.nonce } } };
  });

  // ---------- Póker (Jacks or Better) ----------
  interface PokerStored { hand: string[]; pay: Record<string, number> }
  const pokerDeckOf = (fa: (k: number) => number) => pokerDeck(floatList(Array.from({ length: 51 }, (_, k) => fa(k))));

  app.post('/api/games/poker/deal', post({ type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: AMOUNT } }), async (req) => {
    const { amount } = req.body as { amount: number };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const s = await enabledSettings(tx, 'poker', userId);
      checkAmount(s, amount);
      const pay = pokerPaytable(s.rtpBps);
      const { bet, fair, balance } = await openBet<PokerStored>(tx, userId, 'poker', amount, s, {}, (fa) => ({ hand: pokerDeckOf(fa).slice(0, 5), pay }));
      return { balance, state: { hand: bet.state.hand, current: evaluatePoker(bet.state.hand), paytable: pay, phase: 'draw' }, bet: { id: bet.id, amount, status: 'open' }, fair };
    });
  });

  app.post('/api/games/poker/draw', post({
    type: 'object', additionalProperties: false, required: ['held'], properties: { held: { type: 'array', minItems: 5, maxItems: 5, items: { type: 'boolean' } } },
  }), async (req) => {
    const { held } = req.body as { held: boolean[] };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const bet = await loadOpen<PokerStored>(tx, userId, 'poker');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una mano en curso.');
      const final = pokerDraw(pokerDeckOf(bet.floatAt), held);
      const hand = evaluatePoker(final);
      const m100 = hand ? bet.state.pay[hand] : 0;
      const payout = payoutFor(bet.amount, m100);
      const view = { hand: final, held, initial: bet.state.hand, result: hand, m100, paytable: bet.state.pay, phase: 'done' };
      const { balance, summary } = await settleBet(tx, userId, bet, 'poker', bet.state, view, payout);
      return { balance, state: view, bet: summary };
    });
  });

  app.get('/api/games/poker/active', read, async (req) => {
    const bet = await loadOpen<PokerStored>(ctx.db, req.user!.id, 'poker');
    if (!bet) return { active: null };
    return { active: { state: { hand: bet.state.hand, current: evaluatePoker(bet.state.hand), paytable: bet.state.pay, phase: 'draw' }, bet: { id: bet.id, amount: bet.amount, status: 'open' }, fair: { serverSeedHash: bet.seed.server_seed_hash, clientSeed: bet.seed.client_seed, nonce: bet.seed.nonce } } };
  });

  // ---------- Minas ----------
  interface MinesStored { mines: number; positions: number[]; revealed: number[]; maxPayout: number }
  const minesView = (bet: OpenBet<MinesStored>, st: MinesStored) => {
    const m100 = minesMultiplier(st.mines, st.revealed.length, bet.rtpBps);
    const nextM100 = st.revealed.length < MINES_TILES - st.mines ? minesMultiplier(st.mines, st.revealed.length + 1, bet.rtpBps) : null;
    return { mines: st.mines, revealed: st.revealed, m100, nextM100, cashout: capWin(bet.amount, payoutFor(bet.amount, m100), st.maxPayout) };
  };

  async function minesFinish(tx: any, userId: number, bet: OpenBet<MinesStored>, st: MinesStored, hitMine: number | null) {
    const m100 = minesMultiplier(st.mines, st.revealed.length, bet.rtpBps);
    const payout = hitMine !== null ? 0 : capWin(bet.amount, payoutFor(bet.amount, m100), st.maxPayout);
    const result = { mines: st.mines, revealed: st.revealed, positions: st.positions, hit: hitMine, m100: hitMine !== null ? 0 : multOf(bet.amount, payout) };
    const { balance, summary } = await settleBet(tx, userId, bet, 'minas', st, result, payout);
    return { balance, state: { ...result, phase: 'done' }, bet: summary };
  }

  app.post('/api/games/minas/start', post({
    type: 'object', additionalProperties: false, required: ['amount', 'mines'], properties: { amount: AMOUNT, mines: { type: 'integer', minimum: 1, maximum: 24 } },
  }), async (req) => {
    const { amount, mines } = req.body as { amount: number; mines: number };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const s = await enabledSettings(tx, 'minas', userId);
      checkAmount(s, amount);
      const { bet, fair, balance } = await openBet<MinesStored>(tx, userId, 'minas', amount, s, { mines }, (fa) => ({
        mines, positions: minePositions(floatList(Array.from({ length: 24 }, (_, k) => fa(k))), mines), revealed: [], maxPayout: s.maxPayout,
      }));
      return { balance, state: { ...minesView(bet, bet.state), phase: 'playing' }, bet: { id: bet.id, amount, status: 'open' }, fair };
    });
  });

  app.post('/api/games/minas/reveal', post({
    type: 'object', additionalProperties: false, required: ['tile'], properties: { tile: { type: 'integer', minimum: 0, maximum: 24 } },
  }), async (req) => {
    const { tile } = req.body as { tile: number };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const bet = await loadOpen<MinesStored>(tx, userId, 'minas');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una partida en curso.');
      const st = bet.state;
      if (st.revealed.includes(tile)) throw Errors.badRequest('casilla_repetida', 'Esa casilla ya está descubierta.');
      if (st.positions.includes(tile)) return minesFinish(tx, userId, bet, st, tile);
      st.revealed.push(tile);
      const safeLeft = MINES_TILES - st.mines - st.revealed.length;
      const view = minesView(bet, st);
      // Se retira solo si no quedan casillas seguras o si llegó a la ganancia máxima.
      if (safeLeft === 0 || payoutFor(bet.amount, view.m100) >= bet.amount + st.maxPayout) return minesFinish(tx, userId, bet, st, null);
      await saveState(tx, bet, st);
      return { state: { ...view, phase: 'playing' }, bet: { id: bet.id, amount: bet.amount, status: 'open' } };
    });
  });

  app.post('/api/games/minas/cashout', post(EMPTY), async (req) => {
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const bet = await loadOpen<MinesStored>(tx, userId, 'minas');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una partida en curso.');
      if (bet.state.revealed.length === 0) throw Errors.badRequest('sin_jugadas', 'Descubrí al menos una casilla antes de retirar.');
      return minesFinish(tx, userId, bet, bet.state, null);
    });
  });

  app.get('/api/games/minas/active', read, async (req) => {
    const bet = await loadOpen<MinesStored>(ctx.db, req.user!.id, 'minas');
    if (!bet) return { active: null };
    return { active: { state: { ...minesView(bet, bet.state), phase: 'playing' }, bet: { id: bet.id, amount: bet.amount, status: 'open' }, fair: { serverSeedHash: bet.seed.server_seed_hash, clientSeed: bet.seed.client_seed, nonce: bet.seed.nonce } } };
  });

  // ---------- Pollito ----------
  // crash: carril donde lo agarra un auto (null si cruza todos). Nunca se manda al navegador antes de terminar.
  interface ChickenStored { level: ChickenLevel; lanes: number; crash: number | null; step: number; maxPayout: number }
  const chickenView = (bet: OpenBet<ChickenStored>, st: ChickenStored) => {
    const m100 = chickenMultiplier(st.level, st.step, bet.rtpBps);
    const nextM100 = st.step < st.lanes ? chickenMultiplier(st.level, st.step + 1, bet.rtpBps) : null;
    return { level: st.level, lanes: st.lanes, step: st.step, m100, nextM100, cashout: capWin(bet.amount, payoutFor(bet.amount, m100), st.maxPayout) };
  };

  async function chickenFinish(tx: any, userId: number, bet: OpenBet<ChickenStored>, st: ChickenStored, hit: boolean) {
    const m100 = chickenMultiplier(st.level, st.step, bet.rtpBps);
    const payout = hit ? 0 : capWin(bet.amount, payoutFor(bet.amount, m100), st.maxPayout);
    const result = { level: st.level, lanes: st.lanes, step: st.step, crash: st.crash, hit, m100: hit ? 0 : multOf(bet.amount, payout) };
    const { balance, summary } = await settleBet(tx, userId, bet, 'pollito', st, result, payout);
    return { balance, state: { ...result, phase: 'done' }, bet: summary };
  }

  app.post('/api/games/pollito/start', post({
    type: 'object', additionalProperties: false, required: ['amount', 'level'], properties: { amount: AMOUNT, level: { type: 'string', enum: CHICKEN_LEVEL_IDS } },
  }), async (req) => {
    const { amount, level } = req.body as { amount: number; level: ChickenLevel };
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const s = await enabledSettings(tx, 'pollito', userId);
      checkAmount(s, amount);
      const lanes = CHICKEN_LEVELS[level].lanes;
      const { bet, fair, balance } = await openBet<ChickenStored>(tx, userId, 'pollito', amount, s, { level }, (fa) => ({
        level, lanes, crash: chickenCrash(floatList(Array.from({ length: lanes }, (_, k) => fa(k))), level), step: 0, maxPayout: s.maxPayout,
      }));
      return { balance, state: { ...chickenView(bet, bet.state), phase: 'playing' }, bet: { id: bet.id, amount, status: 'open' }, fair };
    });
  });

  app.post('/api/games/pollito/advance', post(EMPTY), async (req) => {
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const bet = await loadOpen<ChickenStored>(tx, userId, 'pollito');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una partida en curso.');
      const st = bet.state;
      if (st.crash === st.step) return chickenFinish(tx, userId, bet, st, true);
      st.step += 1;
      const view = chickenView(bet, st);
      // Se retira solo al llegar a la vereda de enfrente o a la ganancia máxima.
      if (st.step >= st.lanes || payoutFor(bet.amount, view.m100) >= bet.amount + st.maxPayout) return chickenFinish(tx, userId, bet, st, false);
      await saveState(tx, bet, st);
      return { state: { ...view, phase: 'playing' }, bet: { id: bet.id, amount: bet.amount, status: 'open' } };
    });
  });

  app.post('/api/games/pollito/cashout', post(EMPTY), async (req) => {
    const userId = req.user!.id;
    return ctx.db.transaction(async (tx) => {
      const bet = await loadOpen<ChickenStored>(tx, userId, 'pollito');
      if (!bet) throw Errors.conflict('sin_partida', 'No tenés una partida en curso.');
      if (bet.state.step === 0) throw Errors.badRequest('sin_jugadas', 'Cruzá al menos un carril antes de retirarte.');
      return chickenFinish(tx, userId, bet, bet.state, false);
    });
  });

  app.get('/api/games/pollito/active', read, async (req) => {
    const bet = await loadOpen<ChickenStored>(ctx.db, req.user!.id, 'pollito');
    if (!bet) return { active: null };
    return { active: { state: { ...chickenView(bet, bet.state), phase: 'playing' }, bet: { id: bet.id, amount: bet.amount, status: 'open' }, fair: { serverSeedHash: bet.seed.server_seed_hash, clientSeed: bet.seed.client_seed, nonce: bet.seed.nonce } } };
  });
}
