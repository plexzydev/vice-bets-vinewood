import type { FloatSource } from '../fair.js';

/**
 * Tragamonedas "paga en cualquier lugar" de 6 columnas × 5 filas (Huerta y Bóveda).
 *
 * - Paga cada símbolo que aparezca 8 o más veces en el tablero, esté donde esté.
 * - Los ganadores desaparecen, lo de arriba cae y entran símbolos nuevos desde arriba. Se repite
 *   mientras haya premios (como mucho 30 caídas por tirada).
 * - El símbolo especial (sol / caja fuerte) no desaparece: con 4 o más en pantalla da tiradas gratis.
 * - Las fichas multiplicadoras tampoco desaparecen. Al terminar las caídas, si la tirada ganó, el premio
 *   se multiplica por la suma de las fichas en pantalla (Huerta: solo en tiradas gratis; Bóveda: siempre,
 *   y en tiradas gratis la suma se va acumulando).
 *
 * Orden de los números: cada casilla usa un número para el símbolo y, si es ficha multiplicadora, otro
 * para su valor. Primero se llena el tablero fila por fila (arriba a abajo, izquierda a derecha); en cada
 * caída, columna por columna de izquierda a derecha, las casillas nuevas de arriba hacia abajo. Las tiradas
 * gratis siguen con los números que vienen después.
 *
 * Casillas: índice = fila * 6 + columna, fila 0 arriba. Cada casilla es un código: una letra para los
 * símbolos que pagan, 'Z' para el especial y 'x' + valor para una ficha multiplicadora ("x10").
 */
export const SC_COLS = 6;
export const SC_ROWS = 5;
export const SC_CELLS = SC_COLS * SC_ROWS;
export const SC_MIN = 8;
export const SC_MAX_STEPS = 30;
/** Tope de tiradas gratis por jugada (contando las que se suman). */
export const SC_MAX_FREE = 50;
/** Premio máximo por jugada: 5.000 veces la apuesta. */
export const SC_CAP_M100 = 500_000;

export type ScatterGame = 'huerta' | 'boveda';

export interface ScatterConfig {
  id: ScatterGame;
  /** Versión de la tabla: cada apuesta guarda la suya (params.v) para poder verificarla siempre. */
  v: number;
  /** Símbolos que pagan, de menor a mayor premio: código de una letra y nombre. */
  symbols: { code: string; name: string }[];
  /** Forma de la tabla (en apuestas) por símbolo para 8–9, 10–11 y 12 o más. */
  shape: Record<string, [number, number, number]>;
  /** Pago del especial con 4, 5 y 6 o más en pantalla (en la tirada normal). */
  scatterShape: [number, number, number];
  /** Probabilidad (sobre 10.000) de cada símbolo por casilla, en tirada normal y gratis. */
  weights: { base: Record<string, number>; free: Record<string, number> };
  /** Valores de las fichas multiplicadoras y su peso. */
  multValues: number[];
  multWeights: number[];
  freeSpins: number;
  retrigger: { min: number; spins: number };
  /** Bóveda: en tiradas gratis la suma de fichas se acumula. */
  accumulate: boolean;
  /** Valor esperado de la forma por jugada, medido con simulación (ver scripts/calibrate-scatter.ts). */
  shapeEv: number;
}

const W = (o: Record<string, number>) => o;

/** Versión 1 (hasta diciembre de 2026): más volátil. Se conserva para verificar las apuestas viejas. */
export const HUERTA_V1: ScatterConfig = {
  id: 'huerta',
  v: 1,
  symbols: [
    { code: 'L', name: 'Limón' }, { code: 'B', name: 'Banana' }, { code: 'U', name: 'Uva' }, { code: 'C', name: 'Ciruela' },
    { code: 'M', name: 'Manzana' }, { code: 'N', name: 'Naranja' }, { code: 'S', name: 'Sandía' }, { code: 'F', name: 'Frutilla' }, { code: 'A', name: 'Ananá' },
  ],
  shape: {
    L: [0.25, 0.75, 2], B: [0.4, 0.9, 4], U: [0.5, 1, 5], C: [0.8, 1.2, 8], M: [1, 1.5, 10],
    N: [1.5, 2, 12], S: [2, 5, 15], F: [2.5, 10, 25], A: [10, 25, 50],
  },
  scatterShape: [3, 5, 100],
  weights: {
    base: W({ L: 1700, B: 1600, U: 1450, C: 1300, M: 1150, N: 950, S: 800, F: 600, A: 250, Z: 200 }),
    free: W({ L: 1680, B: 1580, U: 1430, C: 1280, M: 1130, N: 940, S: 790, F: 590, A: 250, Z: 130, x: 420 }),
  },
  multValues: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 50, 100],
  multWeights: [200, 180, 150, 110, 90, 70, 55, 40, 30, 25, 20, 15, 10],
  freeSpins: 10,
  retrigger: { min: 3, spins: 5 },
  accumulate: false,
  // medido: 0,476992 ± 0,00086 (20,4 M jugadas); +2 desvíos de margen
  shapeEv: 0.4787,
};

