import * as THREE from 'three';
import { rankOf, suitOf } from '../../../shared/cards';

/** Texturas dibujadas con canvas para las piezas de reemplazo (sobrias, sin ilustraciones). */
const FONT = "'Inter Variable', Inter, 'Segoe UI', sans-serif";
export const COLORS = { green: '#0f2b21', felt: '#0e3a2a', ivory: '#f5f2ea', ink: '#141414', red: '#c8102e', gold: '#d9b45a' };

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

export function texFrom(c: HTMLCanvasElement, anisotropy = 4): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

// Logo (espada de Vices). Se carga una vez y las texturas que lo usan se actualizan al llegar.
let logoImg: HTMLImageElement | null = null;
const logoWaiters: (() => void)[] = [];
function withLogo(draw: (img: HTMLImageElement) => void, tex: THREE.Texture) {
  const run = () => { draw(logoImg!); tex.needsUpdate = true; };
  if (logoImg?.complete && logoImg.naturalWidth) return run();
  logoWaiters.push(run);
  if (!logoImg) {
    logoImg = new Image();
    logoImg.onload = () => logoWaiters.splice(0).forEach((f) => f());
    logoImg.src = '/assets/textures/logo_spade.png';
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

// ---------- Palos ----------
export function drawSuit(g: CanvasRenderingContext2D, suit: string, cx: number, cy: number, s: number) {
  g.save();
  g.translate(cx, cy);
  g.scale(s / 100, s / 100);
  g.beginPath();
  if (suit === 'H') {
    g.moveTo(0, 38);
    g.bezierCurveTo(-60, -5, -48, -55, 0, -22);
    g.bezierCurveTo(48, -55, 60, -5, 0, 38);
  } else if (suit === 'D') {
    g.moveTo(0, -48); g.lineTo(36, 0); g.lineTo(0, 48); g.lineTo(-36, 0); g.closePath();
  } else if (suit === 'S') {
    g.moveTo(0, -46);
    g.bezierCurveTo(52, -4, 54, 34, 14, 26);
    g.quadraticCurveTo(6, 38, 16, 48); g.lineTo(-16, 48); g.quadraticCurveTo(-6, 38, -14, 26);
    g.bezierCurveTo(-54, 34, -52, -4, 0, -46);
  } else {
    g.arc(0, -22, 19, 0, Math.PI * 2);
    g.moveTo(-20, 8); g.arc(-22, 8, 19, 0, Math.PI * 2);
    g.moveTo(42, 8); g.arc(22, 8, 19, 0, Math.PI * 2);
    g.moveTo(8, 10); g.quadraticCurveTo(6, 38, 16, 48); g.lineTo(-16, 48); g.quadraticCurveTo(-6, 38, -8, 10); g.closePath();
  }
  g.fill();
  g.restore();
}

/** Cara de una carta (256 × 358): índice arriba a la izquierda y abajo a la derecha, palo grande al centro. */
export function cardFaceTexture(code: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 358);
  const suit = suitOf(code), rank = rankOf(code);
  const color = suit === 'H' || suit === 'D' ? COLORS.red : COLORS.ink;
  g.fillStyle = COLORS.ivory;
  roundRect(g, 0, 0, 256, 358, 18);
  g.fill();
  g.fillStyle = color;
  g.font = `700 ${rank === '10' ? 50 : 56}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillText(rank, 40, 70);
  drawSuit(g, suit, 40, 104, 34);
  g.save();
  g.translate(256, 358);
  g.rotate(Math.PI);
  g.fillText(rank, 40, 70);
  drawSuit(g, suit, 40, 104, 34);
  g.restore();
  drawSuit(g, suit, 128, 182, rank === 'A' ? 120 : 92);
  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    g.strokeStyle = color;
    g.globalAlpha = 0.35;
    g.lineWidth = 3;
    roundRect(g, 74, 96, 108, 172, 10);
    g.stroke();
    g.globalAlpha = 1;
  }
  return texFrom(c, 8);
}

let backTex: THREE.CanvasTexture | null = null;
export function cardBackTexture(): THREE.CanvasTexture {
  if (backTex) return backTex;
  const [c, g] = canvas(256, 358);
  g.fillStyle = COLORS.green;
  roundRect(g, 0, 0, 256, 358, 18);
  g.fill();
  g.strokeStyle = 'rgba(217,180,90,0.7)';
  g.lineWidth = 4;
  roundRect(g, 16, 16, 224, 326, 10);
  g.stroke();
  backTex = texFrom(c, 8);
  withLogo((img) => {
    g.globalAlpha = 0.9;
    g.drawImage(img, 128 - 52, 179 - 52, 104, 104);
    g.globalAlpha = 1;
  }, backTex);
  return backTex;
}

// ---------- Fichas ----------
export const CHIP_VALUES = [100, 500, 1000, 5000, 10000, 25000, 50000, 100000] as const;
export const CHIP_NAMES: Record<number, string> = { 100: 'Chip_100', 500: 'Chip_500', 1000: 'Chip_1K', 5000: 'Chip_5K', 10000: 'Chip_10K', 25000: 'Chip_25K', 50000: 'Chip_50K', 100000: 'Chip_100K' };
export const CHIP_COLORS: Record<number, string> = { 100: '#e9e6de', 500: '#b3262e', 1000: '#24569c', 5000: '#1f6b45', 10000: '#1a1a1a', 25000: '#5e3a8c', 50000: '#c79a35', 100000: '#d06a1f' };
export const chipLabel = (v: number) => (v >= 1000 ? `${v / 1000}K` : String(v));

export function chipFaceTexture(value: number, side: 'logo' | 'value'): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const col = CHIP_COLORS[value];
  const light = value === 100 || value === 50000;
  g.fillStyle = col;
  g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  // marcas del borde
  g.fillStyle = light ? '#2a2a2a' : '#f3f1ea';
  for (let i = 0; i < 6; i++) {
    g.save(); g.translate(128, 128); g.rotate((i * Math.PI) / 3);
    g.fillRect(-14, -128, 28, 30);
    g.restore();
  }
  g.strokeStyle = light ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.55)';
  g.lineWidth = 4;
  g.beginPath(); g.arc(128, 128, 84, 0, Math.PI * 2); g.stroke();
  const tex = texFrom(c);
  if (side === 'value') {
    g.fillStyle = light ? '#1b1b1b' : '#ffffff';
    g.font = `700 ${chipLabel(value).length > 3 ? 54 : 64}px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(chipLabel(value), 128, 132);
  } else {
    withLogo((img) => {
      g.save();
      if (light) g.filter = 'invert(1)';
      g.drawImage(img, 128 - 54, 128 - 54, 108, 108);
      g.restore();
    }, tex);
  }
  return tex;
}

