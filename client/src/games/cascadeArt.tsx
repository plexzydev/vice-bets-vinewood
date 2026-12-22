import { useId } from 'react';
import type { CascadeSymbol } from '../../../shared/games/cascade';

/** Dibujos de los símbolos de Cascada (viewBox 0 0 100 100). Gemas facetadas con volumen y brillo. */

type P = [number, number];
const pts = (a: P[]) => a.map((p) => p.join(',')).join(' ');
const ring = (n: number, rx: number, ry: number, cx = 50, cy = 52, rot = -Math.PI / 2): P[] =>
  Array.from({ length: n }, (_, i) => [cx + rx * Math.cos(rot + (i * 2 * Math.PI) / n), cy + ry * Math.sin(rot + (i * 2 * Math.PI) / n)] as P);
const scale = (a: P[], k: number, cx = 50, cy = 52): P[] => a.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k] as P);

const COLORS: Record<Exclude<CascadeSymbol, 'CROWN'>, [string, string, string]> = {
  TOPAZ: ['#ffe39a', '#f2a73a', '#9c5a0c'],
  AMETHYST: ['#e2c6ff', '#9a5ad6', '#45197c'],
  SAPPHIRE: ['#b4d3ff', '#2f6fe0', '#0f2f78'],
  EMERALD: ['#a6f5cf', '#1fae6a', '#08502f'],
  RUBY: ['#ffb1bc', '#e0324b', '#6e0a1d'],
  DIAMOND: ['#ffffff', '#bfeaf7', '#4f9fbd'],
};

function cushion(w: number, h: number, c: number): P[] {
  const x0 = 50 - w / 2, x1 = 50 + w / 2, y0 = 52 - h / 2, y1 = 52 + h / 2;
  return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
}

const OUTLINES: Record<Exclude<CascadeSymbol, 'CROWN' | 'DIAMOND'>, P[]> = {
  TOPAZ: ring(6, 40, 40, 50, 52, 0),
  AMETHYST: ring(12, 31, 42),
  SAPPHIRE: cushion(76, 76, 16),
  EMERALD: cushion(60, 80, 15),
  RUBY: ring(16, 41, 41),
};

function Faceted({ id, outer, c }: { id: string; outer: P[]; c: [string, string, string] }) {
  const inner = scale(outer, 0.52, 50, 49);
  const n = outer.length;
  return (
    <>
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c[0]} /><stop offset=".45" stopColor={c[1]} /><stop offset="1" stopColor={c[2]} /></linearGradient>
        <radialGradient id={`${id}t`} cx="40%" cy="35%" r="75%"><stop offset="0" stopColor={c[0]} /><stop offset=".7" stopColor={c[1]} /><stop offset="1" stopColor={c[2]} /></radialGradient>
      </defs>
      <polygon points={pts(outer)} fill={c[2]} transform="translate(0 3)" opacity=".45" />
      <polygon points={pts(outer)} fill={`url(#${id}b)`} />
      {outer.map((p, i) => {
        const q = outer[(i + 1) % n];
        const shade = Math.cos(Math.atan2((p[1] + q[1]) / 2 - 52, (p[0] + q[0]) / 2 - 50) + 2.4);
        return (
          <polygon key={i} points={pts([p, q, inner[(i + 1) % n], inner[i]])}
            fill={shade > 0 ? '#ffffff' : '#000000'} opacity={Math.abs(shade) * 0.28} />
        );
      })}
      {outer.map((p, i) => <line key={`l${i}`} x1={p[0]} y1={p[1]} x2={inner[i][0]} y2={inner[i][1]} stroke="#ffffff" strokeOpacity=".22" strokeWidth=".8" />)}
      <polygon points={pts(inner)} fill={`url(#${id}t)`} stroke="#ffffff" strokeOpacity=".4" strokeWidth=".9" />
      <polygon points={pts(outer)} fill="none" stroke={c[2]} strokeWidth="2" strokeLinejoin="round" />
      <path d={`M${inner[0][0] - 8} ${inner[0][1] + 6} l7 -4 l3 6 z`} fill="#ffffff" opacity=".75" />
      <circle cx="35" cy="30" r="2.4" fill="#ffffff" opacity=".9" />
    </>
  );
}