export const BOVEDA_V1: ScatterConfig = {
  id: 'boveda',
  v: 1,
  symbols: [
    { code: 'R', name: 'Ficha roja' }, { code: 'A', name: 'Ficha azul' }, { code: 'V', name: 'Ficha verde' }, { code: 'N', name: 'Corona' },
    { code: 'I', name: 'Anillo' }, { code: 'W', name: 'Reloj' }, { code: 'L', name: 'Lingote' }, { code: 'D', name: 'Diamante' }, { code: 'M', name: 'Maletín' },
  ],
  shape: {
    R: [0.25, 0.75, 2], A: [0.4, 0.9, 4], V: [0.5, 1, 5], N: [0.8, 1.2, 8], I: [1, 1.5, 10],
    W: [1.5, 2, 12], L: [2, 5, 15], D: [2.5, 10, 25], M: [10, 25, 50],
  },
  scatterShape: [3, 5, 100],
  weights: {
    base: W({ R: 1700, A: 1600, V: 1450, N: 1300, I: 1150, W: 950, L: 800, D: 600, M: 250, Z: 200, x: 110 }),
    free: W({ R: 1680, A: 1580, V: 1430, N: 1280, I: 1130, W: 940, L: 790, D: 590, M: 250, Z: 120, x: 260 }),
  },
  multValues: [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 50, 100],
  multWeights: [300, 200, 150, 100, 80, 60, 40, 25, 15, 12, 8, 6, 4],
  freeSpins: 15,
  retrigger: { min: 3, spins: 5 },
  accumulate: true,
  // medido: 1,195060 ± 0,0021 (20,4 M jugadas); +2 desvíos de margen
  shapeEv: 1.1993,
};

/**
 * Versión 2: paga más seguido y con premios medianos (menos peso en los premios enormes y raros).
 * Mismo RTP: la casa gana lo mismo en promedio, pero el saldo del jugador baja mucho más despacio.
 */
export const HUERTA: ScatterConfig = {
  ...HUERTA_V1,
  v: 2,
  shape: {
    L: [1, 1.5, 3], B: [1, 1.6, 3.5], U: [1.1, 1.8, 4], C: [1.2, 2, 5], M: [1.4, 2.5, 6],
    N: [1.6, 3, 8], S: [2, 4, 10], F: [3, 6, 15], A: [5, 12, 30],
  },
  scatterShape: [2, 4, 30],
  weights: {
    base: W({ L: 2000, B: 1800, U: 1550, C: 1300, M: 1100, N: 900, S: 700, F: 500, A: 220, Z: 185 }),
    free: W({ L: 1980, B: 1780, U: 1530, C: 1280, M: 1080, N: 890, S: 690, F: 490, A: 220, Z: 110, x: 320 }),
  },
  multWeights: [260, 220, 170, 120, 90, 60, 40, 25, 15, 10, 6, 3, 1],
  // medido: 1,257606 ± 0,0012 (20,4 M jugadas); +2 desvíos de margen
  shapeEv: 1.2601,
};

export const BOVEDA: ScatterConfig = {
  ...BOVEDA_V1,
  v: 2,
  shape: {
    R: [1.3, 2, 3], A: [1.3, 2, 3.5], V: [1.4, 2.2, 4], N: [1.5, 2.5, 5], I: [1.6, 2.8, 6],
    W: [1.8, 3.2, 8], L: [2.2, 4, 10], D: [3, 6, 15], M: [5, 12, 30],
  },
  scatterShape: [2, 4, 30],
  weights: {
    base: W({ R: 2000, A: 1800, V: 1550, N: 1300, I: 1100, W: 900, L: 700, D: 500, M: 220, Z: 175, x: 60 }),
    free: W({ R: 1980, A: 1780, V: 1530, N: 1280, I: 1080, W: 890, L: 690, D: 490, M: 220, Z: 100, x: 160 }),
  },
  multWeights: [600, 250, 120, 50, 25, 12, 6, 3, 1.5, 1, 0.5, 0.3, 0.1],
  // medido: 2,361106 ± 0,0029 (20,4 M jugadas); +2 desvíos de margen
  shapeEv: 2.3669,
};