export function chipSideTexture(value: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 16);
  const light = value === 100 || value === 50000;
  g.fillStyle = CHIP_COLORS[value];
  g.fillRect(0, 0, 256, 16);
  g.fillStyle = light ? '#2a2a2a' : '#f3f1ea';
  for (let i = 0; i < 6; i++) g.fillRect(i * (256 / 6) + 8, 0, 14, 16);
  return texFrom(c);
}

// ---------- Dados ----------
export function dieFaceTexture(n: number): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = COLORS.ivory;
  g.fillRect(0, 0, 128, 128);
  const pos: Record<number, [number, number][]> = {
    1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]],
    4: [[34, 34], [94, 34], [34, 94], [94, 94]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]],
    6: [[34, 30], [94, 30], [34, 64], [94, 64], [34, 98], [94, 98]],
  };
  g.fillStyle = n === 1 ? COLORS.red : COLORS.green;
  for (const [x, y] of pos[n]) { g.beginPath(); g.arc(x, y, n === 1 ? 15 : 11, 0, Math.PI * 2); g.fill(); }
  return texFrom(c);
}

// ---------- Tragamonedas ----------
export function symbolTexture(sym: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = COLORS.ivory;
  g.fillRect(0, 0, 256, 256);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const tex = texFrom(c);
  switch (sym) {
    case 'SEVEN':
      g.fillStyle = COLORS.red; g.font = `800 170px ${FONT}`; g.fillText('7', 128, 140); break;
    case 'BAR':
      g.fillStyle = COLORS.ink; roundRect(g, 38, 92, 180, 72, 10); g.fill();
      g.fillStyle = COLORS.ivory; g.font = `800 56px ${FONT}`; g.fillText('BAR', 128, 130); break;
    case 'CHERRY':
      g.strokeStyle = COLORS.green; g.lineWidth = 8; g.beginPath(); g.moveTo(96, 160); g.quadraticCurveTo(120, 80, 160, 60); g.moveTo(160, 160); g.quadraticCurveTo(160, 100, 160, 60); g.stroke();
      g.fillStyle = COLORS.red; g.beginPath(); g.arc(92, 172, 34, 0, Math.PI * 2); g.arc(164, 176, 34, 0, Math.PI * 2); g.fill(); break;
    case 'BELL':
      g.fillStyle = COLORS.gold; g.beginPath(); g.moveTo(70, 176); g.bezierCurveTo(80, 150, 70, 70, 128, 62); g.bezierCurveTo(186, 70, 176, 150, 186, 176); g.closePath(); g.fill();
      g.fillRect(60, 176, 136, 14); g.beginPath(); g.arc(128, 200, 14, 0, Math.PI * 2); g.fill(); break;
    case 'DIAMOND':
      g.fillStyle = '#2f7fb5'; g.beginPath(); g.moveTo(128, 48); g.lineTo(196, 128); g.lineTo(128, 208); g.lineTo(60, 128); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 4; g.beginPath(); g.moveTo(60, 128); g.lineTo(196, 128); g.moveTo(128, 48); g.lineTo(128, 208); g.stroke(); break;
    case 'SPADE':
      g.fillStyle = COLORS.green; g.beginPath(); g.arc(128, 128, 92, 0, Math.PI * 2); g.fill();
      withLogo((img) => g.drawImage(img, 128 - 62, 128 - 62, 124, 124), tex);
      break;
  }
  return tex;
}

// ---------- Etiquetas ----------
export function labelTexture(text: string, opts: { w?: number; h?: number; bg?: string; fg?: string; size?: number; weight?: number } = {}): THREE.CanvasTexture {
  const w = opts.w ?? 256, h = opts.h ?? 128;
  const [c, g] = canvas(w, h);
  if (opts.bg) { g.fillStyle = opts.bg; roundRect(g, 0, 0, w, h, Math.min(w, h) * 0.18); g.fill(); }
  g.fillStyle = opts.fg ?? '#fff';
  g.font = `${opts.weight ?? 700} ${opts.size ?? h * 0.5}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  return texFrom(c);
}

export function feltTexture(base = COLORS.felt): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  // grano muy suave
  const img = g.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 10;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = texFrom(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
