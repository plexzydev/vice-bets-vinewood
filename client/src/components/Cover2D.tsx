import { CascadeGem } from '../games/cascadeArt';
import { LineSymbolArt } from '../games/linesArt';
import { ScatterSymbol } from '../games/scatterArt';

/** Portadas 2D (juegos sin modelo ni miniatura de Blender). Mismo estilo sobrio que las 3D. */
export type Cover2DId = 'minas' | 'crash' | 'cascada' | 'rodillos' | 'huerta' | 'boveda' | 'pollito';

export function Cover2D({ id }: { id: Cover2DId }) {
  if (id === 'huerta' || id === 'boveda') {
    const board = id === 'huerta'
      ? ['U', 'L', 'M', 'U', 'B', 'C', 'N', 'U', 'F', 'L', 'U', 'S', 'C', 'A', 'U', 'Z', 'M', 'U', 'B', 'S', 'L', 'U', 'x25', 'N', 'M', 'U', 'B', 'N', 'Z', 'C']
      : ['R', 'D', 'I', 'A', 'D', 'L', 'W', 'A', 'D', 'R', 'V', 'D', 'N', 'M', 'V', 'D', 'Z', 'R', 'A', 'x50', 'R', 'D', 'I', 'V', 'D', 'R', 'A', 'W', 'Z', 'N'];
    const hot = id === 'huerta' ? 'U' : 'D';
    const bg = id === 'huerta' ? ['#3f7d47', '#0c2214'] : ['#5a4a1c', '#0e1a14'];
    return (
      <svg viewBox="0 0 600 800" className="cover2d" aria-hidden="true">
        <defs><radialGradient id={`cv-${id}`} cx="50%" cy="30%" r="85%"><stop offset="0" stopColor={bg[0]} /><stop offset="1" stopColor={bg[1]} /></radialGradient></defs>
        <rect width="600" height="800" fill={`url(#cv-${id})`} />
        <g transform="translate(24 200)">
          <rect x="-10" y="-10" width="572" height="478" rx="26" fill="#000" fillOpacity=".3" stroke={id === 'boveda' ? '#c9a44d' : '#7fc48a'} strokeOpacity=".6" strokeWidth="3" />
          {board.map((c, i) => {
            const x = (i % 6) * 92, y = Math.floor(i / 6) * 92;
            const win = c === hot;
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <rect width="86" height="86" rx="14" fill={win ? '#f1cf6d' : '#fff'} fillOpacity={win ? 0.22 : 0.04} stroke={win ? '#f1cf6d' : 'none'} strokeWidth="2.5" />
                <svg x="6" y="6" width="74" height="74" viewBox="0 0 100 100"><ScatterSymbol game={id} code={c} /></svg>
              </g>
            );
          })}
        </g>
      </svg>
    );
  }
  if (id === 'pollito') {
    const lanes = [0, 1, 2, 3];
    return (
      <svg viewBox="0 0 600 800" className="cover2d" aria-hidden="true">
        <rect width="600" height="800" fill="#2f3a40" />
        <rect width="96" height="800" fill="#878b84" />
        <rect x="90" width="6" height="800" fill="#b7b9ae" />
        {lanes.map((l) => (
          <g key={l} transform={`translate(${96 + l * 110} 0)`}>
            <rect width="110" height="800" fill={l % 2 ? '#37424a' : '#3a454b'} />
            <path d="M110 0V800" stroke="#fff" strokeOpacity=".4" strokeWidth="4" strokeDasharray="34 26" />
            <rect x="20" y="380" width="70" height="40" rx="10" fill="#000" fillOpacity=".3" />
            <text x="55" y="408" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="800" fontSize="20" fill={l === 2 ? '#ffe7a0' : '#fff'} fillOpacity={l < 2 ? 0.5 : 0.9}>{['1.11x', '1.26x', '1.43x', '1.63x'][l]}</text>
          </g>
        ))}
        <g transform="translate(470 80)">
          <rect x="6" y="6" width="80" height="140" rx="22" fill="#e53935" />
          <rect x="16" y="88" width="60" height="32" rx="8" fill="#1f2b33" />
          <rect x="16" y="34" width="60" height="26" rx="8" fill="#1f2b33" />
          <rect x="20" y="138" width="16" height="7" rx="3" fill="#fff59d" />
          <rect x="56" y="138" width="16" height="7" rx="3" fill="#fff59d" />
        </g>
        <g transform="translate(250 280) scale(1.6)">
          <ellipse cx="50" cy="92" rx="26" ry="5" fill="#000" opacity=".25" />
          <path d="M44 80v10M58 80v10" stroke="#ef8f00" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="50" cy="60" rx="30" ry="26" fill="#ffd54f" stroke="#e0a800" strokeWidth="2.5" />
          <circle cx="62" cy="34" r="20" fill="#ffd54f" stroke="#e0a800" strokeWidth="2.5" />
          <path d="M58 15c2-6 8-8 10-4 2-4 8-2 6 4" fill="#ff7043" />
          <path d="M80 34l12 4-12 5z" fill="#ff9800" />
          <circle cx="69" cy="31" r="3.6" fill="#3e2723" />
        </g>
      </svg>
    );
  }
  if (id === 'cascada') {
    const board = ['RUBY', 'TOPAZ', 'EMERALD', 'EMERALD', 'SAPPHIRE', 'AMETHYST', 'TOPAZ', 'EMERALD', 'DIAMOND', 'RUBY', 'CROWN', 'TOPAZ', 'EMERALD', 'SAPPHIRE', 'TOPAZ', 'SAPPHIRE', 'TOPAZ', 'TOPAZ', 'AMETHYST', 'DIAMOND', 'RUBY', 'AMETHYST', 'CROWN', 'TOPAZ', 'SAPPHIRE'] as const;
    const win = new Set([1, 6, 11, 16, 17, 14]);
    return (
      <svg viewBox="0 0 600 800" className="cover2d" aria-hidden="true">
        <defs><radialGradient id="cag" cx="50%" cy="35%" r="80%"><stop offset="0" stopColor="#1a4636" /><stop offset="1" stopColor="#081a13" /></radialGradient></defs>
        <rect width="600" height="800" fill="url(#cag)" />
        <g transform="translate(62 170)">
          <rect x="-14" y="-14" width="504" height="504" rx="26" fill="#0a1d16" stroke="#2d5c49" strokeWidth="3" />
          {board.map((s, i) => {
            const x = (i % 5) * 96, y = Math.floor(i / 5) * 96;
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <rect width="88" height="88" rx="14" fill={win.has(i) ? '#2a5a45' : '#11291f'} stroke={win.has(i) ? '#e3c36d' : '#1f4033'} strokeWidth={win.has(i) ? 3 : 2} />
                <svg x="10" y="10" width="68" height="68" viewBox="0 0 100 100"><CascadeGem sym={s} /></svg>
              </g>
            );
          })}
        </g>
      </svg>
    );
  }
  if (id === 'rodillos') {
    const reels = [['CHERRY', 'SEVEN', 'BELL'], ['BAR', 'SEVEN', 'LEMON'], ['CROWN', 'WILD', 'CHERRY'], ['LEMON', 'SEVEN', 'DIAMOND'], ['BELL', 'BAR', 'CROWN']] as const;
    return (
      <svg viewBox="0 0 600 800" className="cover2d" aria-hidden="true">
        <defs><radialGradient id="rog" cx="50%" cy="35%" r="80%"><stop offset="0" stopColor="#1a4636" /><stop offset="1" stopColor="#081a13" /></radialGradient></defs>
        <rect width="600" height="800" fill="url(#rog)" />
        <g transform="translate(40 250)">
          <rect x="-12" y="-12" width="544" height="334" rx="24" fill="#0a1d16" stroke="#c9a44d" strokeWidth="4" />
          {reels.map((col, r) => (
            <g key={r} transform={`translate(${r * 104} 0)`}>
              <rect width="96" height="310" rx="12" fill="#f1ede2" />
              {col.map((s, row) => <svg key={row} x="8" y={row * 103 + 10} width="80" height="80" viewBox="0 0 100 100"><LineSymbolArt sym={s} /></svg>)}
            </g>
          ))}
          <path d="M-12 155 H532" stroke="#e3c36d" strokeWidth="5" strokeOpacity=".85" />
        </g>
      </svg>
    );
  }
  return <Cover2DClassic id={id} />;
}

