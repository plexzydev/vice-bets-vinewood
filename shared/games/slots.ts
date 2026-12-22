import type { FloatSource } from '../fair.js';

/** Tragamonedas de 3 rodillos y 12 posiciones. El orden de símbolos sale de manifest.json (slot.reelStrip). */
export const SLOT_SYMBOLS = ['SEVEN', 'BAR', 'CHERRY', 'BELL', 'DIAMOND', 'SPADE'] as const;
export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];
export const SLOT_POSITIONS = 12;
export const DEFAULT_REEL_STRIP: SlotSymbol[] = [
  'SPADE', 'CHERRY', 'BELL', 'BAR', 'CHERRY', 'DIAMOND', 'BELL', 'SEVEN', 'CHERRY', 'BAR', 'BELL', 'DIAMOND',
];

/**
 * Peso relativo de cada premio antes de normalizar al RTP. Diciembre 2026: menos peso en el pozo de 3 Vices y
 * 3 Siete y más en las cerezas y premios medianos (antes: 500, 200, 50, 25, 12, 8, 1,5). La verificación no
 * cambia: solo depende de las paradas de los rodillos; el premio de cada apuesta queda guardado en ella.
 */
const SHAPE: Record<string, number> = {
  'SPADE-3': 250, 'SEVEN-3': 75, 'DIAMOND-3': 30, 'BAR-3': 20, 'BELL-3': 10, 'CHERRY-3': 8, 'CHERRY-2': 1.8,
};
export const SLOT_PRIZE_LABELS: Record<string, string> = {
  'SPADE-3': '3 × Vices', 'SEVEN-3': '3 × Siete', 'DIAMOND-3': '3 × Diamante', 'BAR-3': '3 × Bar',
  'BELL-3': '3 × Campana', 'CHERRY-3': '3 × Cereza', 'CHERRY-2': '2 × Cereza',
};

export function isValidStrip(strip: unknown): strip is SlotSymbol[] {
  return Array.isArray(strip) && strip.length === SLOT_POSITIONS && strip.every((s) => (SLOT_SYMBOLS as readonly string[]).includes(s));
}

function prizeProbabilities(strip: SlotSymbol[]): Record<string, number> {
  const p = (s: SlotSymbol) => strip.filter((x) => x === s).length / SLOT_POSITIONS;
  const out: Record<string, number> = {};
  for (const s of SLOT_SYMBOLS) out[`${s}-3`] = p(s) ** 3;
  const pc = p('CHERRY');
  out['CHERRY-2'] = 3 * pc * pc * (1 - pc);
  return out;
}

/** Tabla de pagos (centésimas) normalizada al RTP para esta tira de símbolos. */
export function slotPaytable(strip: SlotSymbol[], rtpBps: number): Record<string, number> {
  const probs = prizeProbabilities(strip);
  const base = Object.keys(SHAPE).reduce((s, k) => s + (probs[k] ?? 0) * SHAPE[k], 0);
  const lambda = rtpBps / 10000 / base;
  const out: Record<string, number> = {};
  for (const k of Object.keys(SHAPE)) if ((probs[k] ?? 0) > 0) out[k] = Math.floor(SHAPE[k] * lambda * 100);
  return out;
}

export function slotRtp(strip: SlotSymbol[], rtpBps: number): number {
  const probs = prizeProbabilities(strip);
  const t = slotPaytable(strip, rtpBps);
  return Object.keys(t).reduce((s, k) => s + probs[k] * (t[k] / 100), 0);
}

export function slotStops(next: FloatSource): [number, number, number] {
  return [0, 1, 2].map(() => Math.floor(next() * SLOT_POSITIONS)) as [number, number, number];
}

export function slotPrize(symbols: SlotSymbol[]): string | null {
  if (symbols[0] === symbols[1] && symbols[1] === symbols[2]) return `${symbols[0]}-3`;
  if (symbols.filter((s) => s === 'CHERRY').length === 2) return 'CHERRY-2';
  return null;
}