export const SCATTER_VERSION = 2;
export const SCATTER_VERSIONS: Record<number, Record<ScatterGame, ScatterConfig>> = {
  1: { huerta: HUERTA_V1, boveda: BOVEDA_V1 },
  2: { huerta: HUERTA, boveda: BOVEDA },
};
/** Tablas vigentes (las que usan las apuestas nuevas). */
export const SCATTER_CONFIGS: Record<ScatterGame, ScatterConfig> = SCATTER_VERSIONS[SCATTER_VERSION];
/** Versión de una apuesta guardada: las de antes de las versiones no tienen params.v y son la 1. */
export function scatterVersionOf(params: unknown): number {
  const v = Number((params as { v?: unknown } | null | undefined)?.v);
  return Number.isInteger(v) && SCATTER_VERSIONS[v] ? v : 1;
}

const isMult = (c: string) => c.charCodeAt(0) === 120; // 'x'
export const multValue = (c: string) => (isMult(c) ? Number(c.slice(1)) : 0);

/** Una casilla nueva. */
export function scDraw(cfg: ScatterConfig, free: boolean, next: FloatSource): string {
  const w = free ? cfg.weights.free : cfg.weights.base;
  let total = 0;
  for (const k in w) total += w[k];
  let x = next() * total;
  let pick = 'Z';
  for (const k in w) {
    if (w[k] <= 0) continue;
    x -= w[k];
    if (x < 0) { pick = k; break; }
  }
  if (pick !== 'x') return pick;
  const mt = cfg.multWeights.reduce((a, b) => a + b, 0);
  let y = next() * mt;
  for (let i = 0; i < cfg.multValues.length; i++) {
    y -= cfg.multWeights[i];
    if (y < 0) return 'x' + cfg.multValues[i];
  }
  return 'x' + cfg.multValues[cfg.multValues.length - 1];
}

const tierOf = (n: number) => (n >= 12 ? 2 : n >= 10 ? 1 : 0);

const tableCache = new Map<string, Record<string, number[]>>();
/**
 * Tabla de pagos en centésimas de la apuesta: tabla[símbolo] = [8–9, 10–11, 12+]; tabla.Z = [4, 5, 6+].
 */
export function scatterPaytable(cfg: ScatterConfig, rtpBps: number): Record<string, number[]> {
  const key = `${cfg.id}:${cfg.v}:${rtpBps}`;
  const hit = tableCache.get(key);
  if (hit) return hit;
  const lambda = rtpBps / 10000 / cfg.shapeEv;
  const out: Record<string, number[]> = {};
  for (const s of cfg.symbols) out[s.code] = cfg.shape[s.code].map((v) => Math.floor(v * lambda * 100));
  out.Z = cfg.scatterShape.map((v) => Math.floor(v * lambda * 100));
  if (tableCache.size > 400) tableCache.clear();
  tableCache.set(key, out);
  return out;
}

export interface ScWin { sym: string; count: number; m100: number }
export interface ScStep { grid: string[]; wins: ScWin[] }
export interface ScSpin {
  /** Tableros con premio, en orden; el último tablero (sin premios) está en final. */
  steps: ScStep[];
  final: string[];
  /** Suma de los premios de las caídas, antes del multiplicador. */
  base: number;
  /** Multiplicador aplicado a la tirada (0 si no hubo). */
  mult: number;
  /** Premio del especial (solo tirada normal). */
  scatterPay: number;
  /** Premio total de la tirada. */
  win: number;
  scatters: number;
}

/** Cuenta los símbolos que pagan en un tablero. */
export function scWins(cfg: ScatterConfig, grid: readonly string[], table: Record<string, number[]> | null): ScWin[] {
  const count: Record<string, number> = {};
  for (const c of grid) count[c] = (count[c] ?? 0) + 1;
  const out: ScWin[] = [];
  for (const s of cfg.symbols) {
    const n = count[s.code] ?? 0;
    if (n >= SC_MIN) out.push({ sym: s.code, count: n, m100: table ? table[s.code][tierOf(n)] : 0 });
  }
  return out;
}

