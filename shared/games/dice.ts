import type { FloatSource } from '../fair.js';

/** Dados: se tiran dos dados de 6 caras y se apuesta a la suma. */
export type DiceBet =
  | { type: 'under7' }
  | { type: 'over7' }
  | { type: 'seven' }
  | { type: 'doubles' }
  | { type: 'sum'; value: number };

export const DICE_BET_TYPES = ['under7', 'over7', 'seven', 'doubles', 'sum'] as const;

export function isValidDiceBet(b: DiceBet): boolean {
  if (!DICE_BET_TYPES.includes(b.type)) return false;
  if (b.type === 'sum') return Number.isInteger(b.value) && b.value >= 2 && b.value <= 12;
  return true;
}

export function diceWins(b: DiceBet, d1: number, d2: number): boolean {
  const s = d1 + d2;
  switch (b.type) {
    case 'under7': return s < 7;
    case 'over7': return s > 7;
    case 'seven': return s === 7;
    case 'doubles': return d1 === d2;
    case 'sum': return s === b.value;
  }
}

/** Cantidad de combinaciones ganadoras sobre 36. */
export function diceWinningCombos(b: DiceBet): number {
  let n = 0;
  for (let a = 1; a <= 6; a++) for (let c = 1; c <= 6; c++) if (diceWins(b, a, c)) n++;
  return n;
}

/** Multiplicador (centésimas): RTP / probabilidad, redondeado hacia abajo. */
export function diceMultiplier(b: DiceBet, rtpBps: number): number {
  const k = diceWinningCombos(b);
  return Math.floor((rtpBps * 36) / (100 * k));
}

export function diceRoll(next: FloatSource): [number, number] {
  return [Math.floor(next() * 6) + 1, Math.floor(next() * 6) + 1];
}
