import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { floatsFromBytes, floatList, shuffle } from '../shared/fair.js';
import { floatsFor, floatAt } from '../server/fair.js';
import { payoutFor } from '../shared/money.js';
import { diceMultiplier, diceWinningCombos, diceWins } from '../shared/games/dice.js';
import { ROULETTE_KEYS, WHEEL_ORDER, rouletteCovers, rouletteMultiplier } from '../shared/games/roulette.js';
import { PLINKO_RISKS, plinkoRtp, plinkoTable, plinkoBucket } from '../shared/games/plinko.js';
import { DEFAULT_REEL_STRIP, slotPaytable, slotPrize, slotRtp } from '../shared/games/slots.js';
import { minesMultiplier, minePositions } from '../shared/games/mines.js';
import { CASCADE_CAP_M100, cascadeGroups, cascadePaytable, cascadeRefill, cascadeEvaluate, type CascadeSymbol } from '../shared/games/cascade.js';
import { LINE_STRIPS, PAYLINES, linesEvaluate, linesMaxM100, linesPaytable, linesRtp } from '../shared/games/lines.js';
import { crashMultiplierAt, crashPoint, crashTimeFor } from '../shared/games/crash.js';
import { BAC_PROB, baccaratDeal, baccaratMultipliers, bankerDraws } from '../shared/games/baccarat.js';
import { bjAct, bjFinish, bjMultipliers, BJ_TABLE, bjPublic, bjStart, handTotal } from '../shared/games/blackjack.js';
import { evaluatePoker, pokerDraw, pokerPaytable } from '../shared/games/poker.js';
import { ROULETTE_INSIDE, isRouletteKey, rouletteMultiplier as rMult } from '../shared/games/roulette.js';

