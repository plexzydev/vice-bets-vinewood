/**
 * Marcos decorados de la foto de perfil: un aro con relieve y adornos que salen del círculo.
 * Se dibujan en un SVG encima del avatar. viewBox -50..50; el avatar ocupa un radio de 31,25 (el SVG mide 160% del avatar).
 */
import { useId, type ReactNode } from 'react';

export const ART_FRAMES = new Set(['rubi', 'cerezo', 'cromo', 'asfalto', 'feria', 'orovip', 'gatito']);

const R = 33; // radio del aro
const rad = (deg: number) => (deg * Math.PI) / 180;
const at = (deg: number, r = R): [number, number] => [Math.cos(rad(deg)) * r, Math.sin(rad(deg)) * r];
const steps = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / Math.max(1, n - 1));
/** Pseudoazar fijo (siempre dibuja igual). */
const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

type G = (n: string) => string;

/** Aro con relieve: borde oscuro, cuerpo con degradado y un brillo arriba a la izquierda. */
function Ring({ g, grad, w, edge = '#000', shine = 0.55, r = R }: { g: G; grad: string; w: number; edge?: string; shine?: number; r?: number }) {
  const c = 2 * Math.PI * r;
  return (
    <>
      <circle r={r} fill="none" stroke={edge} strokeWidth={w + 1.4} opacity=".6" />
      <circle r={r} fill="none" stroke={`url(#${g(grad)})`} strokeWidth={w} />
      <circle r={r - w * 0.22} fill="none" stroke="#fff" strokeWidth={Math.max(0.35, w * 0.16)} opacity={shine} strokeLinecap="round" strokeDasharray={`${c * 0.22} ${c}`} transform="rotate(200)" />
      <circle r={r + w * 0.25} fill="none" stroke="#000" strokeWidth={Math.max(0.3, w * 0.12)} opacity=".25" strokeDasharray={`${c * 0.3} ${c}`} transform="rotate(20)" />
    </>
  );
}

function Sparkle({ x, y, s = 1, c = '#fff' }: { x: number; y: number; s?: number; c?: string }) {
  return <path d="M0 -3 C0.3 -0.6 0.6 -0.3 3 0 C0.6 0.3 0.3 0.6 0 3 C-0.3 0.6 -0.6 0.3 -3 0 C-0.6 -0.3 -0.3 -0.6 0 -3Z" fill={c} transform={`translate(${x} ${y}) scale(${s})`} />;
}

/** Linear en coordenadas del dibujo (mismo sentido en todos los marcos). */
function Lin({ id, stops, x1 = -40, y1 = -40, x2 = 40, y2 = 40 }: { id: string; stops: [number, string][]; x1?: number; y1?: number; x2?: number; y2?: number }) {
  return <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>{stops.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}</linearGradient>;
}
function Rad({ id, stops, cx = 0.35, cy = 0.3 }: { id: string; stops: [number, string][]; cx?: number; cy?: number }) {
  return <radialGradient id={id} cx={cx} cy={cy} r="0.75">{stops.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}</radialGradient>;
}

// ---------------- Rubí: hilos de metal oscuro y cristales rojos facetados ----------------
function Crystal({ g, deg, len, w }: { g: G; deg: number; len: number; w: number }) {
  const [bx, by] = at(deg, R + 0.5);
  const [tx, ty] = at(deg, R + 0.5 + len);
  const [px, py] = [Math.cos(rad(deg + 90)) * w, Math.sin(rad(deg + 90)) * w];
  const [mx, my] = at(deg, R + 0.5 + len * 0.35);
  return (
    <>
      <polygon points={`${bx + px},${by + py} ${tx},${ty} ${mx},${my}`} fill={`url(#${g('rl')})`} />
      <polygon points={`${bx - px},${by - py} ${tx},${ty} ${mx},${my}`} fill={`url(#${g('rd')})`} />
      <line x1={mx} y1={my} x2={tx} y2={ty} stroke="#ffd3dc" strokeWidth="0.3" opacity=".8" />
    </>
  );
}

