import type { FloatSource } from '../fair.js';

/**
 * "Cascada": tablero de 5 × 5. Paga cada grupo de 5 o más símbolos iguales unidos por los lados
 * (no en diagonal). Los símbolos ganadores desaparecen, los de arriba caen y entran nuevos desde arriba;
 * si se forman grupos nuevos vuelven a pagar. Sigue hasta que no queda ningún grupo.
 *
 * Tablero: índice = fila * 5 + columna, fila 0 arriba.
 * Orden de los números: primero se llena el tablero de arriba a abajo y de izquierda a derecha;
 * en cada caída, columna por columna de izquierda a derecha, los nuevos de arriba hacia abajo.
 */
export const CASCADE_SYMBOLS = ['TOPAZ', 'AMETHYST', 'SAPPHIRE', 'EMERALD', 'RUBY', 'DIAMOND', 'CROWN'] as const;
export type CascadeSymbol = (typeof CASCADE_SYMBOLS)[number];
export const CASCADE_SIZE = 5;
export const CASCADE_MIN_GROUP = 5;
/** Tope de cascadas por jugada (llegar es prácticamente imposible; está para que siempre termine). */
export const CASCADE_MAX_STEPS = 40;
/** Premio máximo por jugada: 500 veces la apuesta. */
export const CASCADE_CAP_M100 = 50_000;

export const CASCADE_LABELS: Record<CascadeSymbol, string> = {
  TOPAZ: 'Topacio', AMETHYST: 'Amatista', SAPPHIRE: 'Zafiro', EMERALD: 'Esmeralda', RUBY: 'Rubí', DIAMOND: 'Diamante', CROWN: 'Corona',
};

/** Probabilidad de cada símbolo (sobre 100). */
export const CASCADE_WEIGHTS: Record<CascadeSymbol, number> = {
  TOPAZ: 25, AMETHYST: 22, SAPPHIRE: 18, EMERALD: 14, RUBY: 10, DIAMOND: 7, CROWN: 4,
};

/** Tamaños de grupo con premio propio: 5, 6, … 14 y 15 o más. */
export const CASCADE_SIZES = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;
const SIZE_FACTOR = [1, 1.5, 2, 3, 4, 6, 8, 12, 18, 25, 40];
const SYMBOL_BASE: Record<CascadeSymbol, number> = {
  TOPAZ: 0.2, AMETHYST: 0.25, SAPPHIRE: 0.3, EMERALD: 0.4, RUBY: 0.6, DIAMOND: 1, CROWN: 2,
};

/**
 * Valor esperado de la forma de la tabla por jugada (sin tope), medido con 20 millones de jugadas.
 * Con este número se ajusta la tabla al RTP. Lleva un margen hacia arriba para que el RTP real
 * quede siempre un poco por debajo del pedido (los tests lo controlan).
 */
export const CASCADE_SHAPE_EV = 0.13805; // medido: 0,137799 ± 0,00007 (20 M jugadas)

export function cascadeDraw(next: FloatSource): CascadeSymbol {
  let x = next() * 100;
  for (const s of CASCADE_SYMBOLS) {
    x -= CASCADE_WEIGHTS[s];
    if (x < 0) return s;
  }
  return CASCADE_SYMBOLS[CASCADE_SYMBOLS.length - 1];
}

const sizeIndex = (n: number) => Math.min(n, 15) - 5;

/** Forma de la tabla (en apuestas) para un símbolo y tamaño de grupo. */
export function cascadeShape(sym: CascadeSymbol, size: number): number {
  return SYMBOL_BASE[sym] * SIZE_FACTOR[sizeIndex(size)];
}

