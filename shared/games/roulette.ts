import type { FloatSource } from '../fair.js';

/** Ruleta europea (0–36). Las claves coinciden con los vacíos Bet_<clave> del paño. */
export const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

/**
 * Apuestas entre números (sobre las líneas y esquinas del paño). En el paño, la columna c (0–11) tiene
 * los números 3c+1, 3c+2 y 3c+3.
 *   s<a>_<b>  caballo: dos números vecinos (también 0-1, 0-2 y 0-3)
 *   t<a>      transversal: la fila de tres que empieza en a (a, a+1, a+2); t0_1 y t0_2 son los tríos con el 0
 *   q<a>      cuadro: a, a+1, a+3 y a+4; q0 son los primeros cuatro (0, 1, 2 y 3)
 *   l<a>      seisena: dos transversales seguidas (a … a+5)
 */
export const ROULETTE_INSIDE: Readonly<Record<string, readonly number[]>> = (() => {
  const m: Record<string, number[]> = {};
  for (let n = 1; n <= 33; n++) m[`s${n}_${n + 3}`] = [n, n + 3];
  for (let n = 1; n <= 35; n++) if (n % 3 !== 0) m[`s${n}_${n + 1}`] = [n, n + 1];
  for (let n = 1; n <= 34; n += 3) m[`t${n}`] = [n, n + 1, n + 2];
  for (let n = 1; n <= 32; n++) if (n % 3 !== 0) m[`q${n}`] = [n, n + 1, n + 3, n + 4];
  for (let n = 1; n <= 31; n += 3) m[`l${n}`] = [n, n + 1, n + 2, n + 3, n + 4, n + 5];
  m.s0_1 = [0, 1]; m.s0_2 = [0, 2]; m.s0_3 = [0, 3];
  m.t0_1 = [0, 1, 2]; m.t0_2 = [0, 2, 3]; m.q0 = [0, 1, 2, 3];
  return m;
})();

export const ROULETTE_KEYS: string[] = [
  ...Array.from({ length: 37 }, (_, i) => `n${i}`),
  'col1', 'col2', 'col3', 'dozen1', 'dozen2', 'dozen3', 'low', 'high', 'even', 'odd', 'red', 'black',
  ...Object.keys(ROULETTE_INSIDE),
];
const KEY_SET = new Set(ROULETTE_KEYS);

export function rouletteCovers(key: string, n: number): boolean {
  const inside = ROULETTE_INSIDE[key];
  if (inside) return inside.includes(n);
  if (key.startsWith('n')) return Number(key.slice(1)) === n;
  if (n === 0) return false;
  switch (key) {
    case 'col1': return n % 3 === 1;
    case 'col2': return n % 3 === 2;
    case 'col3': return n % 3 === 0;
    case 'dozen1': return n <= 12;
    case 'dozen2': return n >= 13 && n <= 24;
    case 'dozen3': return n >= 25;
    case 'low': return n <= 18;
    case 'high': return n >= 19;
    case 'even': return n % 2 === 0;
    case 'odd': return n % 2 === 1;
    case 'red': return RED_NUMBERS.has(n);
    case 'black': return !RED_NUMBERS.has(n);
  }
  return false;
}

export function isRouletteKey(key: string): boolean {
  return KEY_SET.has(key);
}

function coverCount(key: string): number {
  let c = 0;
  for (let n = 0; n <= 36; n++) if (rouletteCovers(key, n)) c++;
  return c;
}

/**
 * Pago total (centésimas) de una casilla: 37·RTP / números cubiertos. Con RTP 97,30% da los pagos clásicos:
 * pleno 36x, caballo 18x, transversal 12x, cuadro 9x, seisena 6x, docena o columna 3x y suertes sencillas 2x.
 */
export function rouletteMultiplier(key: string, rtpBps: number): number {
  return Math.floor((37 * rtpBps) / (100 * coverCount(key)));
}

export function rouletteSpin(next: FloatSource): number {
  return Math.floor(next() * 37);
}

export function rouletteColor(n: number): 'red' | 'black' | 'green' {
  return n === 0 ? 'green' : RED_NUMBERS.has(n) ? 'red' : 'black';
}