function Rubi({ g }: { g: G }) {
  const left = [[138, 9], [149, 14], [160, 8], [170, 17], [181, 11], [192, 15], [203, 8], [214, 12], [226, 7]];
  const top = [[-80, 7], [-68, 12], [-56, 16], [-44, 10], [-33, 13], [-22, 7]];
  return (
    <>
      <defs>
        <Lin id={g('m')} stops={[[0, '#c9ced6'], [0.35, '#3a3d45'], [0.6, '#8d929c'], [1, '#1c1e23']]} />
        <Lin id={g('rl')} stops={[[0, '#ffb3c1'], [0.5, '#ff3d63'], [1, '#c0102f']]} />
        <Lin id={g('rd')} stops={[[0, '#c41435'], [1, '#4f0210']]} x1={40} y1={-40} x2={-40} y2={40} />
      </defs>
      <Ring g={g} grad="m" w={2.6} edge="#08080a" />
      {[15, 75, 135].map((a) => <ellipse key={a} rx={R + 0.2} ry={R - 1.3} fill="none" stroke={`url(#${g('m')})`} strokeWidth="0.9" transform={`rotate(${a})`} opacity=".9" />)}
      <circle r={R - 2.1} fill="none" stroke="#e0173f" strokeWidth="0.6" opacity=".9" />
      {[...left, ...top].map(([d, l], i) => <Crystal key={d} g={g} deg={d} len={l} w={1.5 + (i % 3) * 0.35} />)}
      <Sparkle x={-44} y={-14} s={0.9} /><Sparkle x={36} y={-41} s={0.8} /><Sparkle x={-38} y={30} s={0.6} c="#ffd0da" /><Sparkle x={20} y={-46} s={0.5} />
    </>
  );
}

// ---------------- Cerezo en flor: aro rosa pálido con racimos de flores ----------------
function Blossom({ g, x, y, s = 1, rot = 0, tone = 0 }: { g: G; x: number; y: number; s?: number; rot?: number; tone?: number }) {
  const petal = 'M0 0 C-2.6 -1.4 -3.1 -4.6 -1.4 -6.3 L0 -5.3 L1.4 -6.3 C3.1 -4.6 2.6 -1.4 0 0Z';
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      {[0, 72, 144, 216, 288].map((a) => <path key={a} d={petal} fill={`url(#${g(tone ? 'p2' : 'p1')})`} stroke="#e57ea3" strokeWidth="0.25" transform={`rotate(${a})`} />)}
      <circle r="1.35" fill="#d81b60" />
      {[0, 72, 144, 216, 288].map((a) => { const [sx, sy] = [Math.cos(rad(a - 90)) * 2.1, Math.sin(rad(a - 90)) * 2.1]; return <circle key={a} cx={sx} cy={sy} r="0.42" fill="#ffd54f" />; })}
    </g>
  );
}

function Cerezo({ g }: { g: G }) {
  const flowers: [number, number, number][] = [
    [-108, 1.0, 0], [-94, 1.25, 1], [-78, 1.45, 0], [-64, 1.1, 1], [-50, 1.5, 0], [-36, 1.05, 1], [-22, 1.35, 0],
    [22, 1.25, 1], [36, 1.5, 0], [50, 1.1, 1], [63, 1.4, 0], [77, 1.0, 1],
  ];
  return (
    <>
      <defs>
        <Lin id={g('r')} stops={[[0, '#fff2f6'], [0.5, '#f6b9cf'], [1, '#fbd7e4']]} />
        <Rad id={g('p1')} cx={0.5} cy={0.95} stops={[[0, '#ffffff'], [0.55, '#ffc9dc'], [1, '#f27aa6']]} />
        <Rad id={g('p2')} cx={0.5} cy={0.95} stops={[[0, '#fff7fa'], [0.6, '#ffdbe8'], [1, '#f79bbd']]} />
      </defs>
      <Ring g={g} grad="r" w={3} edge="#b5527a" shine={0.7} />
      <circle r={R - 2} fill="none" stroke="#fff" strokeWidth="0.5" opacity=".9" />
      {/* hojitas debajo de las flores */}
      {[-86, -42, 30, 70].map((d) => { const [x, y] = at(d, R + 3.5); return <path key={d} d="M0 0 C1.6 -1.8 1.6 -4.2 0 -6 C-1.6 -4.2 -1.6 -1.8 0 0Z" fill="#8bc48a" stroke="#4f8a52" strokeWidth="0.25" transform={`translate(${x} ${y}) rotate(${d + 120})`} />; })}
      {flowers.map(([d, s, t], i) => { const [x, y] = at(d, R + 1.2 + (i % 2) * 1.6); return <Blossom key={d} g={g} x={x} y={y} s={s} rot={d * 1.7} tone={t} />; })}
      {[[-44, 22], [44, -10], [16, 45], [-30, -40]].map(([x, y], i) => <path key={i} d="M0 0 C-1.4 -0.8 -1.7 -2.6 -0.8 -3.5 L0 -3 L0.8 -3.5 C1.7 -2.6 1.4 -0.8 0 0Z" fill="#ffc2d6" transform={`translate(${x} ${y}) rotate(${i * 70 + 20})`} />)}
    </>
  );
}

