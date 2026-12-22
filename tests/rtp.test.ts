/**
 * RTP simulado: se juegan muchas rondas con números aleatorios y se compara el retorno observado con el objetivo.
 * Tolerancia: 4 desvíos estándar de la media (falla por azar con probabilidad < 0,01%).
 */
import { describe, expect, it } from 'vitest';
import { floatList, type FloatSource } from '../shared/fair.js';
import { drawInfinite } from '../shared/cards.js';
import { diceMultiplier, diceRoll, diceWins, type DiceBet } from '../shared/games/dice.js';
import { rouletteCovers, rouletteMultiplier, rouletteSpin } from '../shared/games/roulette.js';
import { plinkoBucket, plinkoPath, plinkoTable } from '../shared/games/plinko.js';
import { DEFAULT_REEL_STRIP, slotPaytable, slotPrize, slotStops } from '../shared/games/slots.js';
import { minePositions, minesMultiplier } from '../shared/games/mines.js';
import { cascadeEvaluate } from '../shared/games/cascade.js';
import { linesEvaluate, linesStops } from '../shared/games/lines.js';
import { scatterEvaluate } from '../shared/games/scatter.js';
import { crashPoint } from '../shared/games/crash.js';
import { baccaratDeal, baccaratMultipliers, baccaratPayout, type BacSide } from '../shared/games/baccarat.js';
import { bjAct, bjFinish, bjMultipliers, bjStart } from '../shared/games/blackjack.js';
import { basicStrategy } from '../scripts/sim-blackjack.js';

const R: FloatSource = Math.random;

function simulate(n: number, round: () => number) {
  let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) {
    const x = round();
    s += x;
    s2 += x * x;
  }
  const mean = s / n;
  const sd = Math.sqrt(Math.max(s2 / n - mean * mean, 0));
  return { mean, tol: (4 * sd) / Math.sqrt(n) };
}

function expectRtp(observed: { mean: number; tol: number }, target: number, roundingGap = 0.01) {
  expect(observed.mean).toBeLessThan(target + observed.tol);
  expect(observed.mean).toBeGreaterThan(target - roundingGap - observed.tol);
}

describe('RTP simulado', () => {
  it('dados', () => {
    for (const bet of [{ type: 'under7' }, { type: 'seven' }, { type: 'doubles' }, { type: 'sum', value: 3 }] as DiceBet[]) {
      const m = diceMultiplier(bet, 9800);
      expectRtp(simulate(200_000, () => { const [a, b] = diceRoll(R); return diceWins(bet, a, b) ? m / 100 : 0; }), 0.98);
    }
  });

  it('ruleta (rojo y pleno)', () => {
    for (const key of ['red', 'n7', 'dozen3']) {
      const m = rouletteMultiplier(key, 9730);
      expectRtp(simulate(300_000, () => (rouletteCovers(key, rouletteSpin(R)) ? m / 100 : 0)), 0.973);
    }
  });

  it('plinko (8 y 16 filas, todos los riesgos)', () => {
    for (const rows of [8, 12, 16]) for (const risk of ['low', 'medium', 'high'] as const) {
      const t = plinkoTable(rows, risk, 9800);
      expectRtp(simulate(200_000, () => t[plinkoBucket(plinkoPath(R, rows))] / 100), 0.98, 0.012);
    }
  });

  it('tragamonedas', () => {
    const pay = slotPaytable(DEFAULT_REEL_STRIP, 9600);
    expectRtp(simulate(400_000, () => {
      const p = slotPrize(slotStops(R).map((i) => DEFAULT_REEL_STRIP[i]));
      return p ? pay[p] / 100 : 0;
    }), 0.96);
  });

  it('cascada (5 × 5 por grupos)', () => {
    expectRtp(simulate(300_000, () => cascadeEvaluate(R, 9600).m100 / 100), 0.96, 0.012);
  });

  it('huerta y bóveda (6 × 5, paga en cualquier lugar)', () => {
    // Mucha variación (tiradas gratis): la tolerancia sale del desvío. La calibración fina se hizo con 20 M de jugadas.
    for (const g of ['huerta', 'boveda'] as const) expectRtp(simulate(200_000, () => scatterEvaluate(g, R, 9600).m100 / 100), 0.96, 0.01);
  }, 120_000);

  it('rodillos (20 líneas)', () => {
    expectRtp(simulate(300_000, () => linesEvaluate(linesStops(R), 9600).m100 / 100), 0.96, 0.012);
  });

  it('minas (estrategia al azar: retira después de 1 a 6 casillas)', () => {
    expectRtp(simulate(200_000, () => {
      const mines = 1 + Math.floor(Math.random() * 10);
      const pos = new Set(minePositions(R, mines));
      const want = 1 + Math.floor(Math.random() * 6);
      const order = [...Array(25).keys()].sort(() => Math.random() - 0.5);
      let k = 0;
      for (const t of order) {
        if (k === want) break;
        if (pos.has(t)) return 0;
        k++;
      }
      return minesMultiplier(mines, k, 9800) / 100;
    }), 0.98);
  });

  it('crash (retiro automático en 2x y en 10x)', () => {
    for (const target of [200, 1000]) {
      expectRtp(simulate(300_000, () => (crashPoint(floatList([Math.random()]), 9700) >= target ? target / 100 : 0)), 0.97);
    }
  });

  it('baccarat (las tres apuestas tienen el mismo RTP)', () => {
    const m = baccaratMultipliers(9800);
    for (const side of ['player', 'banker', 'tie'] as BacSide[]) {
      expectRtp(simulate(300_000, () => baccaratPayout(side, 10000, baccaratDeal(R).winner, m) / 10000), 0.98);
    }
  });

  it('blackjack con estrategia básica (RTP objetivo 99%)', () => {
    const m = bjMultipliers(9900);
    let staked = 0, returned = 0;
    for (let i = 0; i < 400_000; i++) {
      const cards: string[] = [];
      const at = (k: number) => { while (cards.length <= k) cards.push(drawInfinite(Math.random())); return cards[k]; };
      const s = bjStart(10000, at);
      while (s.phase === 'player') bjAct(s, basicStrategy(s), at);
      returned += bjFinish(s, at, m.win, m.blackjack);
      staked += s.hands.reduce((a, h) => a + h.bet, 0);
    }
    expect(Math.abs(returned / staked - 0.99)).toBeLessThan(0.008);
  });
});
