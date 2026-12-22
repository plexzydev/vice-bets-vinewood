/**
 * Mide el valor esperado de la forma de la tabla de Huerta y Bóveda (sin redondeos ni tope).
 * Uso: npx tsx scripts/calibrate-scatter.ts <juego> <jugadas>
 * Para más precisión se corren varios a la vez y se juntan (cada uno imprime su parte en JSON).
 * El resultado va en shapeEv de shared/games/scatter.ts, con un pequeño margen hacia arriba.
 */
import { randomBytes } from 'node:crypto';
import { SCATTER_CONFIGS, scatterPlay, type ScatterGame } from '../shared/games/scatter.js';

function xorshift(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const game = (process.argv[2] ?? 'huerta') as ScatterGame;
const n = Number(process.argv[3] ?? 200000);
const cfg = SCATTER_CONFIGS[game];
const rnd = xorshift(randomBytes(4).readUInt32LE());
let sum = 0, sq = 0, hits = 0, fs = 0, fsRaw = 0, max = 0;
const t0 = Date.now();
for (let i = 0; i < n; i++) {
  const r = scatterPlay(cfg, rnd, null);
  sum += r.raw; sq += r.raw * r.raw;
  if (r.raw > 0) hits++;
  if (r.free.length) { fs++; fsRaw += r.raw; }
  if (r.raw > max) max = r.raw;
}
const mean = sum / n, sd = Math.sqrt(sq / n - mean * mean);
console.log(JSON.stringify({ game, n, sum, sq, hits, fs, fsRaw, max, shapeEv: mean, se: sd / Math.sqrt(n), hitRate: hits / n, freeEvery: n / fs, freeShare: fsRaw / sum, secs: (Date.now() - t0) / 1000 }));