// ---------------- Cromo: cadena de eslabones, engranajes y cables ----------------
function Gear({ g, x, y, s = 1, teeth = 10 }: { g: G; x: number; y: number; s?: number; teeth?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {Array.from({ length: teeth }, (_, i) => <rect key={i} x="-1.05" y="-6.1" width="2.1" height="2.8" rx="0.35" fill={`url(#${g('g')})`} stroke="#4a545c" strokeWidth="0.35" transform={`rotate(${(360 / teeth) * i})`} />)}
      <circle r="4.6" fill={`url(#${g('g')})`} stroke="#4a545c" strokeWidth="0.45" />
      <circle r="3.2" fill="none" stroke="#5f6a73" strokeWidth="0.35" />
      <circle r="1.5" fill="#2c3238" stroke="#9aa6af" strokeWidth="0.3" />
      <path d="M-3.4 -2 A4 4 0 0 1 -0.6 -3.9" fill="none" stroke="#fff" strokeWidth="0.5" opacity=".8" strokeLinecap="round" />
    </g>
  );
}

function Cromo({ g }: { g: G }) {
  const N = 24;
  return (
    <>
      <defs>
        <Lin id={g('c')} stops={[[0, '#ffffff'], [0.3, '#9aa6b0'], [0.55, '#eef2f5'], [0.8, '#6d7983'], [1, '#d5dde3']]} />
        <Rad id={g('g')} cx={0.35} cy={0.3} stops={[[0, '#ffffff'], [0.5, '#c3ccd3'], [1, '#6f7b85']]} />
      </defs>
      <circle r={R} fill="none" stroke="#1d2226" strokeWidth="5.2" opacity=".55" />
      {Array.from({ length: N }, (_, i) => {
        const d = (360 / N) * i;
        const [x, y] = at(d);
        return i % 2 === 0
          ? <rect key={i} x="-4.9" y="-2.3" width="9.8" height="4.6" rx="2.3" fill="none" stroke={`url(#${g('c')})`} strokeWidth="1.35" transform={`translate(${x} ${y}) rotate(${d + 90})`} />
          : <rect key={i} x="-4.6" y="-0.85" width="9.2" height="1.7" rx="0.85" fill={`url(#${g('c')})`} stroke="#4a545c" strokeWidth="0.3" transform={`translate(${x} ${y}) rotate(${d + 90})`} />;
      })}
      {/* cables de colores arriba a la izquierda */}
      {[['#e53935', 0], ['#fdd835', 2.2], ['#1e88e5', 4.4], ['#43a047', 6.6]].map(([c, o]) => (
        <g key={String(c)}>
          <path d={`M${-30 + Number(o) * 0.6} ${-17 - Number(o) * 0.4} C${-44 + Number(o)} ${-34} ${-34 + Number(o)} ${-49} ${-17 + Number(o)} ${-47 + Number(o) * 0.2}`} fill="none" stroke="#111" strokeWidth="2.4" strokeLinecap="round" opacity=".5" />
          <path d={`M${-30 + Number(o) * 0.6} ${-17 - Number(o) * 0.4} C${-44 + Number(o)} ${-34} ${-34 + Number(o)} ${-49} ${-17 + Number(o)} ${-47 + Number(o) * 0.2}`} fill="none" stroke={String(c)} strokeWidth="1.7" strokeLinecap="round" />
          <path d={`M${-30 + Number(o) * 0.6} ${-17 - Number(o) * 0.4} C${-44 + Number(o)} ${-34} ${-34 + Number(o)} ${-49} ${-17 + Number(o)} ${-47 + Number(o) * 0.2}`} fill="none" stroke="#fff" strokeWidth="0.4" strokeLinecap="round" opacity=".55" transform="translate(-0.4 -0.4)" />
          <rect x={-18.6 + Number(o)} y={-49 + Number(o) * 0.2} width="3.2" height="3.6" rx="0.6" fill={`url(#${g('g')})`} stroke="#4a545c" strokeWidth="0.3" />
        </g>
      ))}
      <Gear g={g} x={at(48, R + 3)[0]} y={at(48, R + 3)[1]} s={1.55} />
      <Gear g={g} x={at(62, R + 8)[0]} y={at(62, R + 8)[1]} s={0.85} teeth={8} />
      <Gear g={g} x={at(165, R + 2)[0]} y={at(165, R + 2)[1]} s={1.05} teeth={9} />
      {/* tuerca */}
      <g transform={`translate(${at(-35, R + 4)[0]} ${at(-35, R + 4)[1]}) rotate(15)`}>
        <polygon points="3.2,0 1.6,2.8 -1.6,2.8 -3.2,0 -1.6,-2.8 1.6,-2.8" fill={`url(#${g('g')})`} stroke="#4a545c" strokeWidth="0.4" />
        <circle r="1.2" fill="#2c3238" />
      </g>
    </>
  );
}

