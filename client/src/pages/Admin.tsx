import { Link } from '../lib/router';
import { FLEECA_URL } from '../../../shared/withdrawals';
import { useEffect, useState } from 'react';
import { api, post } from '../lib/api';
import { GAME_NAMES, dateTime, money, parseAmount, ratioPct } from '../lib/format';
import { refreshCatalog, session, toast, useStore } from '../lib/store';
import { showError } from '../games/shell';
import { navigate } from '../lib/router';
import type { GameId } from '../../../shared/catalog';
import { VIP_LEVELS, vipName } from '../../../shared/profile';
import AdminSponsors from './AdminSponsors';

interface AdminGame {
  game: GameId; name: string; enabled: boolean; minVip: number; minBet: number; maxBet: number; maxPayout: number;
  stats: { bets: number; wagered: number; paid: number; profit: number; observedRtp: number | null; winRate: number | null; bets24h: number; profit24h: number; openBets: number; openAmount: number };
}
interface Limits { maxBet: number; maxPayout: number }
interface AuditEntry { id: number; action: string; target: string; before: any; after: any; ip: string | null; at: number; actor: string }
interface Overview { users: number; balances: number; transfers: { kind: string; status: string; n: number; amount: number }[]; recentTransfers: { id: number; kind: string; amount: number; status: string; at: number; player: string }[] }

const FIELD_NAMES: Record<string, string> = { minVip: 'VIP mínimo', enabled: 'Activo', minBet: 'Mínima', maxBet: 'Máxima', maxPayout: 'Ganancia máx.' };
const fmtField = (k: string, v: any) => (k === 'minVip' ? (v ? vipName(v) : 'todos') : k === 'enabled' ? (v ? 'sí' : 'no') : money(v));

function diff(before: any, after: any): string {
  if (!before || !after) return '';
  return Object.keys(FIELD_NAMES).filter((k) => before[k] !== after[k]).map((k) => `${FIELD_NAMES[k]}: ${fmtField(k, before[k])} → ${fmtField(k, after[k])}`).join(' · ');
}

const patch = (game: string, body: object) => api(`/api/admin/games/${game}`, { method: 'PATCH', body });

