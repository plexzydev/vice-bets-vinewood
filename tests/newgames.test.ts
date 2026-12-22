import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, login, fund, type Client } from './helpers.js';
import type { SqlDriver } from '../server/db/driver.js';
import { floatsFor } from '../server/fair.js';
import { floatList } from '../shared/fair.js';
import { SC_CAP_M100, SC_COLS, SC_MIN, SC_ROWS, SCATTER_CONFIGS, SCATTER_VERSION, SCATTER_VERSIONS, scWins, scatterEvaluate, scatterPaytable, scatterVersionOf, multValue, type ScSpin } from '../shared/games/scatter.js';
import { CHICKEN_LEVELS, CHICKEN_LEVEL_IDS, chickenCrash, chickenMultiplier } from '../shared/games/chicken.js';

/** Media y tolerancia de 4 desvíos estándar. */
function simulate(n: number, round: () => number) {
  let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const x = round(); s += x; s2 += x * x; }
  const mean = s / n;
  return { mean, tol: (4 * Math.sqrt(Math.max(s2 / n - mean * mean, 0))) / Math.sqrt(n) };
}

describe('Huerta y Bóveda: lo que se muestra es lo que se paga', () => {
  for (const game of ['huerta', 'boveda'] as const) {
    const cfg = SCATTER_CONFIGS[game];
    const table = scatterPaytable(cfg, 9600);

    it(`${game}: es determinista`, () => {
      expect(scatterEvaluate(game, floatsFor('s', 'c', 3), 9600)).toEqual(scatterEvaluate(game, floatsFor('s', 'c', 3), 9600));
    });

    it(`${game}: cada caída paga exactamente sus símbolos de 8 o más, y la suma cierra`, () => {
      const check = (s: ScSpin) => {
        expect(s.final).toHaveLength(SC_COLS * SC_ROWS);
        for (const st of s.steps) {
          expect(st.grid).toHaveLength(SC_COLS * SC_ROWS);
          expect(st.wins).toEqual(scWins(cfg, st.grid, table));
          for (const w of st.wins) {
            expect(w.count).toBeGreaterThanOrEqual(SC_MIN);
            expect(st.grid.filter((c) => c === w.sym).length).toBe(w.count);
          }
        }
        // El tablero final no tiene ningún premio
        expect(scWins(cfg, s.final, table)).toEqual([]);
        const base = s.steps.reduce((a, st) => a + st.wins.reduce((b, w) => b + w.m100, 0), 0);
        expect(s.base).toBe(base);
      };
      let free = 0;
      for (let n = 0; n < 4000; n++) {
        const r = scatterEvaluate(game, floatsFor('srv', 'cli', n), 9600);
        check(r.spin);
        r.free.forEach(check);
        free += r.free.length ? 1 : 0;
        const sum = r.spin.win + r.free.reduce((a, f) => a + f.win, 0);
        expect(r.m100).toBe(Math.min(sum, SC_CAP_M100));
        expect(r.m100).toBeLessThanOrEqual(SC_CAP_M100);
        if (r.spin.scatters < 4) expect(r.free).toHaveLength(0);
      }
      expect(free).toBeGreaterThan(0);
    });

    it(`${game}: los multiplicadores solo multiplican si hay premio`, () => {
      for (let n = 0; n < 3000; n++) {
        const r = scatterEvaluate(game, floatsFor('m', 'x', n), 9600);
        for (const s of [r.spin, ...r.free]) {
          if (!s.steps.length) expect(s.win).toBe(s.scatterPay);
          if (game === 'huerta' && s === r.spin) expect(s.final.some((c) => multValue(c) > 0) || s.mult > 0).toBe(false);
        }
      }
    });
  }

  it('los números que usa la jugada se pueden volver a pedir para verificar', () => {
    const next = floatsFor('a', 'b', 9);
    const used: number[] = [];
    const r = scatterEvaluate('boveda', () => { const x = next(); used.push(x); return x; }, 9600);
    expect(scatterEvaluate('boveda', floatList(used), 9600)).toEqual(r);
  });
});

describe('Pollito', () => {
  it('el multiplicador sale de la probabilidad de cruzar', () => {
    for (const l of CHICKEN_LEVEL_IDS) {
      const { p, lanes } = CHICKEN_LEVELS[l];
      for (const k of [1, 5, lanes]) {
        expect(chickenMultiplier(l, k, 9800)).toBe(Math.floor(0.98 / Math.pow(1 - p, k) * 100 + 1e-7));
      }
      expect(chickenMultiplier(l, 0, 9800)).toBe(100);
    }
  });

  it('RTP simulado para retiros en distintos carriles', () => {
    for (const l of CHICKEN_LEVEL_IDS) {
      for (const target of [1, 3, 8]) {
        const m = chickenMultiplier(l, target, 9800) / 100;
        const R = floatsFor('pollo', l, target);
        const o = simulate(150_000, () => { const c = chickenCrash(R, l); return c === null || c >= target ? m : 0; });
        expect(o.mean).toBeLessThan(0.98 + o.tol);
        expect(o.mean).toBeGreaterThan(0.97 - o.tol);
      }
    }
  });
});

let app: FastifyInstance;
let db: SqlDriver;
let demo: Client;

beforeAll(async () => {
  ({ app, db } = await makeApp());
  demo = await login(app, 'demo');
  await fund(demo, 500_000);
});
afterAll(() => app.close());

