/**
 * Perfil del jugador y membresías VIP. Lo usan el servidor (que valida y decide) y el navegador (que muestra).
 * Todo es cosmético o de acceso: nada de esto cambia probabilidades ni pagos.
 */

export interface VipLevel { level: number; key: string; name: string; wagered: number }

/** Niveles por lo apostado en total con ese personaje. El staff también puede dar un nivel por un tiempo. */
export const VIP_LEVELS: readonly VipLevel[] = [
  { level: 0, key: 'miembro', name: 'Miembro', wagered: 0 },
  { level: 1, key: 'bronce', name: 'Bronce', wagered: 1_000_000 },
  { level: 2, key: 'plata', name: 'Plata', wagered: 10_000_000 },
  { level: 3, key: 'oro', name: 'Oro', wagered: 50_000_000 },
  { level: 4, key: 'platino', name: 'Platino', wagered: 250_000_000 },
  { level: 5, key: 'diamante', name: 'Diamante', wagered: 1_000_000_000 },
];
export const VIP_MAX = VIP_LEVELS.length - 1;

export function levelFromWagered(wagered: number): number {
  let l = 0;
  for (const v of VIP_LEVELS) if (wagered >= v.wagered) l = v.level;
  return l;
}

export interface VipGrant { level: number; expiresAt: number }

/** Nivel que vale ahora: el más alto entre lo ganado jugando y la membresía dada por el staff (si no venció). */
export function effectiveLevel(wagered: number, grant: VipGrant | null, now: number): number {
  const played = levelFromWagered(wagered);
  return grant && grant.expiresAt > now ? Math.max(played, Math.min(grant.level, VIP_MAX)) : played;
}

export const vipName = (level: number) => VIP_LEVELS[Math.max(0, Math.min(level, VIP_MAX))].name;

// ---- Apariencia ----
export interface Cosmetic { id: string; name: string; level: number }

export const ACCENTS: readonly (Cosmetic & { color: string })[] = [
  { id: 'verde', name: 'Verde', level: 0, color: '#3f7f62' },
  { id: 'salvia', name: 'Salvia', level: 0, color: '#6f8f7d' },
  { id: 'pizarra', name: 'Pizarra', level: 0, color: '#56636b' },
  { id: 'arena', name: 'Arena', level: 0, color: '#8a7f68' },
  { id: 'azul', name: 'Azul', level: 1, color: '#3f6a8a' },
  { id: 'bordo', name: 'Bordó', level: 2, color: '#7d3b44' },
  { id: 'cobre', name: 'Cobre', level: 2, color: '#9a6240' },
  { id: 'oro', name: 'Oro', level: 3, color: '#a88a3c' },
  { id: 'platino', name: 'Platino', level: 4, color: '#9aa4aa' },
  { id: 'diamante', name: 'Diamante', level: 5, color: '#5fa3b0' },
];

export const EMBLEMS: readonly Cosmetic[] = [
  { id: 'iniciales', name: 'Iniciales', level: 0 },
  { id: 'pica', name: 'Pica', level: 0 },
  { id: 'corazon', name: 'Corazón', level: 0 },
  { id: 'diamante', name: 'Diamante', level: 0 },
  { id: 'trebol', name: 'Trébol', level: 0 },
  { id: 'ficha', name: 'Ficha', level: 1 },
  { id: 'dado', name: 'Dado', level: 2 },
  { id: 'corona', name: 'Corona', level: 3 },
  { id: 'estrella', name: 'Estrella', level: 4 },
];

export const FRAMES: readonly Cosmetic[] = [
  { id: 'ninguno', name: 'Sin marco', level: 0 },
  { id: 'fino', name: 'Fino', level: 0 },
  { id: 'asfalto', name: 'Asfalto', level: 0 },
  { id: 'cerezo', name: 'Cerezo en flor', level: 1 },
  { id: 'gatito', name: 'Gatito', level: 1 },
  { id: 'doble', name: 'Doble', level: 2 },
  { id: 'cromo', name: 'Cromo', level: 2 },
  { id: 'feria', name: 'Feria', level: 2 },
  { id: 'oro', name: 'Oro', level: 3 },
  { id: 'rubi', name: 'Rubí', level: 3 },
  { id: 'platino', name: 'Platino', level: 4 },
  { id: 'orovip', name: 'Oro VIP', level: 4 },
  { id: 'diamante', name: 'Diamante', level: 5 },
];

