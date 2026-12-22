import { useEffect, useState, type FormEvent } from 'react';
import { api, post, ApiError } from '../lib/api';
import { navigate, useLocation, Link, safeReturn } from '../lib/router';
import { refreshSession } from '../lib/store';

export function Login() {
  const { search } = useLocation();
  const [mode, setMode] = useState<{ mode: 'password' | 'oauth'; dev: boolean } | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [characters, setCharacters] = useState<{ id: string; name: string }[] | null>(null);
  const [characterId, setCharacterId] = useState('');
  const ERRORS: Record<string, string> = {
    cancelado: 'Cancelaste el ingreso en VW-RP.',
    suspendida: 'Esta cuenta está suspendida en el casino.',
    sin_personajes: 'Tu cuenta de VW-RP no tiene personajes. Creá uno en el panel y volvé a ingresar.',
    vwrp: 'VW-RP no respondió. Probá de nuevo en un rato.',
    oauth: 'El ingreso venció o no es válido. Probá de nuevo.',
  };
  const [error, setError] = useState(() => { const e = search.get('error'); return e ? ERRORS[e] ?? ERRORS.oauth : ''; });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/api/auth/mode').then(setMode).catch(() => setMode({ mode: 'password', dev: false }));
  }, []);

  const back = () => {
    const v = search.get('volver');
    navigate(safeReturn(v) ?? '/lobby', true);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/api/auth/login', { username: username.trim(), password, ...(characterId ? { characterId } : {}) });
      await refreshSession();
      back();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'elegir_personaje') {
        setCharacters(err.data.characters);
        setCharacterId(err.data.characters[0]?.id ?? '');
      } else setError(err instanceof ApiError ? err.message : 'No se pudo ingresar.');
    } finally {
      setBusy(false);
    }
  }

  const volver = search.get('volver');
  const startUrl = '/api/auth/oauth/start';

  return (
    <div className="login-split">
      <aside className="login-art photo" aria-hidden="true">
        <img className="photo-green" src="/img/jackpot.webp" alt="" />
        <div className="login-art-text">
          <img src="/assets/textures/logo_wordmark.png" alt="" />
          <p>El casino de Los Santos, con el dinero de tu personaje.</p>
        </div>
      </aside>
      <main className="login-main">
        <div className="login-box">
          <Link to="/" className="login-back">← Volver</Link>
          <img className="login-logo" src="/assets/textures/logo_wordmark.png" alt="Vices Bets" />
          <h1>Ingresar</h1>
          <p className="muted">Usás tu cuenta de VW-RP. No creás otra cuenta y tu contraseña nunca pasa por el casino.</p>

          {error && <div className="notice" role="alert" style={{ color: 'var(--loss)' }}>{error}</div>}

          {mode?.mode === 'oauth' ? (
            <>
              <a className="btn btn-gold btn-lg btn-block vw-btn" href={startUrl} onClick={() => { if (volver) sessionStorage.setItem('vb_volver', volver); }}>
                <img src="/assets/textures/logo_spade.png" alt="" /> Continuar con VW-RP
              </a>
              <ol className="login-steps">
                <li>Te llevamos al panel de VW-RP.</li>
                <li>Revisás qué datos pide el casino (usuario y personajes) y aceptás.</li>
                <li>Volvés acá con la sesión iniciada.</li>
              </ol>
            </>
          ) : (
            <form className="stack" onSubmit={submit}>
              {mode?.dev && <div className="badge gold" style={{ justifySelf: 'start', width: 'fit-content' }}>Modo de prueba</div>}
              <div className="field">
                <label htmlFor="u">Usuario</label>
                <input id="u" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={40} required autoFocus />
              </div>
              <div className="field">
                <label htmlFor="p">Contraseña</label>
                <input id="p" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} required />
              </div>
              {characters && (
                <div className="field">
                  <label htmlFor="c">Personaje</label>
                  <select id="c" className="select" value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                    {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
              <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
              {mode?.dev && (
                <p className="faint" style={{ fontSize: 12 }}>
                  Cuentas de prueba locales (<b>demo</b> y <b>admin</b>): las contraseñas se muestran en la consola la primera vez que corrés <code>npm run dev</code>. Para ingresar con VW-RP de verdad, configurá <code>VWRP_PROVIDER=http</code> (ver README).
                </p>
              )}
            </form>
          )}
          <p className="faint login-legal">Al ingresar aceptás los <Link to="/legal/terminos">Términos OOC</Link> y los <Link to="/legal/terminos-ic">Términos IC</Link>. Se juega con dinero del juego, nunca con dinero real.</p>
        </div>
      </main>
    </div>
  );
}