// ---------------- Asfalto: ruta con línea amarilla y conos ----------------
function Cone({ g, x, y, rot = 0, s = 1 }: { g: G; x: number; y: number; rot?: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <ellipse cx="0.8" cy="5.4" rx="5.6" ry="1.3" fill="#000" opacity=".35" />
      <path d="M-0.9 -6.2 L0.9 -6.2 L3.7 4 L-3.7 4 Z" fill={`url(#${g('cone')})`} stroke="#9c3d00" strokeWidth="0.35" strokeLinejoin="round" />
      <path d="M-1.9 -2.4 L1.9 -2.4 L2.4 -0.6 L-2.4 -0.6 Z" fill="#f4f4f4" />
      <path d="M-2.8 1 L2.8 1 L3.2 2.4 L-3.2 2.4 Z" fill="#f4f4f4" />
      <path d="M-0.6 -5.8 L-2.6 3.6" stroke="#fff" strokeWidth="0.45" opacity=".55" />
      <rect x="-5" y="4" width="10" height="1.7" rx="0.5" fill="#c94f08" stroke="#7a2e00" strokeWidth="0.3" />
    </g>
  );
}

function Asfalto({ g }: { g: G }) {
  return (
    <>
      <defs>
        <Lin id={g('a')} stops={[[0, '#55595e'], [0.5, '#2a2c30'], [1, '#3b3e43']]} />
        <Lin id={g('cone')} stops={[[0, '#ffb26b'], [0.5, '#ff7417'], [1, '#d3540a']]} x1={-4} y1={0} x2={4} y2={0} />
      </defs>
      <Ring g={g} grad="a" w={6.2} edge="#0d0e10" shine={0.25} />
      {/* textura de la ruta */}
      {Array.from({ length: 90 }, (_, i) => { const d = rnd(i) * 360; const rr = R - 2.6 + rnd(i + 99) * 5.2; const [x, y] = at(d, rr); return <circle key={i} cx={x} cy={y} r={0.18 + rnd(i + 7) * 0.22} fill={rnd(i + 3) > 0.5 ? '#8b9096' : '#16181b'} opacity=".8" />; })}
      <circle r={R + 2.5} fill="none" stroke="#e9e9e9" strokeWidth="0.45" opacity=".85" />
      <circle r={R - 2.5} fill="none" stroke="#e9e9e9" strokeWidth="0.45" opacity=".85" />
      <circle r={R} fill="none" stroke="#f5c518" strokeWidth="0.95" strokeDasharray="3.2 2.4" />
      <Cone g={g} x={at(42, R + 6)[0]} y={at(42, R + 6)[1]} rot={-12} s={1.45} />
      <Cone g={g} x={at(198, R + 5)[0]} y={at(198, R + 5)[1]} rot={8} s={1.15} />
      <Cone g={g} x={at(-62, R + 6)[0]} y={at(-62, R + 6)[1]} rot={20} s={0.8} />
    </>
  );
}

