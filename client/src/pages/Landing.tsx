import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { HeroCards } from '../three/scenes/heroCards';

/** Portada: a un lado la mesa con cartas y fichas, al otro la bienvenida y el botón para ingresar. */
export function Landing() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [href, setHref] = useState('/ingresar');

  useEffect(() => {
    // Con VW-RP configurado, el botón va directo al panel de VW-RP.
    api<{ mode: string }>('/api/auth/mode').then((m) => m.mode === 'oauth' && setHref('/api/auth/oauth/start')).catch(() => {});
    let alive = true;
    let hc: HeroCards | null = null;
    if (sceneRef.current) {
      HeroCards.create(sceneRef.current).then((h) => {
        if (!alive) { h.dispose(); return; }
        hc = h;
        setReady(true);
      }).catch(() => {});
    }
    return () => { alive = false; hc?.dispose(); };
  }, []);

  return (
    <div className="ld">
      <div className="ld-pic">
        <div ref={sceneRef} className={`ld-scene ${ready ? 'on' : ''}`} aria-hidden="true" />
        <div className="ld-pic-shade" aria-hidden="true" />
      </div>

      <main className="ld-side">
        <img className="ld-mark" src="/assets/textures/logo_spade.png" alt="" aria-hidden="true" />
        <div className="ld-box">
          <img className="ld-logo" src="/assets/textures/logo_wordmark.png" alt="Vices Bets" />
          <h1>Bienvenido al casino oficial de Vinewood</h1>
          <a href={href} className="ld-enter">Ingresar</a>
        </div>
      </main>

      <div className="ld-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    </div>
  );
}