function Brilliant({ id }: { id: string }) {
  const c = COLORS.DIAMOND;
  return (
    <>
      <defs>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset=".5" stopColor={c[1]} /><stop offset="1" stopColor={c[2]} /></linearGradient>
      </defs>
      <polygon points="14,38 30,18 70,18 86,38 50,90" fill={c[2]} opacity=".4" transform="translate(0 3)" />
      <polygon points="14,38 30,18 70,18 86,38 50,90" fill={`url(#${id}d)`} stroke={c[2]} strokeWidth="2" strokeLinejoin="round" />
      <polygon points="30,18 40,38 50,18" fill="#ffffff" opacity=".7" />
      <polygon points="50,18 60,38 70,18" fill="#ffffff" opacity=".35" />
      <polygon points="14,38 30,18 40,38" fill="#ffffff" opacity=".5" />
      <polygon points="70,18 86,38 60,38" fill="#000" opacity=".08" />
      <polygon points="14,38 40,38 50,90" fill="#ffffff" opacity=".35" />
      <polygon points="60,38 86,38 50,90" fill="#000" opacity=".12" />
      <polygon points="40,38 60,38 50,90" fill="#ffffff" opacity=".18" />
      <path d="M14 38h72M40 38l10-20 10 20" fill="none" stroke={c[2]} strokeOpacity=".55" strokeWidth="1.2" />
      <path d="M26 30l4-6" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <circle cx="74" cy="22" r="2.2" fill="#fff" />
    </>
  );
}

function Crown({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff1b8" /><stop offset=".45" stopColor="#e7b843" /><stop offset="1" stopColor="#8a5a10" /></linearGradient>
        <radialGradient id={`${id}r`} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#ffb3bd" /><stop offset=".6" stopColor="#d72a45" /><stop offset="1" stopColor="#6e0a1d" /></radialGradient>
      </defs>
      <path d="M14 74 L10 32 L32 50 L50 20 L68 50 L90 32 L86 74 Z" fill="#6d4708" opacity=".4" transform="translate(0 3)" />
      <path d="M14 74 L10 32 L32 50 L50 20 L68 50 L90 32 L86 74 Z" fill={`url(#${id}g)`} stroke="#7a4f0a" strokeWidth="2" strokeLinejoin="round" />
      <rect x="12" y="70" width="76" height="14" rx="4" fill={`url(#${id}g)`} stroke="#7a4f0a" strokeWidth="2" />
      <circle cx="10" cy="31" r="5" fill="#fff4cc" stroke="#7a4f0a" strokeWidth="1.5" />
      <circle cx="50" cy="18" r="5.5" fill="#fff4cc" stroke="#7a4f0a" strokeWidth="1.5" />
      <circle cx="90" cy="31" r="5" fill="#fff4cc" stroke="#7a4f0a" strokeWidth="1.5" />
      <circle cx="50" cy="58" r="8" fill={`url(#${id}r)`} stroke="#7a4f0a" strokeWidth="1.5" />
      <circle cx="28" cy="77" r="3.5" fill="#3d8bff" /><circle cx="50" cy="77" r="3.5" fill="#1fae6a" /><circle cx="72" cy="77" r="3.5" fill="#3d8bff" />
      <path d="M20 66 L18 40" stroke="#fff" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round" />
      <circle cx="47" cy="55" r="2" fill="#fff" />
    </>
  );
}

export function CascadeGem({ sym }: { sym: CascadeSymbol }) {
  const id = `cg${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (sym === 'CROWN') return <Crown id={id} />;
  if (sym === 'DIAMOND') return <Brilliant id={id} />;
  return <Faceted id={id} outer={OUTLINES[sym]} c={COLORS[sym]} />;
}
