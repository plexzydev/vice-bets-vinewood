import { ACCENTS, DEFAULT_LOOK, type ProfileLook } from '../../../shared/profile';
import { FrameArt } from './FrameArt';

/** Emblemas del avatar (formas llenas, sin emoji). */
const EMBLEM_PATHS: Record<string, string> = {
  pica: 'M12 2.5C9.2 6.3 4.5 9 4.5 13.2a3.9 3.9 0 0 0 6.6 2.8L10.2 21h3.6l-.9-5a3.9 3.9 0 0 0 6.6-2.8c0-4.2-4.7-6.9-7.5-10.7z',
  corazon: 'M12 20.5s-7.5-4.6-7.5-10.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.5c0 5.8-7.5 10.4-7.5 10.4z',
  diamante: 'M12 2.8 19.2 12 12 21.2 4.8 12z',
  trebol: 'M12 2.8a3.6 3.6 0 0 1 3.5 4.6 3.6 3.6 0 1 1-2.6 6.2L13.9 21h-3.8l1-7.4a3.6 3.6 0 1 1-2.6-6.2A3.6 3.6 0 0 1 12 2.8z',
  ficha: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4.2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6zM11 3.1h2v3h-2zM11 17.9h2v3h-2zM3.1 11h3v2h-3zM17.9 11h3v2h-3z',
  dado: 'M6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4zm2 2.6a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zm7 7.6a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM12 10.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z',
  corona: 'M3.5 8.2 8 12l4-6.5 4 6.5 4.5-3.8L18.6 18H5.4zM5.6 19.5h12.8V21H5.6z',
  estrella: 'M12 2.8l2.7 5.7 6.2.8-4.6 4.3 1.2 6.2L12 16.8l-5.5 3 1.2-6.2-4.6-4.3 6.2-.8z',
};

export const accentColor = (id: string) => (ACCENTS.find((a) => a.id === id) ?? ACCENTS[0]).color;

/** Fondo del perfil: un color o un degradado de dos (desde el nivel Oro). */
export function lookBackground(l: { accent: string; accent2?: string | null }) {
  return l.accent2 ? `linear-gradient(135deg, ${accentColor(l.accent)}, ${accentColor(l.accent2)})` : accentColor(l.accent);
}

/** Variables CSS con el color del perfil: --pc (principal) y --pc2 (segundo color o el mismo). */
export function lookVars(l?: { accent?: string; accent2?: string | null } | null): React.CSSProperties {
  const a = accentColor(l?.accent ?? 'verde');
  return { ['--pc' as string]: a, ['--pc2' as string]: l?.accent2 ? accentColor(l.accent2) : a } as React.CSSProperties;
}

export function initialsOf(name: string) {
  return name.split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}

export function Avatar({ name, look, size = 36 }: { name: string; look?: Partial<ProfileLook> | null; size?: number }) {
  const l = { ...DEFAULT_LOOK, ...(look ?? {}) };
  const path = EMBLEM_PATHS[l.emblem];
  return (
    <span
      className={`pavatar frame-${l.frame}`}
      style={{ width: size, height: size, background: lookBackground(l), fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {l.avatarUrl ? (
        <img src={l.avatarUrl} alt="" width={size} height={size} loading="lazy" />
      ) : path ? (
        <svg viewBox="0 0 24 24" width={Math.round(size * 0.52)} height={Math.round(size * 0.52)} fill="currentColor" fillRule="evenodd"><path d={path} /></svg>
      ) : (
        initialsOf(name)
      )}
      <FrameArt id={l.frame} />
    </span>
  );
}

/** Insignia del nivel VIP (solo texto, sobria). */
/** Distintivo de Dueño del casino. */
export function OwnerBadge() {
  return <span className="owner-badge" title="Dueño de Vices Bets"><svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M3.5 8.2 8 12l4-6.5 4 6.5 4.5-3.8L18.6 18H5.4z" /></svg>Dueño</span>;
}

export function VipBadge({ level, name }: { level: number; name: string }) {
  if (level <= 0) return null;
  return <span className={`vip-badge vip-${level}`}>{name}</span>;
}
