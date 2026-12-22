/**
 * Simulador de juegos: juega N rondas de cada juego contra el servidor real (rutas, billetera, RTP y
 * juego justo), en una base en memoria con jugadores de prueba. No toca la base del casino.
 *
 *   npx tsx scripts/simulate-games.ts            100 rondas por juego
 *   npx tsx scripts/simulate-games.ts 20000      20.000 rondas por juego
 *   npx tsx scripts/simulate-games.ts 20000 ruleta,minas   solo esos juegos
 *
 * Cada ronda usa un monto al azar entre $1.000, $25.000, $200.000 y $750.000 y una forma de jugar al azar entre varias. Si con un monto el premio podría pasar el
 * pago máximo del juego, esa ronda baja el monto.
 *
 * Para cada juego cuenta rondas ganadas (cobra más de lo apostado), empatadas (recupera lo apostado) y
 * perdidas, lo apostado, lo pagado, el retorno al jugador y la ganancia del casino. Al final controla que
 * el saldo de cada jugador sea exactamente lo depositado menos lo apostado más lo cobrado.
 */
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../server/config.js';
import { buildApp } from '../server/app.js';
import { SqliteDriver } from '../server/db/driver.js';
import { clock } from '../server/clock.js';
import { GAMES, ACTIVE_GAMES, DEFAULT_RTP, type GameId } from '../shared/catalog.js';

// Solo los juegos que se pueden jugar (Cascada y Rodillos se retiraron)
const GAME_IDS = ACTIVE_GAMES.map((g) => g.id);
import { basicStrategy } from './sim-blackjack.js';
import { rankOf, suitOf } from '../shared/cards.js';
import type { BJState } from '../shared/games/blackjack.js';

const ROUNDS = Math.max(1, Math.min(1_000_000, Number(process.argv[2]) || 100));
/** Opcional: solo algunos juegos (ej. `poker,ruleta`). */
const ONLY = (process.argv[3] ?? '').split(',').filter(Boolean);
/** Montos que se prueban. */
const AMOUNTS = [1_000, 25_000, 200_000, 750_000] as const;
let BET: number = AMOUNTS[0];
const ORIGIN = 'http://localhost:5174';
const H = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

interface Client { post: (url: string, body?: unknown) => Promise<any>; get: (url: string) => Promise<any>; balance: () => Promise<number> }

async function player(app: FastifyInstance, username: string, password: string): Promise<Client> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: H, payload: { username, password } });
  if (res.statusCode !== 200) throw new Error(`ingreso ${res.statusCode} ${res.body}`);
  const cookie = String(res.headers['set-cookie']).split(';')[0];
  const csrf = (await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json().csrf;
  const call = async (method: 'GET' | 'POST', url: string, body?: unknown) => {
    const r = await app.inject({ method, url, headers: method === 'GET' ? { cookie } : { ...H, cookie, 'x-csrf-token': csrf }, payload: body === undefined ? undefined : JSON.stringify(body) });
    const json = r.body ? JSON.parse(r.body) : null;
    if (r.statusCode !== 200) throw new Error(`${method} ${url} → ${r.statusCode} ${r.body}`);
    return json;
  };
  return {
    post: (url, body = {}) => call('POST', url, body),
    get: (url) => call('GET', url),
    balance: async () => (await call('GET', '/api/me')).balance as number,
  };
}