export interface ProfileLook { accent: string; emblem: string; frame: string; accent2?: string | null; avatarUrl?: string | null }
export const DEFAULT_LOOK: ProfileLook = { accent: 'verde', emblem: 'iniciales', frame: 'ninguno' };

export function cosmeticLevel(kind: 'accent' | 'emblem' | 'frame', id: string): number | null {
  const list: readonly Cosmetic[] = kind === 'accent' ? ACCENTS : kind === 'emblem' ? EMBLEMS : FRAMES;
  return list.find((c) => c.id === id)?.level ?? null;
}

// ---- Tag y presentación ----
export const TAG_MIN = 2;
/** El tag es el título que va debajo del nombre. */
export const TAG_MAX = 24;
export const BIO_MAX = 160;
export const STATUS_MAX = 80;
export const FAVORITES_MAX = 3;
/** Desde este nivel se puede usar un degradado de dos colores. */
export const GRADIENT_LEVEL = 3;

/** Sugerencias de título (el jugador puede escribir el suyo). */
export const TAG_SUGGESTIONS = ['Ballena', 'Rojo 17', 'Siempre al cero', 'Mano caliente', 'Cazador de ases', 'Noche larga', 'Último en irse', 'Doble o nada'];

/** Cuánto dura el estado: 0 = no se borra. */
export const STATUS_TTL = [
  { ms: 0, label: 'No borrar' },
  { ms: 3_600_000, label: '1 hora' },
  { ms: 4 * 3_600_000, label: '4 horas' },
  { ms: 86_400_000, label: '1 día' },
  { ms: 7 * 86_400_000, label: '1 semana' },
] as const;

/** Versión de las normas del perfil. Si cambian, se sube el número y todos tienen que volver a aceptarlas. */
export const PROFILE_RULES_VERSION = 1;

/** Normas del perfil (se muestran en el editor y en Legales › Normas del perfil). */
export const PROFILE_RULES: readonly { title: string; text: string }[] = [
  { title: 'Solo VW-RP', text: 'No se puede nombrar, promocionar ni mostrar otros servidores, comunidades o tiendas, ni sus logos, enlaces o invitaciones. Tampoco alianzas, staff o relaciones con otros servidores.' },
  { title: 'Nada de la vida real', text: 'No pongas datos personales tuyos ni de otros (nombre real, teléfono, dirección, redes, fotos de personas reales sin permiso), ni relaciones o asuntos de la vida real de otros jugadores.' },
  { title: 'Sin enlaces ni publicidad', text: 'No se permiten enlaces, direcciones web, invitaciones de Discord ni publicidad de ningún tipo. El sitio los rechaza automáticamente.' },
  { title: 'Respeto', text: 'Nada de insultos, discriminación, contenido sexual, violencia explícita, drogas reales ni apología de delitos reales. Tampoco burlas o ataques dirigidos a otros jugadores.' },
  { title: 'No hacerse pasar por otro', text: 'No uses el nombre, la foto o el estilo de otro jugador, del staff de VW-RP o del casino.' },
  { title: 'Imágenes propias o permitidas', text: 'Subí solo imágenes que puedas usar. Las capturas del juego y de tu personaje están bien.' },
  { title: 'Moderación', text: 'El staff puede quitar tu foto, tu portada o tus textos sin aviso previo. Si no se respetan estas normas, también puede suspender la cuenta. Todo queda registrado.' },
];

