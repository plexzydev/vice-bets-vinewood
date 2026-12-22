/**
 * Medidas de los modelos. Los valores reales salen de assets/models/manifest.json (lo genera Blender);
 * estos son los valores por defecto, derivados de assets/models/CONTRATO.md, para las piezas de reemplazo.
 * Si una clave falta en el manifest, se usa la de acá y se avisa en consola.
 */
import { DEFAULT_REEL_STRIP, isValidStrip, type SlotSymbol } from '../../../shared/games/slots';

export interface Rect { x: number; z: number; w: number; d: number }

export interface Manifest {
  cards: { width: number; length: number; thickness: number };
  chips: { diameter: number; height: number };
  dice: { edge: number };
  roulette: { rotorRadius: number; bowlRadius: number; ballTrackRadius: number; ballTrackHeight: number; pocketRadius: number; pocketHeight: number; ballRadius: number };
  rouletteTable: { size: { w: number; d: number }; betAreas: Record<string, Rect> };
  plinko: { pegSpacing: number; rowSpacing: number; minRows: number; maxRows: number; bucketOffset: number; pegRadius: number; ballRadius: number; bucketWidth: number; bucketHeight: number; bucketDepth: number; playZ: number };
  slot: { reelStrip: SlotSymbol[]; paylineAngles: number[]; leverRestAngle: number; leverPulledAngle: number; reelRadius: number };
}

/** Paño europeo estándar: 0 a la izquierda, 12 columnas × 3 filas, columnas a la derecha, docenas y apuestas sencillas abajo. */
function defaultBetAreas(): Record<string, Rect> {
  const cw = 0.07, rd = 0.08, zw = 0.06;
  const x0 = -(zw + 12 * cw + cw) / 2, z0 = -0.18;
  const a: Record<string, Rect> = {};
  a.n0 = { x: x0 + zw / 2, z: z0 + (3 * rd) / 2, w: zw, d: 3 * rd };
  for (let c = 0; c < 12; c++) {
    for (let k = 1; k <= 3; k++) {
      const row = 3 - k; // 3,6,9… arriba (lejos del jugador)
      a[`n${3 * c + k}`] = { x: x0 + zw + c * cw + cw / 2, z: z0 + row * rd + rd / 2, w: cw, d: rd };
    }
  }
  ['col3', 'col2', 'col1'].forEach((k, row) => (a[k] = { x: x0 + zw + 12 * cw + cw / 2, z: z0 + row * rd + rd / 2, w: cw, d: rd }));
  ['dozen1', 'dozen2', 'dozen3'].forEach((k, i) => (a[k] = { x: x0 + zw + (i * 4 + 2) * cw, z: z0 + 3 * rd + 0.03, w: 4 * cw, d: 0.06 }));
  ['low', 'even', 'red', 'black', 'odd', 'high'].forEach((k, i) => (a[k] = { x: x0 + zw + (i * 2 + 1) * cw, z: z0 + 3 * rd + 0.09, w: 2 * cw, d: 0.06 }));
  return a;
}

export const DEFAULT_MANIFEST: Manifest = {
  cards: { width: 0.063, length: 0.088, thickness: 0.0004 },
  chips: { diameter: 0.039, height: 0.0034 },
  dice: { edge: 0.016 },
  roulette: { rotorRadius: 0.3, bowlRadius: 0.4, ballTrackRadius: 0.355, ballTrackHeight: 0.085, pocketRadius: 0.215, pocketHeight: 0.035, ballRadius: 0.009 },
  rouletteTable: { size: { w: 1.1, d: 0.5 }, betAreas: defaultBetAreas() },
  plinko: { pegSpacing: 0.04, rowSpacing: 0.035, minRows: 8, maxRows: 16, bucketOffset: 0.045, pegRadius: 0.004, ballRadius: 0.01, bucketWidth: 0.036, bucketHeight: 0.02, bucketDepth: 0.01, playZ: 0.004 },
  slot: { reelStrip: DEFAULT_REEL_STRIP, paylineAngles: Array.from({ length: 12 }, (_, k) => (k * Math.PI * 2) / 12), leverRestAngle: 0, leverPulledAngle: -1.2217, reelRadius: 0.09 },
};

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Traduce el manifest de Blender (assets/models/manifest.json) a las medidas que usa la web.
 * Acepta los nombres del manifest real (ballTrackY, cells, symbolStepDeg, leverPulledDeg, bucketGap…)
 * y, por compatibilidad, los nombres internos. Lo que falte se toma del contrato y se avisa en consola.
 */
