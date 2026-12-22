import type { FloatSource } from '../fair.js';

/**
 * "Cinco rodillos": 5 rodillos × 3 filas y 20 líneas fijas.
 * Una línea paga con 3, 4 o 5 símbolos iguales seguidos desde el rodillo de la izquierda.
 * El comodín (WILD) reemplaza a cualquier símbolo y también paga solo.
 * La apuesta se reparte entre las 20 líneas; los premios se expresan sobre la apuesta de cada línea.
 */
export const LINE_SYMBOLS = ['WILD', 'SEVEN', 'DIAMOND', 'CROWN', 'BELL', 'BAR', 'CHERRY', 'LEMON'] as const;
export type LineSymbol = (typeof LINE_SYMBOLS)[number];
export const LINE_REELS = 5;
export const LINE_ROWS = 3;
export const LINE_COUNT = 20;

export const LINE_LABELS: Record<LineSymbol, string> = {
  WILD: 'Comodín', SEVEN: 'Siete', DIAMOND: 'Diamante', CROWN: 'Corona', BELL: 'Campana', BAR: 'Bar', CHERRY: 'Cereza', LEMON: 'Limón',
};

/** Fila (0 arriba, 2 abajo) que toma cada línea en cada rodillo. */
export const PAYLINES: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
  [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [1, 0, 1, 2, 1],
  [1, 2, 1, 0, 1], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2],
  [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 0, 2, 0, 0], [2, 2, 0, 2, 2], [0, 2, 2, 2, 0],
];

/** Cuántas veces aparece cada símbolo en cada rodillo (30 posiciones por rodillo). */
const COUNTS: Record<LineSymbol, number[]> = {
  WILD: [1, 2, 2, 2, 1],
  SEVEN: [2, 2, 2, 2, 2],
  DIAMOND: [3, 3, 3, 3, 3],
  CROWN: [3, 3, 3, 3, 4],
  BELL: [4, 4, 4, 4, 4],
  BAR: [5, 4, 4, 4, 5],
  CHERRY: [6, 6, 6, 6, 5],
  LEMON: [6, 6, 6, 6, 6],
};
export const LINE_STRIP_LEN = 30;
/** Premio máximo por tirada: 500 veces la apuesta. */
export const LINES_CAP_M100 = 50_000;

/** Arma cada tira repartiendo los símbolos de forma pareja (siempre igual: es parte de las reglas publicadas). */
function buildStrip(reel: number): LineSymbol[] {
  const items: { s: LineSymbol; key: number }[] = [];
  for (const s of LINE_SYMBOLS) {
    const n = COUNTS[s][reel];
    for (let k = 0; k < n; k++) items.push({ s, key: (k + 0.5) / n + LINE_SYMBOLS.indexOf(s) * 0.0137 + reel * 0.071 });
  }
  items.sort((a, b) => (a.key % 1) - (b.key % 1));
  return items.map((x) => x.s);
}
export const LINE_STRIPS: LineSymbol[][] = Array.from({ length: LINE_REELS }, (_, r) => buildStrip(r));

/** Forma de la tabla (en apuestas de línea) antes de ajustarla al RTP. */
const SHAPE: Record<LineSymbol, [number, number, number]> = {
  WILD: [25, 120, 1000],
  SEVEN: [20, 80, 500],
  DIAMOND: [15, 50, 250],
  CROWN: [10, 35, 150],
  BELL: [6, 20, 80],
  BAR: [4, 12, 50],
  CHERRY: [2.5, 8, 30],
  LEMON: [2, 6, 25],
};

/** Símbolo de la línea, cuántos seguidos desde la izquierda y cuántos comodines seguidos al principio. */
function evalLine(syms: readonly LineSymbol[]): { sym: LineSymbol; count: number; wild: number } {
  const base = syms.find((s) => s !== 'WILD') ?? 'WILD';
  let n = 0;
  while (n < syms.length && (syms[n] === base || syms[n] === 'WILD')) n++;
  let w = 0;
  while (w < syms.length && syms[w] === 'WILD') w++;
  return { sym: base, count: n, wild: w };
}

