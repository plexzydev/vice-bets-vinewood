/**
 * Soporte: consultas de los jugadores y respuestas del staff.
 * Lo usan el servidor (valida) y el navegador (muestra los mismos límites y nombres).
 */
import { cleanSponsorText } from './sponsors.js';

export const SUPPORT_CATEGORIES = {
  billetera: 'Depósitos y retiros',
  apuesta: 'Una apuesta o un juego',
  cuenta: 'Mi cuenta o mi perfil',
  vip: 'Tienda VIP',
  reporte: 'Reportar un error o a un jugador',
  otro: 'Otra cosa',
} as const;
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;
export const SUPPORT_CATEGORY_IDS = Object.keys(SUPPORT_CATEGORIES) as SupportCategory[];

/** abierto: espera respuesta del staff · respondido: el staff contestó · cerrado: terminado */
export type SupportStatus = 'abierto' | 'respondido' | 'cerrado';
export const SUPPORT_STATUS_NAMES: Record<SupportStatus, string> = { abierto: 'Esperando respuesta', respondido: 'Respondida', cerrado: 'Cerrada' };

export const SUPPORT_SUBJECT_MIN = 4;
export const SUPPORT_SUBJECT_MAX = 80;
export const SUPPORT_BODY_MIN = 10;
export const SUPPORT_BODY_MAX = 2000;
/** Consultas sin cerrar que puede tener un jugador a la vez. */
export const SUPPORT_OPEN_MAX = 3;
/** Mensajes por consulta (entre las dos partes). */
export const SUPPORT_MESSAGES_MAX = 60;

export interface SupportTicketSummary {
  id: number;
  category: SupportCategory;
  subject: string;
  status: SupportStatus;
  betId: number | null;
  createdAt: number;
  updatedAt: number;
  /** Hay una respuesta que el jugador todavía no vio (o, para el staff, un mensaje nuevo del jugador). */
  unread: boolean;
}
export interface SupportMessage {
  id: number;
  fromStaff: boolean;
  /** Nota interna del staff: el jugador no la ve nunca. */
  internal: boolean;
  /** Para el jugador, el staff firma siempre como "Equipo de Vices Bets". */
  author: string;
  body: string;
  createdAt: number;
}
export interface SupportTicket extends SupportTicketSummary { messages: SupportMessage[] }
export interface SupportBetRef { id: number; game: string; amount: number; payout: number; status: string; createdAt: number }
export interface StaffTicketSummary extends SupportTicketSummary { user: { id: number; username: string; displayName: string } }
export interface StaffTicket extends StaffTicketSummary { messages: SupportMessage[]; bet: SupportBetRef | null; balance: number }

export function isSupportCategory(x: unknown): x is SupportCategory {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(SUPPORT_CATEGORIES, x);
}

/** Asunto: una línea, sin etiquetas ni invisibles. */
export function cleanSubject(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const r = cleanSponsorText(raw, SUPPORT_SUBJECT_MAX);
  if (!r.ok) return r;
  if (!r.value || r.value.length < SUPPORT_SUBJECT_MIN) return { ok: false, error: `Poné un asunto de al menos ${SUPPORT_SUBJECT_MIN} caracteres.` };
  return { ok: true, value: r.value };
}

/** Mensaje: varias líneas, sin etiquetas ni invisibles. */
export function cleanSupportBody(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const r = cleanSponsorText(raw, SUPPORT_BODY_MAX, true);
  if (!r.ok) return r;
  if (!r.value || r.value.length < SUPPORT_BODY_MIN) return { ok: false, error: `Contanos un poco más (al menos ${SUPPORT_BODY_MIN} caracteres).` };
  return { ok: true, value: r.value };
}