// ---------------- Feria: aro dorado con lamparitas, globos y banderines ----------------
function Balloon({ g, x, y, c, s = 1 }: { g: G; x: number; y: number; c: string; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse rx="3.6" ry="4.4" fill={`url(#${g(c)})`} stroke="#00000040" strokeWidth="0.3" />
      <ellipse cx="-1.3" cy="-1.8" rx="0.9" ry="1.4" fill="#fff" opacity=".7" transform="rotate(-25 -1.3 -1.8)" />
      <path d="M-0.7 4.3 L0.7 4.3 L0 5.3 Z" fill={`url(#${g(c)})`} />
    </g>
  );
}

function Feria({ g }: { g: G }) {
  const flags = ['#e53950', '#ffd23f', '#3fb6d9', '#7bd16b', '#e53950'];
  return (
    <>
      <defs>
        <Lin id={g('o')} stops={[[0, '#fff3c4'], [0.3, '#e6b347'], [0.55, '#9a6a14'], [0.8, '#f3d27c'], [1, '#c48d25']]} />
        <Rad id={g('bulbR')} cx={0.4} cy={0.35} stops={[[0, '#ffffff'], [0.4, '#ff8a9a'], [1, '#d3203b']]} />
        <Rad id={g('bulbY')} cx={0.4} cy={0.35} stops={[[0, '#ffffff'], [0.4, '#fff3b0'], [1, '#f2b705']]} />
        <Rad id={g('b1')} stops={[[0, '#fff5b8'], [0.6, '#ffd23f'], [1, '#d9a300']]} />
        <Rad id={g('b2')} stops={[[0, '#d6f6ff'], [0.6, '#4cc3d9'], [1, '#1f8aa3']]} />
        <Rad id={g('b3')} stops={[[0, '#ffd6e3'], [0.6, '#ef5d8b'], [1, '#b8295a']]} />
      </defs>
      <Ring g={g} grad="o" w={4.4} edge="#5c3d07" />
      {steps(0, 340, 18).map((d, i) => { const [x, y] = at(d); return <g key={d}><circle cx={x} cy={y} r="2.5" fill={i % 2 ? '#fff6c2' : '#ff4a63'} opacity=".28" /><circle cx={x} cy={y} r="1.45" fill={`url(#${g(i % 2 ? 'bulbY' : 'bulbR')})`} stroke="#7a5108" strokeWidth="0.25" /></g>; })}
      {/* banderines arriba a la izquierda */}
      <path d={`M${at(196, R + 2)[0]} ${at(196, R + 2)[1]} Q -40 -40 ${at(262, R + 2)[0]} ${at(262, R + 2)[1]}`} fill="none" stroke="#6b4a10" strokeWidth="0.5" />
      {steps(0.12, 0.88, 5).map((t, i) => {
        const [x0, y0] = at(196, R + 2), [x2, y2] = at(262, R + 2);
        const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * -40 + t * t * x2, y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * -40 + t * t * y2;
        return <path key={i} d={`M${x - 2} ${y} L${x + 2} ${y} L${x} ${y + 4.2} Z`} fill={flags[i]} stroke="#fff" strokeWidth="0.3" transform={`rotate(${-30 + i * 12} ${x} ${y})`} />;
      })}
      {/* globos arriba a la derecha */}
      <path d={`M${at(-42)[0]} ${at(-42)[1]} C 30 -36 33 -40 34 -44`} fill="none" stroke="#ddd" strokeWidth="0.35" />
      <path d={`M${at(-42)[0]} ${at(-42)[1]} C 32 -30 38 -34 40.5 -37`} fill="none" stroke="#ddd" strokeWidth="0.35" />
      <path d={`M${at(-42)[0]} ${at(-42)[1]} C 34 -26 40 -26 44 -29`} fill="none" stroke="#ddd" strokeWidth="0.35" />
      <Balloon g={g} x={34} y={-44} c="b1" s={1.05} />
      <Balloon g={g} x={41} y={-38} c="b2" s={0.95} />
      <Balloon g={g} x={45} y={-29.5} c="b3" s={0.9} />
      <Sparkle x={-42} y={20} s={0.7} c="#fff3c4" /><Sparkle x={8} y={-44} s={0.55} c="#fff3c4" />
    </>
  );
}

