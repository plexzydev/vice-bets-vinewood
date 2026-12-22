import { useEffect } from 'react';
import { api } from './api';
import { createStore, session, useStore } from './store';

/** Avisos de soporte: respuestas sin leer del jugador y, para el staff, consultas esperando respuesta. */
export const supportBadge = createStore<{ mine: number; staff: number | null }>({ mine: 0, staff: null });

let inflight = false;
export async function refreshSupportBadge() {
  if (!session.get().user || inflight) return;
  inflight = true;
  try {
    supportBadge.set(await api<{ mine: number; staff: number | null }>('/api/support/unread'));
  } catch {
    /* sin aviso: no es importante */
  } finally {
    inflight = false;
  }
}

/** Revisa cada 90 segundos, al volver a la pestaña y al cambiar de página. */
export function useSupportBadge(path: string) {
  const { user } = useStore(session);
  useEffect(() => {
    if (!user) { supportBadge.set({ mine: 0, staff: null }); return; }
    refreshSupportBadge();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') refreshSupportBadge(); }, 90_000);
    const onVis = () => { if (document.visibilityState === 'visible') refreshSupportBadge(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [user?.id]);
  useEffect(() => { if (user) refreshSupportBadge(); }, [path]);
  return useStore(supportBadge);
}
