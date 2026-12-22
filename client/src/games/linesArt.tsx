import { useId } from 'react';
import type { LineSymbol } from '../../../shared/games/lines';

/** Dibujos de los símbolos de Rodillos (viewBox 0 0 100 100), pensados sobre el fondo claro del rodillo. */
export function LineSymbolArt({ sym }: { sym: LineSymbol }) {
  const id = `ls${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  switch (sym) {
    case 'WILD':
      return (
        <>
          <defs>
            <radialGradient id={`${id}a`} cx="40%" cy="30%" r="80%"><stop offset="0" stopColor="#2c7a5a" /><stop offset="1" stopColor="#0a2a1e" /></radialGradient>
            <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff1b8" /><stop offset=".5" stopColor="#e2b444" /><stop offset="1" stopColor="#8a5a10" /></linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill={`url(#${id}g)`} />
          <circle cx="50" cy="50" r="38" fill={`url(#${id}a)`} />
          <path d="M50 20 C40 34 26 40 26 54 C26 64 36 70 45 64 C44 71 41 76 36 80 H64 C59 76 56 71 55 64 C64 70 74 64 74 54 C74 40 60 34 50 20 Z" fill={`url(#${id}g)`} stroke="#6d4708" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M44 32 C39 38 33 43 32 50" stroke="#fff" strokeOpacity=".6" strokeWidth="3" strokeLinecap="round" fill="none" />
        </>
      );
    case 'SEVEN':
      return (
        <>
          <defs><linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff8a8a" /><stop offset=".5" stopColor="#e0213a" /><stop offset="1" stopColor="#7a0716" /></linearGradient></defs>
          <path d="M18 16 H84 V30 C68 46 56 64 50 88 H30 C36 64 48 46 62 32 H34 V40 H18 Z" fill="#4a0510" transform="translate(2 3)" opacity=".45" />
          <path d="M18 16 H84 V30 C68 46 56 64 50 88 H30 C36 64 48 46 62 32 H34 V40 H18 Z" fill={`url(#${id}r)`} stroke="#5a0410" strokeWidth="3" strokeLinejoin="round" />
          <path d="M22 20 H78" stroke="#fff" strokeOpacity=".6" strokeWidth="3" strokeLinecap="round" />
        </>
      );
    case 'DIAMOND':
      return (
        <>
          <defs><linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d7ecff" /><stop offset=".5" stopColor="#3f86f0" /><stop offset="1" stopColor="#123a8c" /></linearGradient></defs>
          <polygon points="12,38 28,16 72,16 88,38 50,90" fill={`url(#${id}d)`} stroke="#0f2f78" strokeWidth="2.5" strokeLinejoin="round" />
          <polygon points="28,16 38,38 50,16" fill="#fff" opacity=".6" />
          <polygon points="12,38 38,38 50,90" fill="#fff" opacity=".28" />
          <polygon points="62,38 88,38 50,90" fill="#000" opacity=".15" />
          <path d="M12 38h76M38 38l12-22 12 22" stroke="#0f2f78" strokeOpacity=".5" strokeWidth="1.5" fill="none" />
        </>
      );
    case 'CROWN':
      return (
        <>
          <defs><linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff1b8" /><stop offset=".5" stopColor="#e7b843" /><stop offset="1" stopColor="#8a5a10" /></linearGradient></defs>
          <path d="M14 72 L10 30 L32 48 L50 18 L68 48 L90 30 L86 72 Z" fill={`url(#${id}g)`} stroke="#6d4708" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="12" y="68" width="76" height="14" rx="4" fill={`url(#${id}g)`} stroke="#6d4708" strokeWidth="2.5" />
          <circle cx="50" cy="56" r="7" fill="#d72a45" stroke="#6d4708" strokeWidth="1.5" />
          <circle cx="10" cy="29" r="5" fill="#fff4cc" stroke="#6d4708" strokeWidth="1.5" /><circle cx="50" cy="16" r="5" fill="#fff4cc" stroke="#6d4708" strokeWidth="1.5" /><circle cx="90" cy="29" r="5" fill="#fff4cc" stroke="#6d4708" strokeWidth="1.5" />
        </>
      );
    case 'BELL':
      return (
        <>
          <defs><linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#a86c0e" /><stop offset=".35" stopColor="#ffe9a0" /><stop offset=".6" stopColor="#e2ad35" /><stop offset="1" stopColor="#8a5a10" /></linearGradient></defs>
          <circle cx="50" cy="14" r="6" fill="none" stroke="#7a4f0a" strokeWidth="4" />
          <path d="M50 18 C30 18 26 36 26 52 C26 64 20 70 14 76 H86 C80 70 74 64 74 52 C74 36 70 18 50 18 Z" fill={`url(#${id}g)`} stroke="#6d4708" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="12" y="74" width="76" height="8" rx="4" fill="#c58b22" stroke="#6d4708" strokeWidth="2" />
          <circle cx="50" cy="88" r="7" fill="#c58b22" stroke="#6d4708" strokeWidth="2" />
        </>
      );
    case 'BAR':
      return (
        <>
          <rect x="8" y="30" width="84" height="40" rx="8" fill="#141414" stroke="#000" strokeWidth="2" />
          <rect x="12" y="34" width="76" height="32" rx="5" fill="none" stroke="#e2b444" strokeWidth="2" />
          <text x="50" y="59" textAnchor="middle" fontFamily="Inter, Arial, sans-serif" fontWeight="900" fontSize="25" fill="#ffffff" letterSpacing="2">BAR</text>
        </>
      );
    case 'CHERRY':
      return (
        <>
          <defs><radialGradient id={`${id}c`} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#ff9aa5" /><stop offset=".55" stopColor="#d81c35" /><stop offset="1" stopColor="#6a0614" /></radialGradient></defs>
          <path d="M34 62 C40 40 50 24 66 14 M66 14 C64 32 66 48 70 60" fill="none" stroke="#2f6b1c" strokeWidth="4" strokeLinecap="round" />
          <path d="M66 14 C78 8 90 12 92 22 C80 26 70 22 66 14 Z" fill="#3f9a2a" stroke="#235814" strokeWidth="1.5" />
          <circle cx="32" cy="70" r="18" fill={`url(#${id}c)`} stroke="#5a0410" strokeWidth="2" />
          <circle cx="68" cy="72" r="18" fill={`url(#${id}c)`} stroke="#5a0410" strokeWidth="2" />
          <circle cx="26" cy="63" r="4" fill="#fff" opacity=".8" /><circle cx="62" cy="65" r="4" fill="#fff" opacity=".8" />
        </>
      );
    case 'LEMON':
      return (
        <>
          <defs><radialGradient id={`${id}l`} cx="38%" cy="32%" r="75%"><stop offset="0" stopColor="#fffbd0" /><stop offset=".5" stopColor="#f5d92b" /><stop offset="1" stopColor="#a98a06" /></radialGradient></defs>
          <path d="M10 52 C12 46 16 44 20 42 C30 22 70 22 80 42 C84 44 88 46 90 52 C88 58 84 60 80 62 C70 82 30 82 20 62 C16 60 12 58 10 52 Z" fill={`url(#${id}l)`} stroke="#8a7005" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M34 36 C40 32 48 31 54 32" stroke="#fff" strokeOpacity=".75" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M56 26 C60 18 70 16 76 18 C72 26 64 28 56 26 Z" fill="#3f9a2a" stroke="#235814" strokeWidth="1.5" />
        </>
      );
  }
}
