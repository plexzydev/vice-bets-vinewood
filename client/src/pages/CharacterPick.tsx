import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { navigate, safeReturn } from '../lib/router';
import { refreshSession } from '../lib/store';
import { money } from '../lib/format';

interface Pj { id: string; name: string; balance: number }

/** Elegir con qué personaje jugar. Cada personaje tiene su propia billetera en el casino. */
export function CharacterPick() {
  const [list, setList] = useState<Pj[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<{ characters: Pj[]; current: string | null }>('/api/auth/characters')
      .then((r) => { setList(r.characters); setCurrent(r.current); })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) navigate('/ingresar?error=oauth', true);
        else setError('No se pudieron cargar tus personajes. Probá de nuevo.');
      });
  }, []);

  async function choose(id: string) {
    setBusy(id);
    setError('');
    try {
      await api('/api/auth/character', { method: 'POST', body: { characterId: id } });
      await refreshSession();
      const v = sessionStorage.getItem('vb_volver');
      sessionStorage.removeItem('vb_volver');
      navigate(safeReturn(v) ?? '/lobby', true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo elegir el personaje.');
      setBusy(null);
    }
  }

  return (
    <div className="tonal pick">
      <img className="pick-photo" src="/img/sala.webp" alt="" aria-hidden="true" />
      <div className="pick-box">
        <img src="/assets/textures/logo_wordmark.png" alt="Vices Bets" className="pick-logo" />
        <h1>Elegí tu personaje</h1>
        <p className="muted">Cada personaje tiene su propio saldo en el casino. Depositás y retirás con el que elijas.</p>
        {error && <div className="notice err">{error}</div>}
        {!list && !error && <div className="empty">Cargando…</div>}
        {list && (
          <div className="pick-list">
            {list.map((c) => (
              <button key={c.id} className="pick-item" aria-current={c.id === current ? 'true' : undefined} disabled={!!busy} onClick={() => choose(c.id)}>
                <span className="avatar">{c.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                <span className="pick-name">{c.name}{c.id === current && <small> · jugando ahora</small>}</span>
                <span className="pick-bal">{money(c.balance)}</span>
              </button>
            ))}
          </div>
        )}
        {current && <button className="btn btn-ghost" onClick={() => history.back()}>Volver</button>}
      </div>
    </div>
  );
}
