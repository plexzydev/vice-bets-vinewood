import type { FloatSource } from '../fair.js';

/**
 * Pollito: cruza la calle carril por carril. En cada carril puede pasar un auto; si lo agarra, perdés.
 * Podés retirarte después de cualquier carril con el multiplicador de ese carril.
 *
 * Con k carriles cruzados el multiplicador es RTP / (1 − p)^k, donde p es la probabilidad de que lo agarre
 * en un carril (según la dificultad). Así todos los retiros devuelven lo mismo en promedio.
 *
 * Orden de los números: uno por carril, del primero al último. En el carril k (desde 0) lo agarra si el
 * número es menor que p.
 */
export type ChickenLevel = 'facil' | 'medio' | 'dificil' | 'extremo';
export const CHICKEN_LEVELS: Record<ChickenLevel, { name: string; lanes: number; p: number }> = {
  facil: { name: 'Fácil', lanes: 24, p: 1 / 25 },
  medio: { name: 'Medio', lanes: 22, p: 3 / 25 },
  dificil: { name: 'Difícil', lanes: 20, p: 5 / 25 },
  extremo: { name: 'Extremo', lanes: 15, p: 10 / 25 },
};
export const CHICKEN_LEVEL_IDS = Object.keys(CHICKEN_LEVELS) as ChickenLevel[];
export const isChickenLevel = (x: unknown): x is ChickenLevel => typeof x === 'string' && x in CHICKEN_LEVELS;

/** Carril donde lo agarra un auto (desde 0), o null si cruza todos. */
export function chickenCrash(next: FloatSource, level: ChickenLevel): number | null {
  const { lanes, p } = CHICKEN_LEVELS[level];
  for (let k = 0; k < lanes; k++) if (next() < p) return k;
  return null;
}

/** Multiplicador en centésimas después de cruzar k carriles. */
export function chickenMultiplier(level: ChickenLevel, k: number, rtpBps: number): number {
  if (k <= 0) return 100;
  const { p } = CHICKEN_LEVELS[level];
  return Math.floor((rtpBps / 10000) * Math.pow(1 / (1 - p), k) * 100 + 1e-7);
}

/** Todos los multiplicadores del recorrido (carril 1 en adelante). */
export function chickenLadder(level: ChickenLevel, rtpBps: number): number[] {
  return Array.from({ length: CHICKEN_LEVELS[level].lanes }, (_, i) => chickenMultiplier(level, i + 1, rtpBps));
}