/** Juega una ronda y devuelve [apostado, cobrado]. Cada juego con una forma de jugar razonable. */
const play: Partial<Record<GameId, (c: Client) => Promise<[number, number]>>> = {
  async ruleta(c) {
    // de 1 a 4 casillas distintas en el mismo giro, repartiendo el monto
    const n = pick([1, 1, 2, 3, 4]);
    const keys = [...new Set(Array.from({ length: n }, () => pick(['red', 'black', 'even', 'odd', 'low', 'high', 'dozen1', 'dozen2', 'dozen3', 'col1', 'col3', 'n17', 'n0', 'n32', 's17_20', 's0_2', 't13', 'q17', 'q0', 'l25'])))];
    const each = Math.max(100, Math.floor(BET / keys.length));
    const r = await c.post('/api/games/ruleta/spin', { bets: keys.map((key) => ({ key, amount: each })) });
    return [r.bet.amount, r.bet.payout];
  },
  async blackjack(c) {
    let r = await c.post('/api/games/blackjack/start', { amount: BET });
    while (r.state.phase !== 'done') {
      const v = r.state;
      const s: BJState = { cursor: 0, dealer: [v.dealer[0]], hands: v.hands.map((h: any) => ({ ...h, done: h.result != null })), active: v.active, phase: 'player', split: v.hands.length > 1 };
      r = await c.post('/api/games/blackjack/action', { action: basicStrategy(s) });
    }
    return [r.bet.amount, r.bet.payout];
  },
  async poker(c) {
    const d = await c.post('/api/games/poker/deal', { amount: BET });
    const hand: string[] = d.state.hand;
    let held = hand.map(() => false);
    const made = d.state.current as string | null;
    if (made && ['STRAIGHT', 'FLUSH', 'FULL_HOUSE', 'STRAIGHT_FLUSH', 'ROYAL_FLUSH'].includes(made)) held = hand.map(() => true);
    else if (made) {
      // pareja de J o más, doble pareja, trío o póker: se queda solo con las cartas repetidas
      const count = new Map<string, number>();
      hand.forEach((c) => count.set(rankOf(c as any), (count.get(rankOf(c as any)) ?? 0) + 1));
      held = hand.map((c) => (count.get(rankOf(c as any)) ?? 0) >= 2);
    } else {
      const bySuit = new Map<string, number[]>();
      const byRank = new Map<string, number[]>();
      hand.forEach((c, i) => {
        bySuit.set(suitOf(c as any), [...(bySuit.get(suitOf(c as any)) ?? []), i]);
        byRank.set(rankOf(c as any), [...(byRank.get(rankOf(c as any)) ?? []), i]);
      });
      const four = [...bySuit.values()].find((xs) => xs.length === 4);
      const pair = [...byRank.values()].find((xs) => xs.length >= 2);
      const high = hand.map((c, i) => (['J', 'Q', 'K', 'A'].includes(rankOf(c as any)) ? i : -1)).filter((i) => i >= 0);
      const keep = four ?? pair ?? high.slice(0, 2);
      held = hand.map((_, i) => keep.includes(i));
    }
    const r = await c.post('/api/games/poker/draw', { held });
    return [r.bet.amount, r.bet.payout];
  },
  async baccarat(c) {
    const side = pick(['banker', 'banker', 'player', 'player', 'tie']);
    const r = await c.post('/api/games/baccarat/deal', { bets: { [side]: BET } });
    return [r.bet.amount, r.bet.payout];
  },
  async dados(c) {
    const bet = pick([{ type: 'under7' }, { type: 'over7' }, { type: 'seven' }, { type: 'doubles' }, { type: 'sum', value: pick([2, 3, 4, 5, 6, 8, 9, 10, 11, 12]) }]);
    const r = await c.post('/api/games/dados/roll', { amount: BET, bet });
    return [r.bet.amount, r.bet.payout];
  },
  async plinko(c) {
    const r = await c.post('/api/games/plinko/drop', { amount: BET, rows: pick([8, 9, 10, 11, 12, 13, 14, 15, 16]), risk: pick(['low', 'medium', 'high']) });
    return [r.bet.amount, r.bet.payout];
  },
  async tragamonedas(c) {
    const r = await c.post('/api/games/tragamonedas/spin', { amount: BET });
    return [r.bet.amount, r.bet.payout];
  },
  async huerta(c) {
    const r = await c.post('/api/games/huerta/spin', { amount: BET });
    return [BET, r.bet.payout];
  },
  async boveda(c) {
    const r = await c.post('/api/games/boveda/spin', { amount: BET });
    return [BET, r.bet.payout];
  },
  async pollito(c) {
    // Siempre intenta cruzar 3 carriles en medio y se retira
    let r = await c.post('/api/games/pollito/start', { amount: BET, level: 'medio' });
    while (r.state.phase === 'playing' && r.state.step < 3) r = await c.post('/api/games/pollito/advance', {});
    if (r.state.phase === 'playing') r = await c.post('/api/games/pollito/cashout', {});
    return [BET, r.bet.payout];
  },
  async minas(c) {
    const mines = pick([1, 2, 3, 5, 8, 10]);
    let r = await c.post('/api/games/minas/start', { amount: BET, mines });
    const goal = pick([1, 2, 3, 4, 5, 8]);
    const tiles = [...Array(25).keys()].sort(() => Math.random() - 0.5);
    for (let i = 0; i < goal && r.state.phase === 'playing'; i++) r = await c.post('/api/games/minas/reveal', { tile: tiles[i] });
    if (r.state.phase === 'playing') r = await c.post('/api/games/minas/cashout', {});
    return [r.bet.amount, r.bet.payout];
  },
  async crash(c) {
    const autoCashout = pick([110, 120, 150, 200, 300, 500, 1000, 2500, 10000]);
    const s = await c.post('/api/games/crash/start', { amount: BET, autoCashout });
    // Se adelanta el reloj del servidor hasta que la ronda termina sola (cobro automático o explosión).
    const real = clock.now;
    clock.now = () => real() + 10 * 60 * 1000;
    try {
      const a = await c.get('/api/games/crash/active');
      const mine = await c.get('/api/bets/mine?game=crash');
      const b = mine.bets?.[0] ?? mine.items?.[0];
      if (a.active?.status === 'running' || !b) throw new Error('la ronda de crash no terminó');
      return [b.amount, b.payout];
    } finally {
      clock.now = real;
      void s;
    }
  },
};

