import { useSyncExternalStore } from 'react';
import { api, setCsrf, setDataHandler, setUnauthorizedHandler } from './api';
import type { GameId } from '../../../shared/catalog';

/** Mini almacén reactivo (sin dependencias). */
export function createStore<T>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(next: Partial<T> | ((s: T) => Partial<T>)) {
      const patch = typeof next === 'function' ? (next as (s: T) => Partial<T>)(state) : next;
      state = { ...state, ...patch };
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export function useStore<T>(store: ReturnType<typeof createStore<T>>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

// ---------- Sesión ----------
export interface UserProfile { tag: string | null; accent: string; accent2: string | null; emblem: string; frame: string; avatarUrl: string | null; bannerUrl: string | null; status: string | null; vip: number }
export interface User { id: number; username: string; displayName: string; role: 'player' | 'admin'; owner?: boolean; profile?: UserProfile }
/** balance: saldo normal (se puede retirar). bonus: saldo de bono, solo para apostar; las apuestas lo usan primero. */
export const session = createStore<{ user: User | null; balance: number; bonus: number; loaded: boolean }>({ user: null, balance: 0, bonus: 0, loaded: false });

export async function refreshSession() {
  try {
    const me = await api<{ user: User | null; balance?: number; bonus?: number; csrf?: string }>('/api/me');
    setCsrf(me.csrf ?? '');
    session.set({ user: me.user, balance: me.balance ?? 0, bonus: me.bonus ?? 0, loaded: true });
  } catch {
    session.set({ loaded: true });
  }
}

setUnauthorizedHandler(() => {
  setCsrf('');
  session.set({ user: null, balance: 0, bonus: 0 });
});

// Las respuestas que traen el saldo traen también el bono (el bono solo baja al apostar: se actualiza enseguida).
setDataHandler((d) => {
  if (typeof d.bonus === 'number' && typeof d.balance === 'number' && d.bonus !== session.get().bonus) session.set({ bonus: d.bonus });
});

/** Lo que se puede apostar: saldo normal más bono. */
export const playable = () => session.get().balance + session.get().bonus;

export function setBalance(balance: number | undefined | null) {
  if (typeof balance === 'number') session.set({ balance });
}

// ---------- Catálogo de juegos ----------
export interface GameEntry {
  id: GameId;
  name: string;
  tagline: string;
  category: string;
  scene: '3d' | '2d';
  enabled: boolean;
  /** Nivel VIP mínimo para jugarlo (0 = todos). */
  minVip?: number;
  rtpBps: number;
  minBet: number;
  maxBet: number;
  maxPayout: number;
  paytable: any;
}
export const catalog = createStore<{ games: GameEntry[]; loaded: boolean }>({ games: [], loaded: false });

export async function refreshCatalog() {
  try {
    const r = await api<{ games: GameEntry[]; }>('/api/games');
    catalog.set({ games: r.games, loaded: true });
  } catch {
    catalog.set({ loaded: true });
  }
}

// ---------- Archivos 3D disponibles ----------
export const assets = createStore<{ models: string[]; sdModels: string[]; thumbs: string[]; manifest: any; loaded: boolean }>({ models: [], sdModels: [], thumbs: [], manifest: null, loaded: false });
let assetsPromise: Promise<void> | null = null;
export function loadAssetsInfo(): Promise<void> {
  assetsPromise ??= api<{ models: string[]; sdModels?: string[]; thumbs: string[]; manifest: any }>('/api/assets')
    .then((r) => assets.set({ ...r, sdModels: r.sdModels ?? [], loaded: true }))
    .catch(() => assets.set({ loaded: true }));
  return assetsPromise;
}

// ---------- Avisos ----------
export interface Toast { id: number; kind: 'info' | 'error' | 'win'; text: string }
export const toasts = createStore<{ list: Toast[] }>({ list: [] });
let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId;
  toasts.set((s) => ({ list: [...s.list.slice(-3), { id, kind, text }] }));
  setTimeout(() => toasts.set((s) => ({ list: s.list.filter((t) => t.id !== id) })), kind === 'error' ? 5000 : 3200);
}