describe('rutas de los juegos nuevos', () => {
  it('Huerta y Bóveda pagan lo que dice la semilla', async () => {
    for (const game of ['huerta', 'boveda'] as const) {
      const r = await demo.post(`/api/games/${game}/spin`, { amount: 1000 });
      expect(r.status).toBe(200);
      const seed = (await db.get<{ server_seed: string; client_seed: string }>('SELECT server_seed, client_seed FROM fair_seeds WHERE active = 1 AND user_id = 1'))!;
      const again = scatterEvaluate(game, floatsFor(seed.server_seed, seed.client_seed, r.json.fair.nonce), r.json.bet.rtpBps ?? 9600);
      expect(r.json.result).toEqual(again);
      expect(r.json.bet.payout).toBe(Math.floor((1000 * again.m100) / 100));
      // la apuesta guarda la versión de la tabla con la que se jugó
      const row = (await db.get<{ params: string }>('SELECT params FROM bets WHERE id = ?', [r.json.bet.id]))!;
      expect(scatterVersionOf(JSON.parse(row.params))).toBe(SCATTER_VERSION);
    }
  });

  it('las apuestas viejas (sin versión) se siguen calculando con la tabla 1', () => {
    expect(scatterVersionOf({})).toBe(1);
    expect(scatterVersionOf(null)).toBe(1);
    expect(scatterVersionOf({ v: 99 })).toBe(1);
    expect(scatterVersionOf({ v: 2 })).toBe(2);
    for (const game of ['huerta', 'boveda'] as const) {
      expect(SCATTER_VERSIONS[1][game].v).toBe(1);
      for (let n = 0; n < 40; n++) {
        const a = scatterEvaluate(game, floatsFor('vieja', 'c', n), 9600, 1);
        const b = scatterEvaluate(game, floatsFor('vieja', 'c', n), 9600, 1);
        expect(a).toEqual(b);
      }
      // las dos versiones dan tableros distintos con la misma semilla en algún caso
      let differs = false;
      for (let n = 0; n < 40 && !differs; n++) differs = JSON.stringify(scatterEvaluate(game, floatsFor('vieja', 'c', n), 9600, 1)) !== JSON.stringify(scatterEvaluate(game, floatsFor('vieja', 'c', n), 9600, 2));
      expect(differs).toBe(true);
    }
  });

  it('Cascada y Rodillos ya no aceptan apuestas', async () => {
    expect((await demo.post('/api/games/cascada/spin', { amount: 1000 })).status).toBe(404);
    expect((await demo.post('/api/games/rodillos/spin', { amount: 1000 })).status).toBe(404);
    const list = (await demo.get('/api/games')).json.games.map((g: { id: string }) => g.id);
    expect(list).toContain('huerta');
    expect(list).toContain('pollito');
    expect(list).not.toContain('cascada');
  });

  it('Pollito: el carril del auto no sale hasta el final y coincide con la semilla', async () => {
    const start = await demo.post('/api/games/pollito/start', { amount: 1000, level: 'extremo' });
    expect(start.status).toBe(200);
    expect(JSON.stringify(start.json)).not.toContain('crash');
    expect((await demo.post('/api/games/pollito/cashout', {})).status).toBe(400);
    const seed = (await db.get<{ server_seed: string; client_seed: string }>('SELECT server_seed, client_seed FROM fair_seeds WHERE active = 1 AND user_id = 1'))!;
    const crash = chickenCrash(floatsFor(seed.server_seed, seed.client_seed, start.json.fair.nonce), 'extremo');
    let last = start;
    for (let i = 0; i < 20 && last.json.state.phase === 'playing'; i++) {
      last = await demo.post('/api/games/pollito/advance', {});
      expect(last.status).toBe(200);
      if (last.json.state.phase === 'playing') expect(JSON.stringify(last.json)).not.toContain('crash');
    }
    expect(last.json.state.phase).toBe('done');
    expect(last.json.state.crash).toBe(crash);
    if (crash !== null) {
      expect(last.json.state.hit).toBe(true);
      expect(last.json.state.step).toBe(crash);
      expect(last.json.bet.payout).toBe(0);
    } else {
      expect(last.json.state.step).toBe(CHICKEN_LEVELS.extremo.lanes);
    }
  });

  it('Pollito: retirar paga el multiplicador del carril', async () => {
    // Se busca una partida donde se puedan cruzar al menos 2 carriles en fácil
    for (let tries = 0; tries < 30; tries++) {
      const start = await demo.post('/api/games/pollito/start', { amount: 1000, level: 'facil' });
      const seed = (await db.get<{ server_seed: string; client_seed: string }>('SELECT server_seed, client_seed FROM fair_seeds WHERE active = 1 AND user_id = 1'))!;
      const crash = chickenCrash(floatsFor(seed.server_seed, seed.client_seed, start.json.fair.nonce), 'facil');
      if (crash !== null && crash < 2) {
        let r = start;
        while (r.json.state.phase === 'playing') r = await demo.post('/api/games/pollito/advance', {});
        continue;
      }
      await demo.post('/api/games/pollito/advance', {});
      const a2 = await demo.post('/api/games/pollito/advance', {});
      expect(a2.json.state.step).toBe(2);
      const out = await demo.post('/api/games/pollito/cashout', {});
      expect(out.json.state.hit).toBe(false);
      expect(out.json.bet.payout).toBe(Math.floor((1000 * a2.json.state.m100) / 100));
      return;
    }
    throw new Error('no salió ninguna partida útil');
  });

  it('Pollito rechaza una dificultad inventada', async () => {
    expect((await demo.post('/api/games/pollito/start', { amount: 1000, level: 'imposible' })).status).toBe(400);
  });
});