/** Detecta enlaces, dominios e invitaciones (publicidad de otros servidores). */
export function hasLink(text: string): boolean {
  // Disfraces comunes: [.] (.) {.} [punto] (dot), letras anchas, hxxp
  const t = text.toLowerCase().normalize('NFKC')
    .replace(/\s*[[({]\s*(\.|punto|dot)\s*[\])}]\s*/g, '.')
    .replace(/\s+(punto|dot)\s+/g, '.');
  if (/(https?:\/\/|hxxps?:?\/?\/?|www\.|discord\s*\.\s*(gg|com|io|me)|discordapp|\.gg\/|t\.me\/|bit\.ly)/.test(t)) return true;
  // Letras separadas con espacios o símbolos: "d i s c o r d . g g", "w w w"
  const squash = t.replace(/[\s\-_*|·•~^'"]+/g, '');
  if (/(https?:\/\/|hxxps?|www\.|discord\.?(gg|com\/invite|app)|\.gg\/|t\.me\/|bit\.ly)/.test(squash)) return true;
  // Dominios: algo.com, algo .net, etc.
  return /[a-z0-9-]{2,}\s?\.\s?(com|net|org|gg|io|ar|es|xyz|me|tv|ly|app|store|shop|link|site|online|club|fun|gq|tk)\b/.test(t);
}

/** Caracteres invisibles o que invierten el texto (sirven para disfrazar contenido). */
const INVISIBLE = /[\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/;
/** Marcado o código (HTML, manejadores de eventos, esquemas peligrosos). */
const MARKUP = /<\s*\/?\s*[a-z!?]|\bon[a-z]+\s*=|javascript\s*:|data\s*:\s*text\/html|&#x?[0-9a-f]+;/i;

/** Texto libre seguro: sin marcado, sin invisibles, sin controles. Devuelve un error o null. */
export function unsafeText(t: string): string | null {
  if (INVISIBLE.test(t)) return 'Tiene caracteres invisibles o de control que no se permiten.';
  if (MARKUP.test(t)) return 'No se permite código ni etiquetas HTML.';
  return null;
}

/** Nombres que confunden con el staff o con el casino: solo los puede usar un admin. */
const RESERVED = ['admin', 'administrador', 'staff', 'moderador', 'mod', 'soporte', 'vices', 'vicesbets', 'casino', 'oficial', 'vwrp', 'vw-rp', 'dueño', 'owner'];

/** Normaliza y valida un tag. Devuelve el tag limpio o un mensaje de error. */
export function cleanTag(raw: string, isAdmin: boolean): { ok: true; tag: string | null } | { ok: false; error: string } {
  const t = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (t === '') return { ok: true, tag: null };
  if (t.length < TAG_MIN || t.length > TAG_MAX) return { ok: false, error: `El tag va de ${TAG_MIN} a ${TAG_MAX} caracteres.` };
  if (!/^[\p{L}\p{N} ._\-]+$/u.test(t)) return { ok: false, error: 'El tag solo puede tener letras, números, espacios, punto, guion y guion bajo.' };
  const flat = t.toLowerCase().replace(/[\s._\-]/g, '');
  if (!isAdmin && RESERVED.some((r) => flat.includes(r.replace(/-/g, '')))) return { ok: false, error: 'Ese tag está reservado para el staff.' };
  if (hasLink(t)) return { ok: false, error: 'No se permiten enlaces ni direcciones web.' };
  return { ok: true, tag: t };
}

/** Presentación: texto plano, sin saltos de línea de más. */
export function cleanBio(raw: string): { ok: true; bio: string | null } | { ok: false; error: string } {
  const b = raw.normalize('NFC').replace(/\r/g, '').replace(/\n{2,}/g, '\n').replace(/[^\S\n]+/g, ' ').trim();
  if (b === '') return { ok: true, bio: null };
  if (b.length > BIO_MAX) return { ok: false, error: `La presentación tiene como máximo ${BIO_MAX} caracteres.` };
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(b)) return { ok: false, error: 'La presentación tiene caracteres no permitidos.' };
  const bad = unsafeText(b);
  if (bad) return { ok: false, error: `La presentación no es válida: ${bad.charAt(0).toLowerCase()}${bad.slice(1)}` };
  if (hasLink(b)) return { ok: false, error: 'No se permiten enlaces, direcciones web ni invitaciones (normas del perfil).' };
  return { ok: true, bio: b };
}

/** Estado corto ("¿qué estás haciendo?"): una línea de texto plano. */
export function cleanStatus(raw: string): { ok: true; status: string | null } | { ok: false; error: string } {
  const t = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (t === '') return { ok: true, status: null };
  if (t.length > STATUS_MAX) return { ok: false, error: `El estado tiene como máximo ${STATUS_MAX} caracteres.` };
  if (/[\u0000-\u001f\u007f]/.test(t)) return { ok: false, error: 'El estado tiene caracteres no permitidos.' };
  const bad = unsafeText(t);
  if (bad) return { ok: false, error: `El estado no es válido: ${bad.charAt(0).toLowerCase()}${bad.slice(1)}` };
  if (hasLink(t)) return { ok: false, error: 'No se permiten enlaces, direcciones web ni invitaciones (normas del perfil).' };
  return { ok: true, status: t };
}

/** Pases VIP de la tienda (precio en plata del casino, por una cantidad de días). */
export interface VipPrice { level: number; price: number; days: number }
