import { useEffect } from 'react';
import { api } from './api';
import { createStore, useStore } from './store';
import type { SponsorSummary } from '../../../shared/sponsors';

/** Lista pública de patrocinios (para el menú y la página). Se pide una vez y se puede recargar desde Administración. */
export const sponsors = createStore<{ list: SponsorSummary[]; loaded: boolean; loading: boolean }>({ list: [], loaded: false, loading: false });

export async function loadSponsors(force = false) {
  const s = sponsors.get();
  if (s.loading || (s.loaded && !force)) return;
  sponsors.set({ ...s, loading: true });
  try {
    const r = await api<{ sponsors: SponsorSummary[] }>('/api/sponsors');
    sponsors.set({ list: r.sponsors, loaded: true, loading: false });
  } catch {
    sponsors.set({ ...sponsors.get(), loaded: true, loading: false });
  }
}

export function useSponsors() {
  const s = useStore(sponsors);
  useEffect(() => { loadSponsors(); }, []);
  return s;
}
