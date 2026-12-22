import type { FloatSource } from '../fair.js';

/** Crash: el multiplicador sube como e^(k·t) hasta el punto de explosión que fijó el servidor al apostar. */
export const CRASH_K = 0.00012; // por milisegundo: 2x a los ~5,8 s, 10x a los ~19 s
export const CRASH_MAX_M100 = 100000; // 1000,00x
export const CRASH_MIN_TARGET_M100 = 101;

/** P(explota en x o más) = RTP / x. */
export function crashPoint(next: FloatSource, rtpBps: number): number {
  const f = next();
  const m100 = Math.floor(rtpBps / 100 / (1 - f));
  return Math.max(100, Math.min(CRASH_MAX_M100, m100));
}

export function crashMultiplierAt(ms: number): number {
  if (ms <= 0) return 100;
  return Math.floor(Math.exp(CRASH_K * ms) * 100);
}

/** Milisegundos desde el inicio hasta llegar a ese multiplicador. */
export function crashTimeFor(m100: number): number {
  return Math.ceil(Math.log(m100 / 100) / CRASH_K);
}