// ---------------- Oro VIP: corona de laureles, corona y perla ----------------
function LaurelLeaf({ g, deg, r, tilt, s = 1 }: { g: G; deg: number; r: number; tilt: number; s?: number }) {
  const [x, y] = at(deg, r);
  return (
    <g transform={`translate(${x} ${y}) rotate(${deg + 90 + tilt}) scale(${s})`}>
      <path d="M0 0 C2.1 -2 2.2 -5.6 0 -8.6 C-2.2 -5.6 -2.1 -2 0 0Z" fill={`url(#${g('leaf')})`} stroke="#7a560f" strokeWidth="0.3" />
      <path d="M0 -0.5 L0 -7.6" stroke="#8a6414" strokeWidth="0.3" opacity=".8" />
    </g>
  );
}

function OroVip({ g }: { g: G }) {
  // Dos ramas que suben desde abajo (90°) por cada lado y terminan arriba.
  const right = steps(84, -64, 14);
  const left = steps(96, 244, 14);
  return (
    <>
      <defs>
        <Lin id={g('o')} stops={[[0, '#fff1bf'], [0.35, '#d7a23b'], [0.6, '#8f6514'], [1, '#f3d27c']]} />
        <Lin id={g('leaf')} stops={[[0, '#fff0b0'], [0.5, '#e0ae3e'], [1, '#9c7016']]} x1={-3} y1={-8} x2={3} y2={0} />
        <Lin id={g('cr')} stops={[[0, '#fff5cf'], [0.45, '#f0c14b'], [1, '#a87b17']]} x1={-7} y1={-7} x2={7} y2={5} />
        <Rad id={g('pearl')} cx={0.35} cy={0.3} stops={[[0, '#ffffff'], [0.6, '#f1ece0'], [1, '#bdb39e']]} />
        <Rad id={g('gem')} cx={0.35} cy={0.3} stops={[[0, '#ffd1d9'], [1, '#c2183b']]} />
      </defs>
      <Ring g={g} grad="o" w={2.2} edge="#4d3405" />
      {right.map((d, i) => <LaurelLeaf key={'ro' + d} g={g} deg={d} r={R + 1.6} tilt={-38} s={1 - i * 0.012} />)}
      {right.map((d, i) => <LaurelLeaf key={'ri' + d} g={g} deg={d - 5} r={R + 0.6} tilt={-150} s={0.85 - i * 0.01} />)}
      {left.map((d, i) => <LaurelLeaf key={'lo' + d} g={g} deg={d} r={R + 1.6} tilt={38} s={1 - i * 0.012} />)}
      {left.map((d, i) => <LaurelLeaf key={'li' + d} g={g} deg={d + 5} r={R + 0.6} tilt={150} s={0.85 - i * 0.01} />)}
      {/* corona */}
      <g transform={`translate(${at(-50, R + 7)[0]} ${at(-50, R + 7)[1]}) rotate(38) scale(1.35)`}>
        <path d="M-7 3.2 L-8 -4.6 L-3.6 -0.6 L0 -7 L3.6 -0.6 L8 -4.6 L7 3.2 Z" fill={`url(#${g('cr')})`} stroke="#7a560f" strokeWidth="0.5" strokeLinejoin="round" />
        <rect x="-7.2" y="3" width="14.4" height="2.6" rx="0.8" fill={`url(#${g('cr')})`} stroke="#7a560f" strokeWidth="0.45" />
        <circle cx="0" cy="-7.4" r="1.15" fill={`url(#${g('pearl')})`} /><circle cx="-8.1" cy="-5" r="0.95" fill={`url(#${g('pearl')})`} /><circle cx="8.1" cy="-5" r="0.95" fill={`url(#${g('pearl')})`} />
        <circle cx="0" cy="4.3" r="1" fill={`url(#${g('gem')})`} /><circle cx="-4" cy="4.3" r="0.7" fill="#2e7bd6" /><circle cx="4" cy="4.3" r="0.7" fill="#2e7bd6" />
        <path d="M-6 -3.4 L-5.4 1.8" stroke="#fff" strokeWidth="0.45" opacity=".7" strokeLinecap="round" />
      </g>
      {/* perla abajo */}
      <circle cx={at(90)[0]} cy={at(90)[1] + 1.2} r="3.2" fill={`url(#${g('pearl')})`} stroke="#b08a3a" strokeWidth="0.5" />
      <Sparkle x={-41} y={-24} s={0.7} c="#fff5cf" /><Sparkle x={44} y={14} s={0.55} c="#fff5cf" />
    </>
  );
}

