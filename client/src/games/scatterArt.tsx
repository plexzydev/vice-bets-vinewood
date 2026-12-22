/**
 * Símbolos de Huerta y Bóveda: ilustraciones que eligió el dueño (public/img/simbolos/<juego>-<código>.webp).
 * Las fichas multiplicadoras se dibujan acá en SVG porque llevan su valor escrito.
 */
import type { ReactElement } from 'react';
import type { ScatterGame } from '../../../shared/games/scatter';

const shine = (cx: number, cy: number, rx: number, ry: number, rot = -30) => (
  <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#fff" opacity=".45" transform={`rotate(${rot} ${cx} ${cy})`} />
);

function Grad({ id, a, b, r }: { id: string; a: string; b: string; r?: boolean }) {
  return r ? (
    <radialGradient id={id} cx="38%" cy="32%" r="75%"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient>
  ) : (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
  );
}

/** Ficha multiplicadora: semilla brillante (Huerta) o ficha dorada (Bóveda), con su valor. */
function MultArt({ game, value }: { game: ScatterGame; value: number }) {
  const hue = value >= 50 ? ['#ff8a80', '#b71c1c'] : value >= 10 ? ['#ce93d8', '#6a1b9a'] : value >= 5 ? ['#81d4fa', '#01579b'] : ['#a5d6a7', '#1b5e20'];
  const id = `mx-${game}-${value}`;
  return (
    <g>
      <defs><Grad id={id} a={game === 'boveda' ? '#fff3c4' : hue[0]} b={game === 'boveda' ? '#b8860b' : hue[1]} r /></defs>
      {game === 'boveda' ? (
        <>
          <circle cx="50" cy="50" r="40" fill={`url(#${id})`} stroke="#6d4c00" strokeWidth="2.5" />
          {Array.from({ length: 12 }, (_, i) => <rect key={i} x="47" y="11" width="6" height="8" rx="1" fill="#fff8dc" opacity=".85" transform={`rotate(${i * 30} 50 50)`} />)}
          <circle cx="50" cy="50" r="27" fill="#0f2b21" stroke="#f3dc8a" strokeWidth="2" />
        </>
      ) : (
        <>
          <path d="M50 8c20 10 36 26 36 46 0 18-16 32-36 32S14 72 14 54C14 34 30 18 50 8z" fill={`url(#${id})`} stroke="#000" strokeOpacity=".3" strokeWidth="2" />
          {shine(36, 36, 10, 5)}
        </>
      )}
      <text x="50" y={game === 'boveda' ? 58 : 64} textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="900" fontSize={value >= 100 ? 22 : 26} fill="#fff" stroke="#000" strokeOpacity=".35" strokeWidth="1" paintOrder="stroke">
        {value}x
      </text>
    </g>
  );
}

const SYMBOLS = new Set(['A', 'B', 'C', 'D', 'F', 'I', 'L', 'M', 'N', 'R', 'S', 'U', 'V', 'W', 'Z']);

export function ScatterSymbol({ game, code }: { game: ScatterGame; code: string }) {
  if (code.startsWith('x')) return <MultArt game={game} value={Number(code.slice(1))} />;
  if (!SYMBOLS.has(code)) return null;
  // Íconos ilustrados con fondo transparente (public/img/simbolos). ?v= obliga a bajar la versión nueva.
  return <image href={`/img/simbolos/${game}-${code}.webp?v=3`} width="100" height="100" preserveAspectRatio="xMidYMid meet" />;
}

export const SCATTER_NAME: Record<ScatterGame, string> = { huerta: 'Sol', boveda: 'Caja fuerte' };
export const MULT_NAME: Record<ScatterGame, string> = { huerta: 'Semilla multiplicadora', boveda: 'Ficha dorada' };
