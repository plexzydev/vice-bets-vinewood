import { useEffect } from 'react';
import { api } from './api';
import { createStore, useStore, type GameEntry } from './store';

/** Secciones del casino. Un juego puede estar en más de una. */
export interface Group { id: string; name: string; short: string; icon: string; test: (g: GameEntry) => boolean }

const SLOTS = new Set(['tragamonedas', 'huerta', 'boveda']);
export const GROUPS: Group[] = [
  { id: 'originales', name: 'Originales de Vices', short: 'Originales', icon: 'star', test: (g) => (g.category === 'originales' && !SLOTS.has(g.id)) || g.id === 'dados' },
  { id: 'tragamonedas', name: 'Tragamonedas', short: 'Tragamonedas', icon: 'tragamonedas', test: (g) => SLOTS.has(g.id) },
  { id: 'mesa', name: 'Juegos de mesa', short: 'Mesa', icon: 'blackjack', test: (g) => g.category === 'mesa' || g.category === 'cartas' },
  { id: 'vip', name: 'Exclusivos VIP', short: 'VIP', icon: 'lock', test: (g) => (g.minVip ?? 0) > 0 },
];
export const groupById = (id: string) => GROUPS.find((g) => g.id === id);

/** Texto para buscar: minúsculas y sin tildes. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function matchGame(g: GameEntry, q: string): boolean {
  const t = fold(q.trim());
  if (!t) return true;
  const groups = GROUPS.filter((x) => x.test(g)).map((x) => x.name).join(' ');
  const extra = g.category === 'cartas' ? 'cartas naipes' : g.category === 'mesa' ? 'mesa' : '';
  return fold(`${g.name} ${g.tagline} ${groups} ${extra} ${(g.minVip ?? 0) > 0 ? 'vip' : ''}`).includes(t);
}

/** Cuántos jugadores hay en cada juego (últimos 15 minutos). Una sola consulta compartida por toda la página. */
export const activity = createStore<{ games: Record<string, number>; total: number; loaded: boolean }>({ games: {}, total: 0, loaded: false });
let users = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const load = () => api<{ games: Record<string, number>; total: number }>('/api/games/activity').then((r) => activity.set({ games: r.games, total: r.total, loaded: true })).catch(() => null);

export function useActivity() {
  useEffect(() => {
    if (users++ === 0) {
      load();
      timer = setInterval(load, 30_000);
    }
    return () => {
      if (--users === 0 && timer) { clearInterval(timer); timer = null; }
    };
  }, []);
  return useStore(activity);
}

/** Orden "popular": más jugando primero; a igualdad, el orden del catálogo. */
export function byPopular(games: GameEntry[], counts: Record<string, number>) {
  return games.map((g, i) => ({ g, i })).sort((a, b) => (counts[b.g.id] ?? 0) - (counts[a.g.id] ?? 0) || a.i - b.i).map((x) => x.g);
}

/** Buscador global (lupa del encabezado, Ctrl + K o la barra de búsqueda de las portadas). */
export const searchUi = createStore<{ open: boolean; q: string }>({ open: false, q: '' });
export const openSearch = (q = '') => searchUi.set({ open: true, q });