/** Valor de la línea (en unidades de la tabla dada) eligiendo lo que más paga: el símbolo o solo los comodines. */
function linePay(syms: readonly LineSymbol[], table: Record<LineSymbol, number[]>): { sym: LineSymbol; count: number; pay: number } | null {
  const e = evalLine(syms);
  let best: { sym: LineSymbol; count: number; pay: number } | null = null;
  if (e.count >= 3) best = { sym: e.sym, count: e.count, pay: table[e.sym][e.count - 3] };
  if (e.wild >= 3) {
    const p = table.WILD[e.wild - 3];
    if (!best || p > best.pay) best = { sym: 'WILD', count: e.wild, pay: p };
  }
  return best && best.pay > 0 ? best : null;
}

const prob = (reel: number, s: LineSymbol) => COUNTS[s][reel] / LINE_STRIP_LEN;

/** Valor esperado exacto de una línea con la tabla dada (todas las líneas valen lo mismo: cada fila de un rodillo sigue la tira). */
function lineExpectation(table: Record<LineSymbol, number[]>): number {
  let ev = 0;
  const syms: LineSymbol[] = [];
  const rec = (reel: number, p: number) => {
    if (reel === LINE_REELS) { const w = linePay(syms, table); if (w) ev += p * w.pay; return; }
    for (const s of LINE_SYMBOLS) {
      const q = prob(reel, s);
      if (q === 0) continue;
      syms[reel] = s;
      rec(reel + 1, p * q);
    }
  };
  rec(0, 1);
  return ev;
}

const SHAPE_TABLE = SHAPE as unknown as Record<LineSymbol, number[]>;
const SHAPE_EV = lineExpectation(SHAPE_TABLE);
const cache = new Map<number, Record<LineSymbol, number[]>>();

/**
 * Tabla de pagos en centésimas de la apuesta de UNA línea, ajustada al RTP.
 * Como el premio total se divide entre 20 y se redondea para abajo, el RTP real nunca supera al pedido.
 */
export function linesPaytable(rtpBps: number): Record<LineSymbol, number[]> {
  const hit = cache.get(rtpBps);
  if (hit) return hit;
  const lambda = rtpBps / 10000 / SHAPE_EV;
  const out = {} as Record<LineSymbol, number[]>;
  for (const s of LINE_SYMBOLS) out[s] = SHAPE[s].map((v) => Math.floor(v * lambda * 100));
  if (cache.size > 200) cache.clear();
  cache.set(rtpBps, out);
  return out;
}

/** RTP teórico de la tabla (sin contar el redondeo final, que solo lo baja). */
export function linesRtp(rtpBps: number): number {
  return lineExpectation(linesPaytable(rtpBps)) / 100;
}

/** Multiplicador máximo posible (centésimas de la apuesta total): 5 comodines en todas las líneas. */
export function linesMaxM100(rtpBps: number): number {
  return Math.min(LINES_CAP_M100, linesPaytable(rtpBps).WILD[2]);
}

export function linesStops(next: FloatSource): number[] {
  return Array.from({ length: LINE_REELS }, () => Math.floor(next() * LINE_STRIP_LEN));
}

/** Ventana visible: window[rodillo][fila]. */
export function linesWindow(stops: readonly number[]): LineSymbol[][] {
  return stops.map((stop, r) => [0, 1, 2].map((row) => LINE_STRIPS[r][(stop + row) % LINE_STRIP_LEN]));
}

export interface LineWin { line: number; sym: LineSymbol; count: number; pay: number }

/** Evalúa las 20 líneas. pay en centésimas de la apuesta de línea; m100 total = suma / 20 (para abajo). */
export function linesEvaluate(stops: readonly number[], rtpBps: number): { window: LineSymbol[][]; wins: LineWin[]; m100: number } {
  const win = linesWindow(stops);
  const table = linesPaytable(rtpBps);
  const wins: LineWin[] = [];
  PAYLINES.forEach((rows, i) => {
    const w = linePay(rows.map((row, r) => win[r][row]), table);
    if (w) wins.push({ line: i, ...w });
  });
  const sum = wins.reduce((s, w) => s + w.pay, 0);
  return { window: win, wins, m100: Math.min(LINES_CAP_M100, Math.floor(sum / LINE_COUNT)) };
}