function Cover2DClassic({ id }: { id: 'minas' | 'crash' }) {
  if (id === 'minas') {
    const gems = new Set([6, 8, 12, 16, 18]);
    const mine = 13;
    return (
      <svg viewBox="0 0 600 800" className="cover2d" aria-hidden="true">
        <defs>
          <radialGradient id="mg" cx="50%" cy="40%" r="75%"><stop offset="0" stopColor="#174333" /><stop offset="1" stopColor="#081a13" /></radialGradient>
          <linearGradient id="gem" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f1d27a" /><stop offset="1" stopColor="#b98d2f" /></linearGradient>
        </defs>
        <rect width="600" height="800" fill="url(#mg)" />
        <g transform="translate(90 190) rotate(-8 210 210)">
          {Array.from({ length: 25 }, (_, i) => {
            const x = (i % 5) * 86, y = Math.floor(i / 5) * 86;
            const open = gems.has(i) || i === mine;
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <rect width="76" height="76" rx="12" fill={open ? '#0c2219' : '#1f4b3a'} stroke={open ? '#2c5b47' : '#2f6450'} strokeWidth="2" />
                {gems.has(i) && <path d="M38 16 L58 34 L38 62 L18 34 Z" fill="url(#gem)" />}
                {i === mine && <g><circle cx="38" cy="40" r="15" fill="#c9443f" /><path d="M38 17v8M38 55v8M15 40h8M53 40h8" stroke="#c9443f" strokeWidth="4" strokeLinecap="round" /></g>}
              </g>
            );
          })}
        </g>
      </svg>
    );
  }
  const pts = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return `${60 + t * 470},${690 - (Math.exp(t * 3.2) - 1) / (Math.exp(3.2) - 1) * 470}`;
  }).join(' ');
  return (
    <svg viewBox="0 0 600 800" className="cover2d" aria-hidden="true">
      <defs>
        <radialGradient id="cg" cx="70%" cy="30%" r="80%"><stop offset="0" stopColor="#174333" /><stop offset="1" stopColor="#081a13" /></radialGradient>
        <linearGradient id="cf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9b45a" stopOpacity="0.35" /><stop offset="1" stopColor="#d9b45a" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="600" height="800" fill="url(#cg)" />
      {[0, 1, 2, 3, 4].map((i) => <line key={i} x1="60" x2="540" y1={220 + i * 117} y2={220 + i * 117} stroke="#ffffff" strokeOpacity="0.05" />)}
      <polygon points={`60,690 ${pts} 530,690`} fill="url(#cf)" />
      <polyline points={pts} fill="none" stroke="#d9b45a" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="530" cy="220" r="13" fill="#f4e3b0" />
      <text x="300" y="150" textAnchor="middle" fill="#f4f7f5" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="88" letterSpacing="-2">12,48x</text>
    </svg>
  );
}
