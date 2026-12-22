import type { FloatSource } from '../fair.js';

/** Plinko: n filas (8–16), en cada fila la bola va a la izquierda (0) o a la derecha (1). Casillero = cantidad de derechas. */
export type PlinkoRisk = 'low' | 'medium' | 'high';
export const PLINKO_RISKS: PlinkoRisk[] = ['low', 'medium', 'high'];
export const PLINKO_MIN_ROWS = 8;
export const PLINKO_MAX_ROWS = 16;

// Multiplicador de las puntas buscado para 8 y 16 filas (se interpola entre medio).
const EDGE: Record<PlinkoRisk, [number, number]> = { low: [5.6, 16], medium: [13, 110], high: [29, 1000] };

function binom(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

function roundMult(x: number): number {
  // centésimas, hacia abajo; las grandes se muestran sin decimales de más
  if (x >= 100) return Math.floor(x) * 100;
  if (x >= 10) return Math.floor(x * 10) * 10;
  return Math.floor(x * 100);
}

const cache = new Map<string, number[]>();

/**
 * Tabla de multiplicadores (centésimas) para n filas y riesgo dado.
 * Forma exponencial desde el centro, normalizada para que el retorno esperado sea el RTP.
 * El redondeo es siempre hacia abajo, así que el RTP real queda apenas por debajo del objetivo.
 */
export function plinkoTable(rows: number, risk: PlinkoRisk, rtpBps: number): number[] {
  const key = `${rows}:${risk}:${rtpBps}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const T = rtpBps / 10000;
  const p = Array.from({ length: rows + 1 }, (_, k) => binom(rows, k) / 2 ** rows);
  const [e8, e16] = EDGE[risk];
  const edgeTarget = e8 * (e16 / e8) ** ((rows - 8) / 8);
  const norm = (r: number) => T / p.reduce((s, pk, k) => s + pk * r ** Math.abs(k - rows / 2), 0);
  const edgeAt = (r: number) => r ** (rows / 2) * norm(r);
  let lo = 1.0001, hi = 20;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (edgeAt(mid) < edgeTarget) lo = mid; else hi = mid;
  }
  const r = (lo + hi) / 2;
  const c = norm(r);
  const table = p.map((_, k) => roundMult(c * r ** Math.abs(k - rows / 2)));
  cache.set(key, table);
  return table;
}

export function plinkoRtp(rows: number, risk: PlinkoRisk, rtpBps: number): number {
  const t = plinkoTable(rows, risk, rtpBps);
  return t.reduce((s, m, k) => s + (binom(rows, k) / 2 ** rows) * (m / 100), 0);
}

export function plinkoPath(next: FloatSource, rows: number): number[] {
  return Array.from({ length: rows }, () => Math.floor(next() * 2));
}

export function plinkoBucket(path: number[]): number {
  return path.reduce((s, d) => s + d, 0);
}
