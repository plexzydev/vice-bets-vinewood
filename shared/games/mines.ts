import { shuffle, type FloatSource } from '../fair.js';

/** Minas: tablero de 5×5, el jugador elige cuántas minas (1–24). */
export const MINES_TILES = 25;

export function minePositions(next: FloatSource, mines: number): number[] {
  const order = shuffle(Array.from({ length: MINES_TILES }, (_, i) => i), next);
  return order.slice(0, mines).sort((a, b) => a - b);
}

/** Multiplicador tras k casillas seguras: RTP / P(k seguras seguidas). */
export function minesMultiplier(mines: number, revealed: number, rtpBps: number): number {
  if (revealed <= 0) return 100;
  let ratio = 1;
  for (let i = 0; i < revealed; i++) ratio *= (MINES_TILES - i) / (MINES_TILES - mines - i);
  return Math.floor((rtpBps / 10000) * ratio * 100 + 1e-7);
}

export function minesMaxMultiplier(mines: number, rtpBps: number): number {
  return minesMultiplier(mines, MINES_TILES - mines, rtpBps);
}