const cache = new Map<number, Record<CascadeSymbol, number[]>>();
/** Tabla de pagos en centésimas de la apuesta: tabla[símbolo][tamaño - 5] (el último vale para 15 o más). */
export function cascadePaytable(rtpBps: number, shapeEv = CASCADE_SHAPE_EV): Record<CascadeSymbol, number[]> {
  const hit = shapeEv === CASCADE_SHAPE_EV ? cache.get(rtpBps) : undefined;
  if (hit) return hit;
  const lambda = rtpBps / 10000 / shapeEv;
  const out = {} as Record<CascadeSymbol, number[]>;
  for (const s of CASCADE_SYMBOLS) out[s] = SIZE_FACTOR.map((f) => Math.floor(SYMBOL_BASE[s] * f * lambda * 100));
  if (shapeEv === CASCADE_SHAPE_EV) {
    if (cache.size > 200) cache.clear();
    cache.set(rtpBps, out);
  }
  return out;
}

export interface CascadeGroup { sym: CascadeSymbol; cells: number[]; m100: number }
export interface CascadeStep { grid: CascadeSymbol[]; groups: CascadeGroup[] }

/** Grupos de 5 o más iguales unidos por los lados. */
export function cascadeGroups(grid: readonly CascadeSymbol[]): { sym: CascadeSymbol; cells: number[] }[] {
  const N = CASCADE_SIZE;
  const seen = new Uint8Array(N * N);
  const out: { sym: CascadeSymbol; cells: number[] }[] = [];
  for (let i = 0; i < N * N; i++) {
    if (seen[i]) continue;
    const sym = grid[i];
    const cells: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const r = Math.floor(c / N), col = c % N;
      const nb = [r > 0 ? c - N : -1, r < N - 1 ? c + N : -1, col > 0 ? c - 1 : -1, col < N - 1 ? c + 1 : -1];
      for (const n of nb) if (n >= 0 && !seen[n] && grid[n] === sym) { seen[n] = 1; stack.push(n); }
    }
    if (cells.length >= CASCADE_MIN_GROUP) out.push({ sym, cells: cells.sort((a, b) => a - b) });
  }
  return out;
}

/** Saca las celdas ganadoras, hace caer lo de arriba y completa desde arriba con símbolos nuevos. */
export function cascadeRefill(grid: readonly CascadeSymbol[], removed: ReadonlySet<number>, next: FloatSource): CascadeSymbol[] {
  const N = CASCADE_SIZE;
  const out = grid.slice();
  for (let col = 0; col < N; col++) {
    const keep: CascadeSymbol[] = [];
    for (let r = 0; r < N; r++) if (!removed.has(r * N + col)) keep.push(grid[r * N + col]);
    const fresh = N - keep.length;
    const column = [...Array.from({ length: fresh }, () => cascadeDraw(next)), ...keep];
    for (let r = 0; r < N; r++) out[r * N + col] = column[r];
  }
  return out;
}

/**
 * Juega una tirada completa. Con table = null mide la forma (sin redondeos ni tope) para calibrar.
 */
export function cascadePlay(next: FloatSource, table: Record<CascadeSymbol, number[]> | null): { steps: CascadeStep[]; final: CascadeSymbol[]; m100: number; raw: number; capped: boolean } {
  let grid = Array.from({ length: CASCADE_SIZE * CASCADE_SIZE }, () => cascadeDraw(next));
  const steps: CascadeStep[] = [];
  let total = 0;
  let raw = 0;
  for (let k = 0; k < CASCADE_MAX_STEPS; k++) {
    const found = cascadeGroups(grid);
    if (found.length === 0) break;
    const groups = found.map((g) => {
      const m100 = table ? table[g.sym][sizeIndex(g.cells.length)] : 0;
      raw += cascadeShape(g.sym, g.cells.length);
      total += m100;
      return { ...g, m100 };
    });
    steps.push({ grid, groups });
    const removed = new Set(groups.flatMap((g) => g.cells));
    grid = cascadeRefill(grid, removed, next);
  }
  const capped = total > CASCADE_CAP_M100;
  return { steps, final: grid, m100: Math.min(total, CASCADE_CAP_M100), raw, capped };
}

export function cascadeEvaluate(next: FloatSource, rtpBps: number) {
  const r = cascadePlay(next, cascadePaytable(rtpBps));
  return { steps: r.steps, final: r.final, m100: r.m100, capped: r.capped };
}