describe('provably fair', () => {
  it('convierte 4 bytes en un número de [0, 1) igual que Stake', () => {
    expect(floatsFromBytes(new Uint8Array([0, 0, 0, 0]))[0]).toBe(0);
    expect(floatsFromBytes(new Uint8Array([128, 0, 0, 0]))[0]).toBe(0.5);
    expect(floatsFromBytes(new Uint8Array([255, 255, 255, 255]))[0]).toBeLessThan(1);
  });

  it('usa HMAC-SHA256(semillaServidor, "cliente:nonce:ronda") y pasa de ronda cada 8 números', () => {
    const next = floatsFor('server-seed', 'client-seed', 5);
    const first9 = Array.from({ length: 9 }, () => next());
    const r0 = floatsFromBytes(createHmac('sha256', 'server-seed').update('client-seed:5:0').digest());
    const r1 = floatsFromBytes(createHmac('sha256', 'server-seed').update('client-seed:5:1').digest());
    expect(first9.slice(0, 8)).toEqual(r0);
    expect(first9[8]).toBe(r1[0]);
    expect(floatAt('server-seed', 'client-seed', 5, 8)).toBe(r1[0]);
  });

  it('es determinista y distinto con otro nonce', () => {
    const a = floatsFor('s', 'c', 1)(), b = floatsFor('s', 'c', 1)(), c = floatsFor('s', 'c', 2)();
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('la mezcla no pierde ni repite elementos', () => {
    const out = shuffle([...Array(52).keys()], floatsFor('s', 'c', 0));
    expect(new Set(out).size).toBe(52);
  });
});

describe('dados', () => {
  it('probabilidades y pagos', () => {
    expect(diceWinningCombos({ type: 'under7' })).toBe(15);
    expect(diceWinningCombos({ type: 'seven' })).toBe(6);
    expect(diceWinningCombos({ type: 'doubles' })).toBe(6);
    expect(diceWinningCombos({ type: 'sum', value: 2 })).toBe(1);
    expect(diceMultiplier({ type: 'seven' }, 9800)).toBe(588); // 0,98 × 6
    expect(diceMultiplier({ type: 'sum', value: 12 }, 9800)).toBe(3528);
    expect(diceWins({ type: 'over7' }, 6, 2)).toBe(true);
    expect(diceWins({ type: 'over7' }, 5, 2)).toBe(false);
  });
});

describe('ruleta', () => {
  it('con RTP 97,30% paga 36x, 3x y 2x como una ruleta europea', () => {
    expect(rouletteMultiplier('n17', 9730)).toBe(3600);
    expect(rouletteMultiplier('dozen2', 9730)).toBe(300);
    expect(rouletteMultiplier('col3', 9730)).toBe(300);
    expect(rouletteMultiplier('red', 9730)).toBe(200);
  });
  it('el 0 hace perder las apuestas sencillas', () => {
    for (const k of ['red', 'black', 'even', 'odd', 'low', 'high', 'col1', 'dozen1']) expect(rouletteCovers(k, 0)).toBe(false);
  });
  it('cada casilla cubre los números correctos', () => {
    expect(ROULETTE_KEYS).toHaveLength(49 + 108);
    const count = (k: string) => Array.from({ length: 37 }, (_, n) => n).filter((n) => rouletteCovers(k, n)).length;
    expect(count('red')).toBe(18);
    expect(count('col2')).toBe(12);
    expect(count('n0')).toBe(1);
    expect(new Set(WHEEL_ORDER).size).toBe(37);
  });
});

describe('plinko', () => {
  it('todas las tablas son simétricas y su RTP queda justo por debajo del objetivo', () => {
    for (let rows = 8; rows <= 16; rows++) for (const risk of PLINKO_RISKS) {
      const t = plinkoTable(rows, risk, 9800);
      expect(t).toHaveLength(rows + 1);
      expect(t).toEqual([...t].reverse());
      const rtp = plinkoRtp(rows, risk, 9800);
      expect(rtp).toBeLessThanOrEqual(0.98);
      expect(rtp).toBeGreaterThan(0.97);
    }
  });
  it('riesgo alto con 16 filas paga mucho en las puntas', () => {
    const t = plinkoTable(16, 'high', 9800);
    expect(t[0]).toBeGreaterThanOrEqual(50000);
    expect(t[8]).toBeLessThan(100);
  });
  it('el casillero es la cantidad de rebotes a la derecha', () => {
    expect(plinkoBucket([1, 0, 1, 1, 0, 0, 0, 1])).toBe(4);
  });
});

describe('tragamonedas', () => {
  it('la tabla se normaliza al RTP con cualquier tira válida', () => {
    expect(slotRtp(DEFAULT_REEL_STRIP, 9600)).toBeLessThanOrEqual(0.96);
    expect(slotRtp(DEFAULT_REEL_STRIP, 9600)).toBeGreaterThan(0.955);
    const other = ['SEVEN', 'SEVEN', 'BAR', 'BAR', 'BAR', 'CHERRY', 'CHERRY', 'BELL', 'BELL', 'DIAMOND', 'SPADE', 'CHERRY'] as any;
    expect(slotRtp(other, 9000)).toBeGreaterThan(0.895);
  });
  it('detecta premios', () => {
    expect(slotPrize(['SPADE', 'SPADE', 'SPADE'])).toBe('SPADE-3');
    expect(slotPrize(['CHERRY', 'BAR', 'CHERRY'])).toBe('CHERRY-2');
    expect(slotPrize(['CHERRY', 'BAR', 'BELL'])).toBe(null);
    const t = slotPaytable(DEFAULT_REEL_STRIP, 9600);
    expect(t['SPADE-3']).toBeGreaterThan(t['SEVEN-3']);
  });
});

describe('cascada', () => {
  const T: CascadeSymbol = 'TOPAZ', R: CascadeSymbol = 'RUBY', E: CascadeSymbol = 'EMERALD', S: CascadeSymbol = 'SAPPHIRE';
  it('encuentra grupos de 5 o más unidos por los lados (no en diagonal)', () => {
    const grid = [
      T, T, T, R, S,
      E, S, T, R, E,
      S, E, T, S, R,
      R, S, E, R, S,
      E, R, S, E, R,
    ];
    const g = cascadeGroups(grid);
    expect(g).toEqual([{ sym: T, cells: [0, 1, 2, 7, 12] }]);
    // en diagonal no se une: cuatro en escalera no forman grupo
    const diag = [T, R, E, S, R, E, T, R, E, S, S, E, T, R, E, R, S, E, T, R, E, R, S, E, S];
    expect(cascadeGroups(diag)).toEqual([]);
  });
  it('los ganadores caen y entran nuevos desde arriba', () => {
    const grid = Array.from({ length: 25 }, (_, i) => (['TOPAZ', 'RUBY', 'EMERALD', 'SAPPHIRE', 'AMETHYST'] as CascadeSymbol[])[i % 5]);
    // se saca la fila de abajo de la columna 0 y la del medio de la columna 1
    const out = cascadeRefill(grid, new Set([20, 11]), floatList([0.995, 0.0]));
    expect(out[0]).toBe('CROWN'); // nuevo arriba en la columna 0
    expect(out[20]).toBe(grid[15]); // lo que estaba arriba bajó una fila
    expect(out[1]).toBe('TOPAZ'); // nuevo arriba en la columna 1
    expect(out[21]).toBe(grid[21]); // lo de abajo del hueco no se mueve
  });
  it('mismas semillas, mismo resultado; pagos ordenados y con tope', () => {
    const a = cascadeEvaluate(floatsFor('s', 'c', 7), 9600);
    const b = cascadeEvaluate(floatsFor('s', 'c', 7), 9600);
    expect(a).toEqual(b);
    const t = cascadePaytable(9600);
    expect(t.CROWN[0]).toBeGreaterThan(t.DIAMOND[0]);
    expect(t.TOPAZ[10]).toBeGreaterThan(t.TOPAZ[0]);
    let worst = 0;
    for (let n = 0; n < 3000; n++) worst = Math.max(worst, cascadeEvaluate(floatsFor('x', 'y', n), 9600).m100);
    expect(worst).toBeLessThanOrEqual(CASCADE_CAP_M100);
  });
});

describe('cascada: lo que se muestra es lo que se paga', () => {
  it('en 3000 tiradas cada grupo es de un solo símbolo, unido por los lados, de 5 o más, y no quedan grupos sin pagar', () => {
    for (let n = 0; n < 3000; n++) {
      const r = cascadeEvaluate(floatsFor('srv', 'cli', n), 9600);
      let sum = 0;
      for (const st of r.steps) {
        for (const g of st.groups) {
          expect(g.cells.length).toBeGreaterThanOrEqual(5);
          expect(g.cells.every((c) => st.grid[c] === g.sym)).toBe(true);
          // conectado por los lados
          const set = new Set(g.cells), seen = new Set([g.cells[0]]), stack = [g.cells[0]];
          while (stack.length) {
            const c = stack.pop()!;
            for (const d of [c - 5, c + 5, c % 5 ? c - 1 : -1, c % 5 < 4 ? c + 1 : -1]) if (set.has(d) && !seen.has(d)) { seen.add(d); stack.push(d); }
          }
          expect(seen.size).toBe(g.cells.length);
          sum += g.m100;
        }
        // las celdas de grupos distintos no se pisan
        const all = st.groups.flatMap((g) => g.cells);
        expect(new Set(all).size).toBe(all.length);
      }
      expect(cascadeGroups(r.final)).toEqual([]);
      expect(r.m100).toBe(Math.min(sum, CASCADE_CAP_M100));
    }
  });
});

describe('rodillos', () => {
  it('en 5000 tiradas cada línea premiada tiene exactamente los símbolos que dice', () => {
    for (let n = 0; n < 5000; n++) {
      const stops = [0, 1, 2, 3, 4].map((r) => Math.floor(floatsFor('a', 'b', n * 5 + r)() * 30));
      const e = linesEvaluate(stops, 9600);
      let sum = 0;
      for (const w of e.wins) {
        const syms = PAYLINES[w.line].map((row, r) => e.window[r][row]);
        expect(syms.slice(0, w.count).every((s) => s === w.sym || s === 'WILD')).toBe(true);
        if (w.sym === 'WILD') expect(syms.slice(0, w.count).every((s) => s === 'WILD')).toBe(true);
        if (w.count < 5 && w.sym !== 'WILD') expect(syms[w.count] === w.sym || syms[w.count] === 'WILD').toBe(false);
        sum += w.pay;
      }
      expect(e.m100).toBe(Math.min(50_000, Math.floor(sum / 20)));
    }
  });

  it('20 líneas distintas y tiras de 30', () => {
    expect(new Set(PAYLINES.map((l) => l.join(''))).size).toBe(20);
    expect(LINE_STRIPS.every((s) => s.length === 30)).toBe(true);
  });
  it('la tabla exacta nunca supera el RTP', () => {
    expect(linesRtp(9600)).toBeLessThanOrEqual(0.96);
    expect(linesRtp(9600)).toBeGreaterThan(0.955);
    expect(linesRtp(9000)).toBeLessThanOrEqual(0.9);
    expect(linesMaxM100(9600)).toBeLessThanOrEqual(50_000);
  });
  it('paga desde la izquierda y el comodín reemplaza', () => {
    const t = linesPaytable(9600);
    // Busca paradas donde la fila del medio sea X X X ? ? con X fijo, armando la ventana a mano
    const find = (want: (string | null)[]) => {
      const stops: number[] = [];
      for (let r = 0; r < 5; r++) {
        const s = want[r];
        const i = s === null ? 0 : LINE_STRIPS[r].findIndex((_, k) => LINE_STRIPS[r][(k + 1) % 30] === s);
        if (i < 0) return null;
        stops.push(i);
      }
      return stops;
    };
    const st = find(['BELL', 'WILD', 'BELL', null, null])!;
    const e = linesEvaluate(st, 9600);
    const mid = e.wins.find((w) => w.line === 0)!;
    expect(mid.sym).toBe('BELL');
    expect(mid.count).toBeGreaterThanOrEqual(3);
    expect(mid.pay).toBe(t.BELL[mid.count - 3]);
    // si el primer rodillo no coincide, la línea del medio no paga aunque haya 3 iguales después
    const st2 = find(['LEMON', 'BELL', 'BELL', 'BELL', null])!;
    const e2 = linesEvaluate(st2, 9600);
    const mid2 = e2.wins.find((w) => w.line === 0);
    expect(mid2 === undefined || mid2.sym === 'LEMON' || mid2.sym === 'WILD').toBe(true);
  });
});

describe('minas', () => {
  it('multiplicador = RTP / probabilidad de sobrevivir', () => {
    expect(minesMultiplier(1, 1, 10000)).toBe(104); // 25/24
    expect(minesMultiplier(3, 1, 9800)).toBe(111);
    expect(minesMultiplier(24, 1, 9800)).toBe(2450);
  });
  it('las minas son distintas y dentro del tablero', () => {
    const pos = minePositions(floatsFor('a', 'b', 0), 10);
    expect(new Set(pos).size).toBe(10);
    expect(Math.max(...pos)).toBeLessThan(25);
  });
});

describe('crash', () => {
  it('el punto respeta el RTP en la cola: P(≥x) = RTP/x', () => {
    expect(crashPoint(floatList([0]), 9700)).toBe(100); // explota en 1,00x
    expect(crashPoint(floatList([0.5]), 9700)).toBe(194);
    expect(crashPoint(floatList([0.999999]), 9700)).toBe(100000); // tope 1000x
  });
  it('tiempo y multiplicador son inversos', () => {
    for (const m of [101, 150, 200, 1000, 50000]) {
      expect(crashMultiplierAt(crashTimeFor(m))).toBeGreaterThanOrEqual(m);
      expect(crashMultiplierAt(crashTimeFor(m) - 5)).toBeLessThan(m + 1);
    }
  });
});

describe('baccarat', () => {
  it('probabilidades exactas con mazo infinito', () => {
    expect(BAC_PROB.player + BAC_PROB.banker + BAC_PROB.tie).toBeCloseTo(1, 10);
    expect(BAC_PROB.banker).toBeCloseTo(0.4584, 3);
    expect(BAC_PROB.player).toBeCloseTo(0.4461, 3);
    expect(BAC_PROB.tie).toBeCloseTo(0.0955, 3);
  });
  it('con RTP 98,94% la banca paga 1,95x y el punto 2x', () => {
    const m = baccaratMultipliers(9894);
    expect(m.banker).toBe(195);
    expect(m.player).toBeGreaterThanOrEqual(199);
    expect(m.player).toBeLessThanOrEqual(201);
  });
  it('regla de tercera carta de la banca', () => {
    expect(bankerDraws(3, 8)).toBe(false);
    expect(bankerDraws(6, 6)).toBe(true);
    expect(bankerDraws(6, null)).toBe(false);
    expect(bankerDraws(5, null)).toBe(true);
  });
  it('reparte entre 4 y 6 cartas', () => {
    for (let n = 0; n < 200; n++) {
      const o = baccaratDeal(floatsFor('x', 'y', n));
      expect(o.order.length).toBeGreaterThanOrEqual(4);
      expect(o.order.length).toBeLessThanOrEqual(6);
    }
  });
});

describe('blackjack', () => {
  const deck = (cards: string[]) => (k: number) => cards[k];
  it('blackjack del jugador paga 3:2 (ajustado por RTP)', () => {
    const s = bjStart(1000, deck(['AS', '9H', 'KD', '7C']));
    expect(s.phase).toBe('done');
    expect(bjFinish(s, deck(['AS', '9H', 'KD', '7C']), 200, 250)).toBe(2500);
  });
  it('la carta tapada no se muestra mientras se juega', () => {
    const s = bjStart(1000, deck(['9S', '10H', '7D', '7C']));
    expect(bjPublic(s).dealer).toEqual(['10H', null]);
    expect(JSON.stringify(bjPublic(s))).not.toContain('7C');
  });
  it('el crupier se planta con 17 blando', () => {
    const cards = ['10S', '6H', '8D', 'AC', '5H'];
    const s = bjStart(100, deck(cards));
    bjAct(s, 'stand', deck(cards));
    bjFinish(s, deck(cards), 200, 250);
    expect(handTotal(s.dealer).total).toBe(17);
    expect(s.dealer).toHaveLength(2);
    expect(s.hands[0].result).toBe('win');
  });
  it('dividir ases da una sola carta a cada mano', () => {
    const cards = ['AS', '9H', 'AD', '7C', 'KD', '5S', '10C'];
    const s = bjStart(100, deck(cards));
    bjAct(s, 'split', deck(cards));
    expect(s.phase).toBe('done');
    expect(s.hands.map((h) => h.cards.length)).toEqual([2, 2]);
  });
  it('doblar duplica la apuesta y da una carta', () => {
    const cards = ['6S', '9H', '5D', '7C', '10D', '10S'];
    const s = bjStart(100, deck(cards));
    bjAct(s, 'double', deck(cards));
    expect(s.hands[0].bet).toBe(200);
    expect(bjFinish(s, deck(cards), 200, 250)).toBe(400);
  });
  it('los multiplicadores bajan con el RTP', () => {
    expect(bjMultipliers(9950)).toEqual({ win: 199, blackjack: 248 }); // a 2,00x pagaría 99,51%: más que el máximo
    expect(bjMultipliers(9500).win).toBeLessThan(199);
    // Jugando perfecto, el RTP real nunca pasa el configurado (tabla calculada en forma exacta)
    for (let r = 8500; r <= 9950; r += 5) {
      const m = bjMultipliers(r);
      const row = BJ_TABLE.find((x) => x[1] === m.win && x[2] === m.blackjack)!;
      expect(row[0]).toBeLessThanOrEqual(r);
    }
  });
});

describe('póker', () => {
  it('evalúa las manos', () => {
    expect(evaluatePoker(['10S', 'JS', 'QS', 'KS', 'AS'])).toBe('ROYAL_FLUSH');
    expect(evaluatePoker(['AS', '2S', '3S', '4S', '5S'])).toBe('STRAIGHT_FLUSH');
    expect(evaluatePoker(['9H', '9S', '9D', '9C', '2S'])).toBe('FOUR_KIND');
    expect(evaluatePoker(['9H', '9S', '9D', '2C', '2S'])).toBe('FULL_HOUSE');
    expect(evaluatePoker(['2H', '7H', '9H', 'JH', 'KH'])).toBe('FLUSH');
    expect(evaluatePoker(['AS', '2H', '3D', '4C', '5S'])).toBe('STRAIGHT');
    expect(evaluatePoker(['10H', 'JS', 'QD', 'KC', 'AS'])).toBe('STRAIGHT');
    expect(evaluatePoker(['7H', '7S', '7D', '2C', 'KS'])).toBe('THREE_KIND');
    expect(evaluatePoker(['7H', '7S', '2D', '2C', 'KS'])).toBe('TWO_PAIR');
    expect(evaluatePoker(['JH', 'JS', '2D', '3C', '9S'])).toBe('JACKS_OR_BETTER');
    expect(evaluatePoker(['10H', '10S', '2D', '3C', '9S'])).toBe(null);
  });
  it('los reemplazos salen en orden del mazo', () => {
    const deck = ['AS', '2S', '3S', '4S', '5S', '6S', '7S', '8S'];
    expect(pokerDraw(deck, [true, false, true, false, true])).toEqual(['AS', '6S', '3S', '7S', '5S']);
  });
  it('la tabla 9/6 se escala con el RTP', () => {
    expect(pokerPaytable(9954).FULL_HOUSE).toBe(900);
    // el par de J o más siempre devuelve lo apostado; la ventaja sale de las demás manos
    expect(pokerPaytable(9500).JACKS_OR_BETTER).toBe(100);
    expect(pokerPaytable(9800).JACKS_OR_BETTER).toBe(100);
    expect(pokerPaytable(9500).FULL_HOUSE).toBeLessThan(900);
  });
});

describe('pagos', () => {
  it('nunca pierde precisión con montos grandes', () => {
    expect(payoutFor(100_000_000, 100_000)).toBe(100_000_000_000);
    expect(payoutFor(333, 150)).toBe(499);
  });
});

describe('ruleta: apuestas entre números', () => {
  it('están todas las de la ruleta europea (108) y pagan lo clásico con RTP 97,30%', () => {
    expect(Object.keys(ROULETTE_INSIDE)).toHaveLength(108);
    expect(rMult('s17_20', 9730)).toBe(1800); // caballo
    expect(rMult('t13', 9730)).toBe(1200); // transversal
    expect(rMult('q17', 9730)).toBe(900); // cuadro
    expect(rMult('l13', 9730)).toBe(600); // seisena
    expect(rMult('q0', 9730)).toBe(900); // primeros cuatro
  });
  it('cubren los números correctos y rechazan combinaciones que no existen', () => {
    expect(rouletteCovers('q17', 21)).toBe(true);
    expect(rouletteCovers('q17', 19)).toBe(false);
    expect(rouletteCovers('s0_3', 0)).toBe(true);
    expect(isRouletteKey('s3_4')).toBe(false); // 3 y 4 no son vecinos en el paño
    expect(isRouletteKey('q3')).toBe(false);
    expect(isRouletteKey('s1_4')).toBe(true);
  });
  it('el retorno de cada apuesta es el mismo (37 números, RTP del juego)', () => {
    for (const [k, nums] of Object.entries(ROULETTE_INSIDE)) expect(Math.abs((rMult(k, 9730) * nums.length) / 37 - 97.3)).toBeLessThan(0.1);
  });
});