async function main() {
  process.env.VB_SKIP_ENV_FILE = '1';
  const n = GAME_IDS.length;
  const FUND = Math.min(5_000_000_000, Math.max(200_000_000, ROUNDS * 250_000));
  const accounts = GAME_IDS.map((g, i) => `sim${i}|sim-pass-${i}-xyz|Jugador ${g}|${FUND * 2}`).join(';');
  const cfg = loadConfig({ env: 'test', sessionSecret: 'simulador-'.padEnd(48, 'x'), dbPath: ':memory:', publicOrigin: ORIGIN, mockAccounts: accounts, adminAccountIds: [], fetchPublicApi: false, provider: 'mock' });
  const db = new SqliteDriver(':memory:');
  const app = await buildApp(cfg, { db, logger: false, noRateLimit: true });
  const rows: { game: string; rtp: number; wins: number; ties: number; losses: number; wagered: number; paid: number; ok: boolean; bySize: Map<number, { n: number; w: number; p: number }> }[] = [];
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const game = GAME_IDS[i];
    if (ONLY.length && !ONLY.includes(game)) continue;
    const c = await player(app, `sim${i}`, `sim-pass-${i}-xyz`);
    const funded = FUND;
    await c.post('/api/wallet/deposit', { amount: Math.min(funded, 10_000_000) });
    let extra = Math.min(funded, 10_000_000);
    while (extra < funded) { const a = Math.min(funded - extra, 10_000_000); await c.post('/api/wallet/deposit', { amount: a }); extra += a; }
    const start = await c.balance();
    let wins = 0, ties = 0, losses = 0, wagered = 0, paid = 0;
    const bySize = new Map<number, { n: number; w: number; p: number }>(AMOUNTS.map((a) => [a, { n: 0, w: 0, p: 0 }]));
    for (let k = 0; k < ROUNDS; k++) {
      const size = pick(AMOUNTS);
      let res: [number, number] | null = null;
      for (BET = size; !res; ) {
        try { res = await play[game]!(c); }
        catch (e) {
          // con este monto el premio podría pasar el pago máximo: se juega con menos
          if (String(e).includes('supera_pago_maximo') && BET > 1_000) BET = Math.floor(BET / 5); else throw e;
        }
      }
      const [w, p] = res;
      wagered += w; paid += p;
      const t = bySize.get(size)!; t.n++; t.w += w; t.p += p;
      if (p > w) wins++; else if (p === w) ties++; else losses++;
    }
    const end = await c.balance();
    rows.push({ game: GAMES.find((g) => g.id === game)!.name, rtp: DEFAULT_RTP[game] / 100, wins, ties, losses, wagered, paid, ok: end === start - wagered + paid, bySize });
  }
  await app.close();

  const pct = (x: number) => `${(x * 100).toFixed(1).replace('.', ',')}%`;
  const money = (x: number) => (x < 0 ? '-$' : '$') + Math.abs(x).toLocaleString('es-AR');
  console.log(`\n${ROUNDS.toLocaleString('es-AR')} rondas por juego, montos al azar entre ${AMOUNTS.map(money).join(', ')} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
  console.log(['Juego', 'Ganadas', 'Empates', 'Perdidas', '% ganadas', 'Retorno', 'Objetivo', 'Casino gana', 'Saldo OK'].join('\t'));
  let W = 0, P = 0;
  for (const r of rows) {
    W += r.wagered; P += r.paid;
    console.log([r.game, r.wins, r.ties, r.losses, pct(r.wins / ROUNDS), pct(r.paid / r.wagered), `${r.rtp.toFixed(2).replace('.', ',')}%`, money(r.wagered - r.paid), r.ok ? 'sí' : 'NO'].join('\t'));
  }
  console.log('\nRetorno al jugador según el monto de la apuesta:');
  console.log(['Juego', ...AMOUNTS.map(money)].join('\t'));
  for (const r of rows) console.log([r.game, ...AMOUNTS.map((a) => { const t = r.bySize.get(a)!; return t.w ? pct(t.p / t.w) : '—'; })].join('\t'));
  console.log(`\nTotal: apostado ${money(W)}, pagado ${money(P)}, el casino gana ${money(W - P)} (${pct((W - P) / W)} de lo apostado)`);
  if (rows.some((r) => !r.ok)) { console.error('Hay saldos que no cierran.'); process.exitCode = 1; }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