/** Saca los ganadores, hace caer lo de arriba y completa con casillas nuevas. */
export function scRefill(cfg: ScatterConfig, grid: readonly string[], removed: ReadonlySet<string>, free: boolean, next: FloatSource): string[] {
  const out = grid.slice();
  for (let col = 0; col < SC_COLS; col++) {
    const keep: string[] = [];
    for (let r = 0; r < SC_ROWS; r++) {
      const c = grid[r * SC_COLS + col];
      if (!removed.has(c)) keep.push(c);
    }
    const fresh = SC_ROWS - keep.length;
    const column = [...Array.from({ length: fresh }, () => scDraw(cfg, free, next)), ...keep];
    for (let r = 0; r < SC_ROWS; r++) out[r * SC_COLS + col] = column[r];
  }
  return out;
}

/**
 * Una tirada (normal o gratis). Con table = null suma la forma sin redondeos (para calibrar).
 * acc: multiplicador acumulado de Bóveda en tiradas gratis (se devuelve actualizado).
 */
export function scSpin(cfg: ScatterConfig, free: boolean, next: FloatSource, table: Record<string, number[]> | null, acc = 0): { spin: ScSpin; raw: number; acc: number } {
  let grid = Array.from({ length: SC_CELLS }, () => scDraw(cfg, free, next));
  const steps: ScStep[] = [];
  let base = 0;
  let rawBase = 0;
  for (let k = 0; k < SC_MAX_STEPS; k++) {
    const wins = scWins(cfg, grid, table);
    if (wins.length === 0) break;
    steps.push({ grid, wins });
    for (const w of wins) {
      base += w.m100;
      rawBase += cfg.shape[w.sym][tierOf(w.count)];
    }
    grid = scRefill(cfg, grid, new Set(wins.map((w) => w.sym)), free, next);
  }
  const scatters = grid.filter((c) => c === 'Z').length;
  const onScreen = grid.reduce((s, c) => s + multValue(c), 0);
  const won = steps.length > 0;
  let mult = 0;
  if (won && onScreen > 0) {
    if (cfg.accumulate && free) { acc += onScreen; mult = acc; } else mult = onScreen;
  } else if (cfg.accumulate && free && won && acc > 0) mult = acc;
  let scatterPay = 0;
  let rawScatter = 0;
  if (!free && scatters >= 4) {
    const t = Math.min(scatters, 6) - 4;
    scatterPay = table ? table.Z[t] : 0;
    rawScatter = cfg.scatterShape[t];
  }
  const win = (mult > 0 ? base * mult : base) + scatterPay;
  const raw = (mult > 0 ? rawBase * mult : rawBase) + rawScatter;
  return { spin: { steps, final: grid, base, mult, scatterPay, win, scatters }, raw, acc };
}

export interface ScResult { spin: ScSpin; free: ScSpin[]; awarded: number; m100: number; capped: boolean }

/** Una jugada completa: tirada normal y, si las da, las tiradas gratis. */
export function scatterPlay(cfg: ScatterConfig, next: FloatSource, table: Record<string, number[]> | null): ScResult & { raw: number } {
  const first = scSpin(cfg, false, next, table);
  let total = first.spin.win;
  let raw = first.raw;
  const free: ScSpin[] = [];
  let awarded = first.spin.scatters >= 4 ? cfg.freeSpins : 0;
  let acc = 0;
  for (let i = 0; i < awarded && i < SC_MAX_FREE; i++) {
    const r = scSpin(cfg, true, next, table, acc);
    acc = r.acc;
    free.push(r.spin);
    total += r.spin.win;
    raw += r.raw;
    if (r.spin.scatters >= cfg.retrigger.min) awarded = Math.min(SC_MAX_FREE, awarded + cfg.retrigger.spins);
    if (table && total >= SC_CAP_M100) break; // llegó al tope: no hace falta seguir
  }
  const capped = total > SC_CAP_M100;
  return { spin: first.spin, free, awarded: Math.min(awarded, SC_MAX_FREE), m100: Math.min(total, SC_CAP_M100), capped, raw };
}

export function scatterEvaluate(game: ScatterGame, next: FloatSource, rtpBps: number, version = SCATTER_VERSION): ScResult {
  const cfg = SCATTER_VERSIONS[version][game];
  const { raw: _raw, ...r } = scatterPlay(cfg, next, scatterPaytable(cfg, rtpBps));
  return r;
}
