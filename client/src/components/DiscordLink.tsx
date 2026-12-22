import { useEffect, useRef, useState } from 'react';
import { api, post } from '../lib/api';
import { refreshSession, toast } from '../lib/store';
import { money } from '../lib/format';
import { Icon } from './Icon';
import { showError } from '../games/shell';

interface LinkState {
  enabled: boolean;
  invite: string | null;
  linked: { name: string | null; at: number; notify: boolean } | null;
  bonus: { amount: number; claimed: boolean; claimedAt: number | null; minAgeDays: number };
}

/** Tarjeta del perfil para vincular la cuenta de Discord (y cobrar el bono de bienvenida). */
export function DiscordLink() {
  const [st, setSt] = useState<LinkState | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const wasLinked = useRef(false);

  const load = () => api<LinkState>('/api/discord/link').then((r) => {
    setSt(r);
    // Recién vinculado desde Discord: se cierra el código y se trae el bono al saldo.
    if (r.linked && !wasLinked.current && code) {
      setCode(null);
      refreshSession();
      toast(`Discord vinculado${r.linked.name ? ` con ${r.linked.name}` : ''}.`, 'win');
    }
    wasLinked.current = !!r.linked;
  }).catch(() => undefined);

  useEffect(() => { load(); }, []);

  // Mientras hay un código a la vista, se revisa cada 4 s si ya se usó.
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => {
      if (Date.now() > code.expiresAt) { setCode(null); return; }
      tick((n) => n + 1);
      load();
    }, 4000);
    return () => clearInterval(t);
  }, [code]);

  if (!st || !st.enabled) return null;

  async function generate() {
    setBusy(true);
    try {
      setCode(await post<{ code: string; expiresAt: number }>('/api/discord/link-code'));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    if (!confirm('¿Desvincular tu cuenta de Discord? Se cierra tu canal personal, dejás de recibir avisos y perdés el rol VIP. El bono que ya cobraste no se pierde, pero no se vuelve a dar.')) return;
    setBusy(true);
    try {
      await post('/api/discord/unlink');
      await load();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  const mins = code ? Math.max(0, Math.ceil((code.expiresAt - Date.now()) / 60_000)) : 0;

  return (
    <section className="card dl-card">
      <div className="card-head"><h2><Icon name="link" size={16} /> Discord</h2></div>
      <div className="card-pad stack">
        {st.linked ? (
          <>
            <p className="dl-ok"><Icon name="check" size={15} /> Vinculado{st.linked.name ? <> con <b>{st.linked.name}</b></> : null}</p>
            <p className="faint">En el Discord tenés un canal personal que solo ven vos y el staff. Ahí consultás tu saldo, tus jugadas y tus retiros, te avisamos cuando se acredita un depósito, se paga un retiro o el staff te responde, y podés hablar con el staff.</p>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={unlink}>Desvincular</button>
          </>
        ) : (
          <>
            {!st.bonus.claimed && (
              <div className="dl-bonus">
                <b className="num">{money(st.bonus.amount)}</b>
                <span>de bono para apostar al vincular tu Discord</span>
              </div>
            )}
            <p className="faint">
              Vinculá tu cuenta y te creamos un canal personal en el Discord: ahí consultás tu saldo, recibís los avisos de tus depósitos, retiros y consultas, y te atiende el staff.
              {!st.bonus.claimed && ` El bono no se retira: se usa primero en tus apuestas y todo lo que ganes va a tu saldo. Es uno por cuenta de VW-RP y la cuenta de Discord tiene que tener ${st.bonus.minAgeDays} días o más.`}
            </p>
            {code ? (
              <div className="dl-code">
                <span className="eyebrow">Tu código</span>
                <b className="num">{code.code}</b>
                <p>En el Discord de Vices Bets escribí <code>/vincular {code.code}</code>. Vence en {mins} min.</p>
                {st.invite && <a className="btn btn-sm" href={st.invite} target="_blank" rel="noopener noreferrer">Abrir el Discord</a>}
              </div>
            ) : (
              <button className="btn btn-primary btn-block" disabled={busy} onClick={generate}>{busy ? 'Generando…' : 'Vincular Discord'}</button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
