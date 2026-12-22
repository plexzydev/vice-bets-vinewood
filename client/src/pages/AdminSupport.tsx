import { useEffect, useState } from 'react';
import { api, post } from '../lib/api';
import { GAME_NAMES, dateTime, money } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { refreshSupportBadge } from '../lib/support';
import { Icon } from '../components/Icon';
import { showError } from '../games/shell';
import { ReplyBox, StatusPill, Thread } from './Support';
import { SUPPORT_CATEGORIES, type StaffTicket, type StaffTicketSummary, type SupportStatus } from '../../../shared/support';

type Filter = SupportStatus | 'todos';
const FILTERS: [Filter, string][] = [['abierto', 'Esperando respuesta'], ['respondido', 'Respondidas'], ['cerrado', 'Cerradas'], ['todos', 'Todas']];

function StaffTicketView({ id, onChanged }: { id: number; onChanged: () => void }) {
  const [t, setT] = useState<StaffTicket | null>(null);
  const [busy, setBusy] = useState(false);
  const [internal, setInternal] = useState(false);
  useEffect(() => {
    setT(null);
    api<{ ticket: StaffTicket }>(`/api/admin/support/${id}`).then((r) => { setT(r.ticket); refreshSupportBadge(); onChanged(); }).catch(showError);
  }, [id]);
  if (!t) return <div className="skeleton" style={{ height: 420 }} />;

  async function reply(text: string) {
    setBusy(true);
    try {
      setT((await post<{ ticket: StaffTicket }>(`/api/admin/support/${id}/messages`, { body: text, internal })).ticket);
      setInternal(false);
      onChanged();
      refreshSupportBadge();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function setStatus(status: 'cerrado' | 'abierto') {
    setBusy(true);
    try {
      setT((await post<{ ticket: StaffTicket }>(`/api/admin/support/${id}/status`, { status })).ticket);
      onChanged();
      refreshSupportBadge();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card sup-card">
      <div className="card-head sup-ticket-head">
        <div>
          <div className="row-gap" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="faint">#{t.id}</span>
            <StatusPill status={t.status} />
            <span className="faint" style={{ fontSize: 12.5 }}>{SUPPORT_CATEGORIES[t.category]} · abierta {dateTime(t.createdAt)}</span>
          </div>
          <h2>{t.subject}</h2>
        </div>
        {t.status === 'cerrado'
          ? <button className="btn btn-sm" disabled={busy} onClick={() => setStatus('abierto')}>Reabrir</button>
          : <button className="btn btn-sm" disabled={busy} onClick={() => { if (confirm('¿Cerrar la consulta? El jugador ya no va a poder contestar en esta.')) setStatus('cerrado'); }}>Cerrar consulta</button>}
      </div>
      <div className="sup-staff-info">
        <div><span className="label">Jugador</span><Link to={`/jugador/${t.user.id}`}><b>{t.user.displayName}</b></Link> <span className="faint">@{t.user.username}</span></div>
        <div><span className="label">Saldo en el casino</span><b>{money(t.balance)}</b></div>
        {t.bet && (
          <div>
            <span className="label">Apuesta #{t.bet.id}</span>
            <b>{GAME_NAMES[t.bet.game as keyof typeof GAME_NAMES] ?? t.bet.game}</b>
            <span className="faint"> · apostó {money(t.bet.amount)} · cobró {money(t.bet.payout)} · {t.bet.status === 'open' ? 'en juego' : 'terminada'} · {dateTime(t.bet.createdAt)}</span>
          </div>
        )}
        {t.betId && !t.bet && <div><span className="label">Apuesta</span><span className="faint">#{t.betId} (ya no existe)</span></div>}
      </div>
      <div className="sup-ticket-body">
        <Thread messages={t.messages} staffView />
        <ReplyBox
          busy={busy}
          onSend={reply}
          placeholder={internal ? 'Nota para el staff (el jugador no la ve)…' : 'Respuesta para el jugador. Firma como "Equipo de Vices Bets".'}
          extra={
            <label className="sup-internal-toggle">
              <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Nota interna
            </label>
          }
        />
        {t.status === 'cerrado' && !internal && <p className="sup-hint">La consulta está cerrada: para contestarle al jugador, reabrila. Las notas internas sí se pueden agregar.</p>}
      </div>
    </div>
  );
}

/** Soporte en Administración: /admin/soporte y /admin/soporte/:id */
export default function AdminSupport({ path }: { path: string }) {
  const sub = path.slice('/admin/soporte'.length).replace(/^\//, '');
  const openId = /^[1-9][0-9]{0,9}$/.test(sub) ? Number(sub) : null;
  const [filter, setFilter] = useState<Filter>('abierto');
  const [q, setQ] = useState('');
  const [list, setList] = useState<StaffTicketSummary[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<SupportStatus, number>>>({});

  const load = () => {
    const params = new URLSearchParams({ status: filter });
    if (q.trim()) params.set('q', q.trim());
    api<{ tickets: StaffTicketSummary[]; counts: Partial<Record<SupportStatus, number>> }>(`/api/admin/support?${params}`)
      .then((r) => { setList(r.tickets); setCounts(r.counts); }).catch(showError);
  };
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [filter, q]);

  return (
    <div className="sup-admin">
      <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 22 }}>Soporte</h1>
          <p className="muted" style={{ fontSize: 13 }}>Las respuestas le llegan al jugador firmadas como "Equipo de Vices Bets". Las notas internas solo las ve el staff.</p>
        </div>
        <Link to="/admin" className="btn btn-sm btn-ghost"><Icon name="back" size={15} /> Administración</Link>
      </div>
      <div className="sup-admin-grid">
        <div className="card sup-card sup-admin-list">
          <div className="sup-filters">
            {FILTERS.map(([f, label]) => (
              <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {label}{f !== 'todos' && counts[f] ? <span className="sup-count">{counts[f]}</span> : null}
              </button>
            ))}
          </div>
          <div style={{ padding: '0 12px 10px' }}>
            <input className="input" value={q} maxLength={40} placeholder="Buscar por #, jugador o asunto" onChange={(e) => setQ(e.target.value)} />
          </div>
          {!list ? <div className="skeleton" style={{ height: 200, margin: 12 }} /> : list.length === 0 ? (
            <div className="empty">{filter === 'abierto' && !q ? 'No hay consultas esperando respuesta.' : 'No hay consultas.'}</div>
          ) : (
            <ul className="sup-list">
              {list.map((t) => (
                <li key={t.id}>
                  <Link to={`/admin/soporte/${t.id}`} className={`${t.unread ? 'unread' : ''} ${openId === t.id ? 'current' : ''}`}>
                    <span className="sup-list-main">
                      <b>{t.unread && <i className="sup-dot" aria-label="Mensaje nuevo" />}{t.subject}</b>
                      <span className="faint">#{t.id} · {t.user.displayName} · {SUPPORT_CATEGORIES[t.category]} · {dateTime(t.updatedAt)}</span>
                    </span>
                    <StatusPill status={t.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="sup-admin-detail">
          {openId ? <StaffTicketView key={openId} id={openId} onChanged={load} /> : (
            <div className="card sup-card empty">Elegí una consulta de la lista para leerla y contestarla.</div>
          )}
          {openId && <button className="btn btn-sm btn-ghost sup-back-mobile" onClick={() => navigate('/admin/soporte')}><Icon name="back" size={15} /> Volver a la lista</button>}
        </div>
      </div>
    </div>
  );
}
