export const money = (n: number) => '$' + Math.trunc(n).toLocaleString('es-AR');
export const mult = (m100: number) => (m100 / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'x';
export const pct = (bps: number) => (bps / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
export const ratioPct = (r: number | null) => (r === null ? '—' : (r * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%');

export function time(ms: number) {
  const d = new Date(ms);
  return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
export function dateTime(ms: number) {
  const d = new Date(ms);
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' + time(ms);
}

export const GAME_NAMES: Record<string, string> = {
  ruleta: 'Ruleta', blackjack: 'Blackjack', poker: 'Póker', baccarat: 'Baccarat', dados: 'Dados',
  plinko: 'Plinko', tragamonedas: 'Tragamonedas', huerta: 'Huerta', boveda: 'Bóveda', pollito: 'Pollito', cascada: 'Cascada', rodillos: 'Rodillos', minas: 'Minas', crash: 'Crash',
};

/** Convierte lo que escribe el usuario ("12.500", "12500") en entero; NaN si no es válido. */
export function parseAmount(s: string): number {
  const clean = s.replace(/[.\s$]/g, '');
  if (!/^\d{1,12}$/.test(clean)) return NaN;
  return Number(clean);
}