function GameRow({ g, onSaved }: { g: AdminGame; onSaved: () => void }) {
  const [min, setMin] = useState(String(g.minBet));
  const [max, setMax] = useState(String(g.maxBet));
  const [cap, setCap] = useState(String(g.maxPayout));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setMin(String(g.minBet)); setMax(String(g.maxBet)); setCap(String(g.maxPayout));
  }, [g]);

  const dirty = parseAmount(min) !== g.minBet || parseAmount(max) !== g.maxBet || parseAmount(cap) !== g.maxPayout;

  async function save(body: object, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    try {
      await patch(g.game, body);
      toast(`${g.name}: cambios guardados.`, 'win');
      onSaved();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  function saveLimits() {
    const body: Record<string, number> = {};
    for (const [k, s, cur] of [['minBet', min, g.minBet], ['maxBet', max, g.maxBet], ['maxPayout', cap, g.maxPayout]] as const) {
      const n = parseAmount(s);
      if (!Number.isSafeInteger(n) || n < 1) return toast(`Revisá ${FIELD_NAMES[k]}.`, 'error');
      if (n !== cur) body[k] = n;
    }
    save(body);
  }

  const s = g.stats;
  return (
    <div className="admin-game">
      <div>
        <div className="name">{g.name}</div>
        <div className="obs">{s.bets.toLocaleString('es-AR')} apuestas · RTP real {ratioPct(s.observedRtp)} · ganan {ratioPct(s.winRate)}</div>
        <div className="obs">Resultado casa {money(s.profit)} · 24 h {money(s.profit24h)}{s.openBets ? ` · ${s.openBets} abiertas (${money(s.openAmount)})` : ''}</div>
      </div>
      <div className="field"><label>Mínima</label><input className="input" inputMode="numeric" value={min} disabled={busy} onChange={(e) => setMin(e.target.value)} /></div>
      <div className="field"><label>Máxima</label><input className="input" inputMode="numeric" value={max} disabled={busy} onChange={(e) => setMax(e.target.value)} /></div>
      <div className="field"><label title="Lo máximo que puede ganar un jugador en una jugada, además de su apuesta. No rechaza apuestas: recorta el premio.">Ganancia máx.</label><input className="input" inputMode="numeric" value={cap} disabled={busy} onChange={(e) => setCap(e.target.value)} /></div>
      <div className="field">
        <label>Acceso</label>
        <select className="select" value={g.minVip} disabled={busy} aria-label={`Quién puede jugar ${g.name}`}
          onChange={(e) => { const v = Number(e.target.value); save({ minVip: v }, v ? `¿Dejar ${g.name} solo para VIP ${vipName(v)} o más? Los demás no van a poder apostar.` : `¿Abrir ${g.name} a todos los jugadores?`); }}>
          <option value={0}>Todos</option>
          {VIP_LEVELS.slice(1).map((v) => <option key={v.level} value={v.level}>VIP {v.name}+</option>)}
        </select>
      </div>
      <div className="row" style={{ alignSelf: 'end', height: 34 }}>
        <button className="btn btn-sm" disabled={busy || !dirty} onClick={saveLimits}>Guardar</button>
        <button className="toggle" role="switch" aria-checked={g.enabled} aria-label={`${g.enabled ? 'Desactivar' : 'Activar'} ${g.name}`} disabled={busy}
          onClick={() => save({ enabled: !g.enabled }, g.enabled ? `¿Desactivar ${g.name}? Las partidas abiertas se pueden terminar, pero no se aceptan apuestas nuevas.` : undefined)} />
      </div>
    </div>
  );
}

interface StaffWithdrawal {
  id: number; amount: number; at: number; player: string; characterId: string; username: string; accountId: string; fleeca: string | null;
  review: boolean; approved: boolean; approver: string | null; paying: boolean; ticketId: number | null; test: boolean; concept: string;
}

function Copy({ value }: { value: string }) {
  return (
    <button className="btn btn-sm btn-ghost" onClick={() => navigator.clipboard.writeText(value).then(() => toast('Copiado.', 'info')).catch(() => toast('No se pudo copiar.', 'error'))}>Copiar</button>
  );
}

/** Retiros: el staff aprueba o rechaza. Aprobado, se muestran los datos para transferirlo desde Fleeca. */
function Withdrawals() {
  const [list, setList] = useState<StaffWithdrawal[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = () => api<{ withdrawals: StaffWithdrawal[] }>('/api/admin/withdrawals').then((r) => setList(r.withdrawals)).catch(showError);
  useEffect(() => { load(); }, []);

  async function act(w: StaffWithdrawal, what: 'approve' | 'paid' | 'reject') {
    let note: string | undefined;
    if (what === 'paid' && !w.test && !confirm(`¿Ya transferiste ${money(w.amount)} a ${w.player}? Al confirmar le avisamos que está pagado.`)) return;
    if (what === 'reject') {
      const r = prompt(`${w.approved ? 'Este retiro ya estaba aprobado: rechazalo solo si NO lo transferiste.\n\n' : ''}Motivo del rechazo (lo ve el jugador, opcional). El saldo le vuelve.`, '');
      if (r === null) return;
      note = r.trim().slice(0, 200) || undefined;
    }
    setBusy(w.id);
    try {
      const r = await post<{ state: string }>(`/api/admin/withdrawals/${w.id}/${what}`, note ? { note } : {});
      toast(r.state === 'completed' ? 'Retiro pagado.' : r.state === 'transfer' ? 'Aprobado. Transferilo con los datos de la lista.' : r.state === 'paying' ? 'Aprobado, pero VW-RP no contestó. Reintentá en un rato.' : 'Retiro rechazado: el saldo volvió al jugador.', 'info');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
      load();
    }
  }

  async function test() {
    if (!confirm('Se crean un depósito y cinco retiros de prueba a tu nombre, con sus avisos y consultas en Discord. No mueven dinero. ¿Seguir?')) return;
    try {
      await post('/api/admin/withdrawals/test', {});
      toast('Alertas de prueba enviadas. Mirá el canal del staff en Discord.', 'info');
    } catch (e) {
      showError(e);
    }
    load();
  }

  return (
    <div className="card">
      <div className="card-head">
        <h2>Retiros</h2>
        <span className="row">
          <button className="btn btn-sm btn-ghost" onClick={test}>Enviar alertas de prueba</button>
          <button className="btn btn-sm btn-ghost" onClick={load}>Actualizar</button>
        </span>
      </div>
      {!list ? <div className="skeleton" style={{ height: 120, margin: 20 }} /> : list.length === 0 ? <div className="empty">No hay retiros esperando.</div> : (
        <ul className="wd-list">
          {list.map((w) => (
            <li key={w.id} className="wd-item">
              <div className="wd-main">
                <div className="wd-top">
                  <b className="num wd-amount">{money(w.amount)}</b>
                  {w.test && <span className="badge">Prueba</span>}
                  <span className={`badge ${w.approved ? 'win' : w.review ? 'loss' : 'gold'}`}>{w.paying ? 'Pagando' : w.approved ? 'Falta transferir' : w.review ? 'Congelado' : 'Para aprobar'}</span>
                </div>
                <div>{w.player} <span className="faint">CID {w.characterId} · cuenta #{w.accountId} ({w.username})</span></div>
                <div className="faint">Retiro #{w.id} · {dateTime(w.at)}{w.approver && ` · aprobado por ${w.approver}`}{w.ticketId && <> · <Link to={`/admin/soporte/${w.ticketId}`}>Consulta #{w.ticketId}</Link></>}</div>
                {w.approved && !w.paying && (
                  <dl className="wd-pay">
                    <div><dt>Cuenta Fleeca</dt><dd className="mono">{w.fleeca ?? 'No la cargó'}{w.fleeca && <Copy value={w.fleeca} />}</dd></div>
                    <div><dt>Monto</dt><dd className="mono">{w.amount}<Copy value={String(w.amount)} /></dd></div>
                    <div><dt>Concepto</dt><dd>{w.concept}<Copy value={w.concept} /></dd></div>
                    <p className="faint">{w.test ? 'Es una prueba: no transfieras nada.' : `Antes de confirmar en el banco, fijate que el titular sea ${w.player}.`}</p>
                  </dl>
                )}
              </div>
              <div className="wd-actions">
                {w.approved && !w.paying
                  ? <>
                    <a className="btn btn-sm" href={FLEECA_URL} target="_blank" rel="noopener noreferrer">Abrir Fleeca</a>
                    <button className="btn btn-sm btn-gold" disabled={busy === w.id} onClick={() => act(w, 'paid')}>Ya transferí</button>
                  </>
                  : <button className="btn btn-sm btn-gold" disabled={busy === w.id} onClick={() => act(w, 'approve')}>{w.paying ? 'Reintentar pago' : 'Aprobar'}</button>}
                {!w.paying && <button className="btn btn-sm btn-ghost" disabled={busy === w.id} onClick={() => act(w, 'reject')}>Rechazar</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Player { vip?: { level: number; grant: { level: number; expiresAt: number } | null }; id: number; name: string; characterId: string; username: string; accountId: string; role: string; owner?: boolean; disabled: boolean; createdAt: number; balance: number; bonus?: number; bets: number; wagered: number; paid: number }

function Players() {
  const meOwner = !!useStore(session).user?.owner;
  const [q, setQ] = useState('');
  const [list, setList] = useState<Player[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = (query = q) => api<{ players: Player[] }>(`/api/admin/players?q=${encodeURIComponent(query)}`).then((r) => setList(r.players)).catch(showError);
  useEffect(() => { load(''); }, []);
  async function run(p: Player, fn: () => Promise<unknown>, ok: string) {
    setBusy(p.id);
    try { await fn(); toast(ok, 'win'); await load(); } catch (e) { showError(e); } finally { setBusy(null); }
  }
  function toggle(p: Player) {
    const note = prompt(p.disabled ? `Reactivar a ${p.name}. Motivo (opcional):` : `Suspender a ${p.name}: no va a poder ingresar ni jugar. Motivo:`);
    if (note === null) return;
    run(p, () => post(`/api/admin/players/${p.id}/disabled`, { disabled: !p.disabled, note: note.slice(0, 200) }), p.disabled ? 'Jugador reactivado.' : 'Jugador suspendido.');
  }
  function adjust(p: Player) {
    const raw = prompt(`Ajustar el saldo de ${p.name} (hoy ${money(p.balance)}). Monto a sumar, o con - adelante para restar:`);
    if (raw === null) return;
    const neg = raw.trim().startsWith('-');
    const n = parseAmount(raw.replace('-', ''));
    if (!n) return toast('Monto inválido.', 'error');
    const note = prompt('Motivo del ajuste (queda en la auditoría):');
    if (!note || note.trim().length < 3) return toast('El motivo es obligatorio.', 'error');
    run(p, () => post(`/api/admin/players/${p.id}/adjust`, { amount: neg ? -n : n, note: note.trim().slice(0, 200) }), 'Saldo ajustado.');
  }
  function removeImage(p: Player) {
    const which = prompt(`Moderar el perfil de ${p.name}. Escribí 1 para quitar la foto, 2 para quitar la portada o 3 para borrar el título, el estado y la presentación:`);
    if (which === null) return;
    const opt = which.trim();
    const kind = opt === '1' ? 'avatar' : opt === '2' ? 'banner' : opt === '3' ? 'textos' : null;
    if (!kind) return toast('Elegí 1 (foto), 2 (portada) o 3 (textos).', 'error');
    const note = prompt('Motivo (queda en la auditoría):');
    if (!note || note.trim().length < 3) return toast('El motivo es obligatorio.', 'error');
    const n = note.trim().slice(0, 200);
    if (kind === 'textos') return run(p, () => post(`/api/admin/players/${p.id}/profile/clear`, { note: n }), 'Textos del perfil borrados.');
    run(p, () => post(`/api/admin/players/${p.id}/media/remove`, { kind, note: n }), kind === 'avatar' ? 'Foto quitada.' : 'Portada quitada.');
  }
  function membership(p: Player) {
    const names = VIP_LEVELS.map((v) => `${v.level} = ${v.level ? v.name : 'quitar membresía'}`).join(', ');
    const raw = prompt(`Membresía de ${p.name} (hoy: ${vipName(p.vip?.level ?? 0)}). Nivel a dar: ${names}`);
    if (raw === null) return;
    const level = Number(raw.trim());
    if (!Number.isInteger(level) || level < 0 || level > 5) return toast('Nivel inválido.', 'error');
    let days = 30;
    if (level > 0) {
      const d = prompt('¿Por cuántos días? (1 a 365)', '30');
      if (d === null) return;
      days = Number(d);
      if (!Number.isInteger(days) || days < 1 || days > 365) return toast('Días inválidos.', 'error');
    }
    const note = prompt('Motivo (queda en la auditoría):');
    if (!note || note.trim().length < 3) return toast('El motivo es obligatorio.', 'error');
    run(p, () => post(`/api/admin/players/${p.id}/vip`, { level, days, note: note.trim().slice(0, 200) }), level ? `Membresía ${vipName(level)} por ${days} días.` : 'Membresía quitada.');
  }
  return (
    <div className="card">
      <div className="card-head">
        <h2>Jugadores</h2>
        <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); load(); }}>
          <input className="input" style={{ width: 240, height: 34 }} placeholder="Personaje, usuario, cuenta o CID" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn btn-sm">Buscar</button>
        </form>
      </div>
      {!list ? <div className="skeleton" style={{ height: 160, margin: 20 }} /> : list.length === 0 ? <div className="empty">No hay jugadores que coincidan.</div> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Personaje</th><th>Cuenta VW-RP</th><th className="r">Saldo</th><th className="r">Apuestas</th><th className="r">Resultado casa</th><th>VIP</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td>{p.name} <span className="faint mono">{p.characterId}</span></td>
                  <td><span className="mono">#{p.accountId}</span> <span className="faint">{p.username}</span>{p.owner ? <span className="owner-badge" style={{ marginLeft: 6 }}>Dueño</span> : p.role === 'admin' && <span className="badge" style={{ marginLeft: 6 }}>Admin</span>}</td>
                  <td className="r">{money(p.balance)}{p.bonus ? <div className="faint" style={{ fontSize: 12 }}>+{money(p.bonus)} bono</div> : null}</td>
                  <td className="r">{p.bets}</td>
                  <td className="r">{money(p.wagered - p.paid)}</td>
                  <td>{vipName(p.vip?.level ?? 0)}{p.vip?.grant && <span className="faint" title="Membresía dada por el staff"> · staff hasta {dateTime(p.vip.grant.expiresAt)}</span>}</td>
                  <td>{p.disabled ? <span className="badge loss">Suspendido</span> : <span className="faint">Activo</span>}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn btn-sm btn-ghost" disabled={busy === p.id} onClick={() => adjust(p)}>Ajustar saldo</button>
                    <button className="btn btn-sm btn-ghost" disabled={busy === p.id} onClick={() => membership(p)}>Membresía</button>
                    <button className="btn btn-sm btn-ghost" disabled={busy === p.id} onClick={() => removeImage(p)}>Moderar perfil</button>
                    {!p.owner && (p.role !== 'admin' || meOwner) && <button className="btn btn-sm btn-ghost" disabled={busy === p.id} onClick={() => toggle(p)}>{p.disabled ? 'Reactivar' : 'Suspender'}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Precios de los pases VIP de la tienda (en plata del casino). */
function ShopPrices() {
  const [rows, setRows] = useState<{ level: number; price: string; days: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<{ prices: { level: number; price: number; days: number }[] }>('/api/admin/shop')
    .then((r) => setRows(r.prices.map((p) => ({ level: p.level, price: String(p.price), days: String(p.days) })))).catch(showError);
  useEffect(() => { load(); }, []);
  async function save() {
    if (!rows) return;
    const prices = rows.map((r) => ({ level: r.level, price: parseAmount(r.price), days: Number(r.days) }));
    if (prices.some((p) => !p.price || !Number.isInteger(p.days) || p.days < 1 || p.days > 365)) return toast('Revisá los precios y los días (1 a 365).', 'error');
    if (!confirm('¿Guardar los precios de la tienda? Queda en la auditoría.')) return;
    setBusy(true);
    try { await api('/api/admin/shop', { method: 'PUT', body: { prices } }); toast('Precios guardados.', 'info'); await load(); } catch (e) { showError(e); } finally { setBusy(false); }
  }
  return (
    <div className="card">
      <div className="card-head"><h2>Tienda: pases VIP</h2><button className="btn btn-sm" disabled={busy || !rows} onClick={save}>Guardar</button></div>
      {!rows ? <div className="skeleton" style={{ height: 120, margin: 20 }} /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Nivel</th><th>Precio</th><th>Días</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.level}>
                  <td>VIP {vipName(r.level)}</td>
                  <td><input className="input" style={{ height: 32, maxWidth: 180 }} inputMode="numeric" value={r.price} disabled={busy} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} /></td>
                  <td><input className="input" style={{ height: 32, maxWidth: 90 }} inputMode="numeric" value={r.days} disabled={busy} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, days: e.target.value } : x)))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Admin() {
  const [tab, setTab] = useState<'games' | 'players' | 'sponsors' | 'audit' | 'money'>('games');
  const [games, setGames] = useState<{ games: AdminGame[]; limits: Limits } | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);

  const loadGames = () => api<{ games: AdminGame[]; limits: Limits }>('/api/admin/games').then(setGames).catch(showError);
  useEffect(() => {
    if (tab === 'games') loadGames();
    if (tab === 'audit') api<{ entries: AuditEntry[] }>('/api/admin/audit').then((r) => setAudit(r.entries)).catch(showError);
    if (tab === 'money') api<Overview>('/api/admin/overview').then(setOverview).catch(showError);
  }, [tab]);

  const totals = games?.games.reduce((a, g) => ({ wagered: a.wagered + g.stats.wagered, paid: a.paid + g.stats.paid, bets: a.bets + g.stats.bets }), { wagered: 0, paid: 0, bets: 0 });

  return (
    <>
      <div className="page-head">
        <div><h1>Administración</h1><p>Juegos, jugadores, patrocinios, retiros y auditoría. Cada cambio queda registrado.</p></div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'games'} onClick={() => setTab('games')}>Juegos</button>
        <button role="tab" aria-selected={tab === 'players'} onClick={() => setTab('players')}>Jugadores</button>
        <button role="tab" aria-selected={tab === 'sponsors'} onClick={() => setTab('sponsors')}>Patrocinios</button>
        <button role="tab" aria-selected={tab === 'audit'} onClick={() => setTab('audit')}>Auditoría</button>
        <button role="tab" aria-selected={tab === 'money'} onClick={() => setTab('money')}>Dinero</button>
        <button role="tab" aria-selected={false} onClick={() => navigate('/admin/soporte')}>Soporte</button>
      </div>
      {tab === 'games' && (
        <div className="stack">
          {totals && (
            <div className="grid-3">
              <div className="card stat"><div className="k">Apostado total</div><div className="v">{money(totals.wagered)}</div></div>
              <div className="card stat"><div className="k">RTP real global</div><div className="v">{ratioPct(totals.wagered ? totals.paid / totals.wagered : null)}</div></div>
              <div className="card stat"><div className="k">Resultado de la casa</div><div className="v">{money(totals.wagered - totals.paid)}</div></div>
            </div>
          )}
          <div className="card">
            {!games ? <div className="skeleton" style={{ height: 400, margin: 20 }} /> : games.games.map((g) => (
              <GameRow key={g.game} g={g} onSaved={() => { loadGames(); refreshCatalog(); }} />
            ))}
          </div>
          <ShopPrices />
        </div>
      )}
      {tab === 'players' && <Players />}
      {tab === 'sponsors' && <AdminSponsors />}
      {tab === 'audit' && (
        <div className="card">
          {!audit ? <div className="skeleton" style={{ height: 300, margin: 20 }} /> : audit.length === 0 ? <div className="empty">Sin registros.</div> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>Detalle</th><th className="hide-sm">IP</th></tr></thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id}>
                      <td className="muted">{dateTime(a.at)}</td>
                      <td>{a.actor}</td>
                      <td>{a.action === 'juego.configurar' ? `Configuró ${GAME_NAMES[a.target] ?? a.target}` : a.action}</td>
                      <td className="muted" style={{ whiteSpace: 'normal' }}>{diff(a.before, a.after) || '—'}</td>
                      <td className="faint hide-sm mono">{a.ip ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {tab === 'money' && (
        <div className="stack">
          <Withdrawals />
          {overview && (
            <div className="grid-3">
              <div className="card stat"><div className="k">Jugadores</div><div className="v">{overview.users.toLocaleString('es-AR')}</div></div>
              <div className="card stat"><div className="k">Saldo total en el casino</div><div className="v">{money(overview.balances)}</div></div>
              <div className="card stat"><div className="k">Transferencias pendientes</div><div className="v">{overview.transfers.filter((t) => t.status === 'pending').reduce((a, t) => a + t.n, 0)}</div></div>
            </div>
          )}
          <div className="card">
            <div className="card-head"><h2>Últimas transferencias</h2></div>
            {!overview ? <div className="skeleton" style={{ height: 240, margin: 20 }} /> : overview.recentTransfers.length === 0 ? <div className="empty">Sin transferencias.</div> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Fecha</th><th>Jugador</th><th>Tipo</th><th className="r">Monto</th><th>Estado</th></tr></thead>
                  <tbody>
                    {overview.recentTransfers.map((t) => (
                      <tr key={t.id}>
                        <td className="muted">{dateTime(t.at)}</td>
                        <td>{t.player}</td>
                        <td>{t.kind === 'deposit' ? 'Depósito' : 'Retiro'}</td>
                        <td className="r">{money(t.amount)}</td>
                        <td><span className={`badge ${t.status === 'completed' ? 'win' : t.status === 'failed' ? 'loss' : 'gold'}`}>{t.status === 'completed' ? 'Completada' : t.status === 'failed' ? 'Rechazada' : 'Pendiente'}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