// ---------------- Gatito: aro rosa con un gato acostado arriba y la cola ----------------
function Gatito({ g }: { g: G }) {
  return (
    <>
      <defs>
        <Lin id={g('r')} stops={[[0, '#ffe3ee'], [0.45, '#f59fc3'], [1, '#e77fac']]} />
        <Lin id={g('fur')} stops={[[0, '#fff4f8'], [0.6, '#ffd3e3'], [1, '#f3a9c7']]} x1={-10} y1={-10} x2={10} y2={10} />
        <Rad id={g('bead1')} stops={[[0, '#ffffff'], [0.5, '#c6a6ff'], [1, '#7c4dd6']]} />
        <Rad id={g('bead2')} stops={[[0, '#ffffff'], [0.5, '#ffe08a'], [1, '#e0a400']]} />
        <Rad id={g('bead3')} stops={[[0, '#ffffff'], [0.5, '#9ff0dc'], [1, '#22a88a']]} />
      </defs>
      <Ring g={g} grad="r" w={4.4} edge="#b04a7a" shine={0.75} />
      {/* cola por la derecha */}
      <path d="M31 -12 C42 -12 47 -24 42 -34 C40 -38 36 -37 37 -33" fill="none" stroke="#c76b97" strokeWidth="4.4" strokeLinecap="round" opacity=".6" />
      <path d="M31 -12 C42 -12 47 -24 42 -34 C40 -38 36 -37 37 -33" fill="none" stroke={`url(#${g('fur')})`} strokeWidth="3.4" strokeLinecap="round" />
      <path d="M42.6 -31 C42 -35 40 -36.5 38 -35.5" fill="none" stroke="#f08ab5" strokeWidth="1.6" strokeLinecap="round" />
      {/* gato acostado sobre el aro, arriba a la izquierda */}
      <g transform={`translate(${at(-128, R + 3.5)[0]} ${at(-128, R + 3.5)[1]}) rotate(-38)`}>
        {/* cuerpo */}
        <ellipse cx="7" cy="3.2" rx="9" ry="4.6" fill={`url(#${g('fur')})`} stroke="#d97aa4" strokeWidth="0.45" />
        <ellipse cx="2" cy="6.6" rx="2" ry="1.3" fill="#fff4f8" stroke="#d97aa4" strokeWidth="0.35" />
        <ellipse cx="10.5" cy="6.8" rx="2" ry="1.3" fill="#fff4f8" stroke="#d97aa4" strokeWidth="0.35" />
        {/* orejas */}
        <path d="M-8.6 -3 L-7.8 -13 L-2.4 -7.4 Z" fill={`url(#${g('fur')})`} stroke="#d97aa4" strokeWidth="0.45" strokeLinejoin="round" />
        <path d="M8 -3.4 L6.4 -13 L1.8 -7.6 Z" fill={`url(#${g('fur')})`} stroke="#d97aa4" strokeWidth="0.45" strokeLinejoin="round" />
        <path d="M-7.2 -5 L-6.9 -10.6 L-3.9 -7.4 Z M6.3 -5.2 L5.4 -10.6 L2.9 -7.6 Z" fill="#f58fb8" />
        {/* cabeza */}
        <ellipse cx="0" cy="-1.6" rx="9.4" ry="7.6" fill={`url(#${g('fur')})`} stroke="#d97aa4" strokeWidth="0.5" />
        {/* ojos */}
        <ellipse cx="-3.5" cy="-2.4" rx="1.3" ry="1.75" fill="#3b2537" /><ellipse cx="3.5" cy="-2.4" rx="1.3" ry="1.75" fill="#3b2537" />
        <circle cx="-3.1" cy="-3" r="0.5" fill="#fff" /><circle cx="3.9" cy="-3" r="0.5" fill="#fff" />
        <path d="M-0.7 0.4 L0.7 0.4 L0 1.2 Z" fill="#e0608f" />
        <path d="M-1.6 1.9 Q-0.8 2.8 0 1.9 Q0.8 2.8 1.6 1.9" fill="none" stroke="#b8517c" strokeWidth="0.45" strokeLinecap="round" />
        <ellipse cx="-6" cy="1" rx="1.5" ry="0.9" fill="#f78fb8" opacity=".6" /><ellipse cx="6" cy="1" rx="1.5" ry="0.9" fill="#f78fb8" opacity=".6" />
        {/* bigotes */}
        <path d="M-5 0.6 L-10.6 -0.4 M-5 1.6 L-10.4 2.2 M5 0.6 L10.6 -0.4 M5 1.6 L10.4 2.2" stroke="#c97aa0" strokeWidth="0.3" strokeLinecap="round" />
        {/* moño */}
        <path d="M5.2 -8.6 L8.4 -10.4 L8.4 -6.8 Z M5.2 -8.6 L2.2 -10.6 L2.2 -6.8 Z" fill="#ff5c93" stroke="#c0306a" strokeWidth="0.3" />
        <circle cx="5.2" cy="-8.6" r="0.9" fill="#ff86b0" />
      </g>
      {/* cuentas */}
      {[[200, 'bead1', 2.3], [118, 'bead2', 2], [62, 'bead3', 2.2]].map(([d, c, r]) => { const [x, y] = at(Number(d), R + 0.4); return <g key={String(c)}><circle cx={x} cy={y} r={Number(r)} fill={`url(#${g(String(c))})`} stroke="#ffffff" strokeWidth="0.4" /><circle cx={x - Number(r) * 0.35} cy={y - Number(r) * 0.35} r={Number(r) * 0.3} fill="#fff" opacity=".8" /></g>; })}
      {/* corazoncitos */}
      {[[-42, 18, 0.8], [26, 43, 0.6], [44, 4, 0.55]].map(([x, y, s]) => <path key={x} d="M0 1.8 C-2.6 0 -2.4 -2.2 -0.9 -2.2 C-0.3 -2.2 0 -1.6 0 -1.6 C0 -1.6 0.3 -2.2 0.9 -2.2 C2.4 -2.2 2.6 0 0 1.8Z" fill="#ff86b0" transform={`translate(${x} ${y}) scale(${s})`} />)}
    </>
  );
}

function Art({ id, g }: { id: string; g: G }): ReactNode {
  switch (id) {
    case 'rubi': return <Rubi g={g} />;
    case 'cerezo': return <Cerezo g={g} />;
    case 'cromo': return <Cromo g={g} />;
    case 'asfalto': return <Asfalto g={g} />;
    case 'feria': return <Feria g={g} />;
    case 'orovip': return <OroVip g={g} />;
    case 'gatito': return <Gatito g={g} />;
    default: return null;
  }
}

/** Dibujo del marco, encima del avatar (sale del círculo). */
export function FrameArt({ id }: { id: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!ART_FRAMES.has(id)) return null;
  const g: G = (n) => `${uid}-${n}`;
  return (
    <svg className="pframe-art" viewBox="-50 -50 100 100" aria-hidden="true" overflow="visible">
      <Art id={id} g={g} />
    </svg>
  );
}