export function mergeManifest(raw: any): Manifest {
  const out: Manifest = structuredClone(DEFAULT_MANIFEST);
  const missing: string[] = [];
  if (!raw || typeof raw !== 'object') {
    console.warn('[3D] No hay assets/models/manifest.json: se usan las medidas del contrato.');
    return out;
  }
  /** Copia el primer valor numérico válido entre varios nombres posibles. */
  const take = (dst: any, key: string, src: any, names: string[], map: (v: number) => number = (v) => v) => {
    for (const n of names) if (num(src?.[n])) { dst[key] = map(src[n]); return; }
    missing.push(`${names[0]}`);
  };

  // Cartas, fichas y dados: medidas fijas del contrato (el manifest puede pisarlas).
  for (const k of ['width', 'length', 'thickness'] as const) if (num(raw.cards?.[k])) out.cards[k] = raw.cards[k];
  for (const k of ['diameter', 'height'] as const) if (num(raw.chips?.[k])) out.chips[k] = raw.chips[k];
  take(out.dice, 'edge', raw.dice, ['edge']);

  const R = raw.roulette;
  take(out.roulette, 'ballTrackRadius', R, ['ballTrackRadius']);
  take(out.roulette, 'ballTrackHeight', R, ['ballTrackY', 'ballTrackHeight']);
  take(out.roulette, 'pocketRadius', R, ['pocketRadius']);
  take(out.roulette, 'pocketHeight', R, ['pocketY', 'pocketHeight']);
  take(out.roulette, 'ballRadius', R, ['ballRadius']);
  if (num(R?.wheelRadius)) { out.roulette.bowlRadius = R.wheelRadius; out.roulette.rotorRadius = Math.max(out.roulette.pocketRadius + 0.06, R.wheelRadius * 0.72); }

  const T = raw.rouletteTable;
  if (Array.isArray(T?.feltSize) && T.feltSize.every(num)) out.rouletteTable.size = { w: T.feltSize[0], d: T.feltSize[1] };
  const cells = T?.cells ?? T?.betAreas;
  if (cells && typeof cells === 'object') {
    for (const k of Object.keys(DEFAULT_MANIFEST.rouletteTable.betAreas)) {
      const c = cells[k];
      if (Array.isArray(c) && c.length === 4 && c.every(num)) {
        const [x0, z0, x1, z1] = c as number[];
        out.rouletteTable.betAreas[k] = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0) };
      } else if (c && ['x', 'z', 'w', 'd'].every((p) => num(c[p]))) out.rouletteTable.betAreas[k] = c;
      else missing.push(`rouletteTable.cells.${k}`);
    }
  } else missing.push('rouletteTable.cells');

  const P = raw.plinko;
  take(out.plinko, 'pegSpacing', P, ['pegSpacing']);
  take(out.plinko, 'rowSpacing', P, ['rowSpacing']);
  take(out.plinko, 'minRows', P, ['rowsMin', 'minRows']);
  take(out.plinko, 'maxRows', P, ['rowsMax', 'maxRows']);
  take(out.plinko, 'bucketOffset', P, ['bucketGap', 'bucketOffset']);
  take(out.plinko, 'pegRadius', P, ['pegRadius']);
  take(out.plinko, 'ballRadius', P, ['ballRadius']);
  if (num(P?.playZ)) out.plinko.playZ = P.playZ;
  if (Array.isArray(P?.bucketSize) && P.bucketSize.every(num)) { out.plinko.bucketWidth = P.bucketSize[0]; out.plinko.bucketHeight = P.bucketSize[1]; if (num(P.bucketSize[2])) out.plinko.bucketDepth = P.bucketSize[2]; }
  else { take(out.plinko, 'bucketWidth', P, ['bucketWidth']); take(out.plinko, 'bucketHeight', P, ['bucketHeight']); }

  const S = raw.slot;
  if (isValidStrip(S?.reelStrip)) out.slot.reelStrip = S.reelStrip; else missing.push('slot.reelStrip');
  if (num(S?.symbolStepDeg)) out.slot.paylineAngles = Array.from({ length: 12 }, (_, k) => rad(k * S.symbolStepDeg));
  else if (Array.isArray(S?.paylineAngles) && S.paylineAngles.length === 12 && S.paylineAngles.every(num)) out.slot.paylineAngles = S.paylineAngles;
  else missing.push('slot.symbolStepDeg');
  take(out.slot, 'leverRestAngle', S, ['leverRestDeg'], rad);
  take(out.slot, 'leverPulledAngle', S, ['leverPulledDeg'], rad);
  take(out.slot, 'reelRadius', S, ['reelRadius']);

  if (missing.length) console.warn(`[3D] manifest.json no trae: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? '…' : ''}. Se usan valores del contrato.`);
  return out;
}
