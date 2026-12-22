/**
 * Patrocinios: negocios y personajes de VW-RP que acompañan al casino. Los carga el staff.
 * Lo usan el servidor (valida) y el navegador (muestra el formulario con los mismos límites).
 */
import { unsafeText } from './profile.js';

export const SPONSOR_NAME_MAX = 40;
export const SPONSOR_TAGLINE_MAX = 90;
export const SPONSOR_BODY_MAX = 3000;
export const SPONSOR_LOCATION_MAX = 80;
export const SPONSOR_IMAGES_MAX = 12;
export const SPONSORS_MAX = 60;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX = 40;
export const SPONSOR_LINK_MAX = 300;
export const SPONSOR_LINK_TEXT_MAX = 160;
/** Secciones de la página: título, texto e imagen, alternando de lado. */
export const SPONSOR_SECTIONS_MAX = 8;
export const SPONSOR_SECTION_TITLE_MAX = 80;
export const SPONSOR_SECTION_BODY_MAX = 3000; // igual que el texto viejo, que pasó a ser una sección

export interface SponsorSummary { slug: string; name: string; tagline: string | null; logoUrl: string | null }
export interface SponsorSection { id: number; title: string | null; body: string | null; imageUrl: string | null }
export interface SponsorPage extends SponsorSummary { body: string | null; location: string | null; link: string | null; linkText: string | null; images: string[]; sections: SponsorSection[] }
export interface SponsorAdmin extends SponsorPage {
  id: number;
  visible: boolean;
  position: number;
  imageIds: string[];
  updatedAt: number;
}

/** "Taller Los Hermanos" -> "taller-los-hermanos" */
export function slugify(name: string): string {
  return name
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

/** Limpia un texto del staff: sin caracteres invisibles ni etiquetas; espacios prolijos. null si queda vacío. */
export function cleanSponsorText(raw: unknown, max: number, multiline = false): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'Texto inválido.' };
  let t = raw.replace(/\r\n?/g, '\n');
  t = multiline ? t.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() : t.replace(/\s+/g, ' ').trim();
  if (!t) return { ok: true, value: null };
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(t)) return { ok: false, error: 'Tiene caracteres de control que no se permiten.' };
  if (t.length > max) return { ok: false, error: `Máximo ${max} caracteres.` };
  const bad = unsafeText(t);
  if (bad) return { ok: false, error: bad };
  return { ok: true, value: t };
}

/**
 * Valida el link de un patrocinio. Solo https:// a un dominio común (nada de javascript:, data:, http:,
 * usuario:clave@ ni direcciones IP o locales). Devuelve la dirección normalizada, o null si viene vacío.
 */
export function cleanSponsorLink(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'Link inválido.' };
  const t = raw.trim();
  if (!t) return { ok: true, value: null };
  if (t.length > SPONSOR_LINK_MAX) return { ok: false, error: `Máximo ${SPONSOR_LINK_MAX} caracteres.` };
  if (/[\s\u0000-\u001f\u007f]/.test(t)) return { ok: false, error: 'No puede tener espacios ni caracteres invisibles.' };
  let u: URL;
  try { u = new URL(t); } catch { return { ok: false, error: 'No es una dirección válida. Tiene que empezar con https://' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'Tiene que empezar con https://' };
  if (u.username || u.password) return { ok: false, error: 'No puede llevar usuario ni contraseña.' };
  const host = u.hostname.toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(host) || host.endsWith('.local') || host.endsWith('.localhost')) {
    return { ok: false, error: 'Tiene que ser un dominio de internet (por ejemplo https://www.ejemplo.com).' };
  }
  if (u.href.length > SPONSOR_LINK_MAX) return { ok: false, error: `Máximo ${SPONSOR_LINK_MAX} caracteres.` };
  return { ok: true, value: u.href };
}
