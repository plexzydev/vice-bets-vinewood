import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { catalog, session, useStore, type UserProfile } from '../lib/store';
import { Link } from '../lib/router';
import { Avatar, OwnerBadge, VipBadge, lookBackground, lookVars } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { showError } from '../games/shell';
import { vipName } from '../../../shared/profile';

interface PlayerItem { id: number; name: string; owner: boolean; lastActive: number | null; profile: UserProfile }
interface PlayerFull {
  id: number; name: string; private: boolean; self?: boolean; owner?: boolean; memberSince?: number;
  profile?: UserProfile; bio?: string | null; favorites?: string[];
  stats?: { bets: number; favoriteGame: string | null };
}

function ago(ts: number | null) {
  if (!ts) return 'Todavía no jugó';
  const m = Math.floor((Date.now() - ts) / 60_000);
  if (m < 15) return 'Jugó hace un rato';
  if (m < 60) return `Jugó hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Jugó hace ${h} h`;
  const d = Math.floor(h / 24);
  return d < 30 ? `Jugó hace ${d} ${d === 1 ? 'día' : 'días'}` : 'Hace mucho que no juega';
}

/** Tarjeta chica de un jugador (directorio). */
function PlayerCard({ p }: { p: PlayerItem }) {
  const look = p.profile;
  return (
    <Link to={`/jugador/${p.id}`} className="plcard" style={lookVars(look)}>
      <span className="plcard-banner" style={{ background: look.bannerUrl ? undefined : lookBackground(look) }}>
        {look.bannerUrl && <img src={look.bannerUrl} alt="" loading="lazy" />}
      </span>
      <span className="plcard-body">
        <span className="plcard-avatar"><Avatar name={p.name} look={look} size={58} /></span>
        <span className="plcard-name">{p.name}</span>
        <span className="plcard-tag">{look.tag ?? '\u00a0'}</span>
        <span className="plcard-badges">{p.owner && <OwnerBadge />}<VipBadge level={look.vip} name={vipName(look.vip)} /></span>
        <span className="plcard-status">{look.status ? <><i />{look.status}</> : <span className="faint">{ago(p.lastActive)}</span>}</span>
      </span>
    </Link>
  );
}

/** Directorio de jugadores con búsqueda. */
export default function Players() {
  // ?q= viene del buscador global
  const [q, setQ] = useState(() => (new URLSearchParams(location.search).get('q') ?? '').slice(0, 40));
  const [list, setList] = useState<PlayerItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const load = (query: string, p: number) => {
    setBusy(true);
    return api<{ players: PlayerItem[]; total: number }>(`/api/players?page=${p}${query ? `&q=${encodeURIComponent(query)}` : ''}`)
      .then((r) => { setList((prev) => (p === 1 || !prev ? r.players : [...prev, ...r.players])); setTotal(r.total); setPage(p); })
      .catch(showError)
      .finally(() => setBusy(false));
  };
  useEffect(() => { load(q.trim(), 1); }, []);
  const onSearch = (v: string) => {
    setQ(v);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => load(v.trim(), 1), 300);
  };

  return (
    <div className="players">
      <div className="page-head photo-band" style={{ ['--photo' as string]: 'url(/img/mesa.png)', ['--photo-pos' as string]: 'right 55%' }}>
        <div>
          <h1>Jugadores</h1>
          <p>Mirá los perfiles de los demás: su estilo, su título, sus juegos favoritos y sus mejores premios.</p>
        </div>
      </div>
      <div className="players-bar">
        <label className="players-search">
          <Icon name="user" size={16} />
          <input className="input" value={q} maxLength={40} placeholder="Buscar por nombre o título" onChange={(e) => onSearch(e.target.value)} aria-label="Buscar jugadores" />
        </label>
        <span className="faint num">{total.toLocaleString('es-AR')} {total === 1 ? 'jugador' : 'jugadores'}</span>
      </div>
      {list === null ? (
        <div className="players-grid">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton" style={{ height: 210 }} />)}</div>
      ) : list.length === 0 ? (
        <div className="empty">No hay jugadores que coincidan.</div>
      ) : (
        <>
          <div className="players-grid">{list.map((p) => <PlayerCard key={p.id} p={p} />)}</div>
          {list.length < total && (
            <div style={{ textAlign: 'center', marginTop: 20 }}>
              <button className="btn btn-ghost" disabled={busy} onClick={() => load(q.trim(), page + 1)}>{busy ? 'Cargando…' : 'Ver más'}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Perfil público de un jugador. */
export function PlayerProfile({ id }: { id: number }) {
  const { games } = useStore(catalog);
  const { user } = useStore(session);
  const [p, setP] = useState<PlayerFull | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setP(null);
    setMissing(false);
    api<{ player: PlayerFull }>(`/api/players/${id}`).then((r) => setP(r.player)).catch((e) => { if (e?.status === 404) setMissing(true); else showError(e); });
  }, [id]);

  if (missing) return <div className="empty">Ese perfil no existe o es privado. <Link to="/jugadores">Ver jugadores</Link></div>;
  if (!p) return <div className="skeleton" style={{ height: 420 }} />;
  if (p.private) {
    return (
      <div className="pp-private card card-pad">
        <Icon name="lock" size={22} />
        <h1>{p.name}</h1>
        <p className="muted">Este jugador tiene su perfil privado.</p>
        <Link to="/jugadores" className="btn btn-ghost">Ver otros jugadores</Link>
      </div>
    );
  }
  const look = p.profile!;
  const s = p.stats!;
  const favs = (p.favorites ?? []).map((g) => games.find((x) => x.id === g)).filter(Boolean) as typeof games;
  const favGame = s.favoriteGame ? games.find((g) => g.id === s.favoriteGame) : null;
  return (
    <div className="pp" style={lookVars(look)}>
      <Link to="/jugadores" className="pp-back"><Icon name="chevron" size={14} />Jugadores</Link>
      <section className="pp-hero">
        <div className="pp-banner" style={{ background: look.bannerUrl ? undefined : lookBackground(look) }}>
          {look.bannerUrl && <img src={look.bannerUrl} alt="" />}
        </div>
        <div className="pp-head">
          <span className="pp-avatar"><Avatar name={p.name} look={look} size={120} /></span>
          <div className="pp-id">
            <h1>{p.name}</h1>
            {look.tag && <div className="pp-tag">{look.tag}</div>}
            <div className="pp-badges">{p.owner && <OwnerBadge />}<VipBadge level={look.vip} name={vipName(look.vip)} /></div>
          </div>
          {p.self && <Link to="/perfil" className="btn btn-ghost pp-edit"><Icon name="pen" size={15} />Editar mi perfil</Link>}
        </div>
        {look.status && <div className="pp-status"><i />{look.status}</div>}
      </section>

      <div className="pp-cols">
        <div className="pp-main">
          <section className="pe-block">
            <header className="pe-block-head"><span className="pe-block-icon"><Icon name="pen" size={18} /></span><div className="pe-block-title"><h2>Sobre {p.name.split(' ')[0]}</h2></div></header>
            <div className="pe-block-body"><p className={`pp-bio ${p.bio ? '' : 'faint'}`}>{p.bio || 'Todavía sin presentación.'}</p></div>
          </section>
          <section className="pe-block">
            <header className="pe-block-head"><span className="pe-block-icon"><Icon name="star" size={18} /></span><div className="pe-block-title"><h2>Juegos favoritos</h2></div></header>
            <div className="pe-block-body">
              {favs.length === 0 ? <p className="faint pp-bio">No eligió juegos favoritos.</p> : (
                <div className="pfavs">
                  {favs.map((g) => (
                    <Link key={g.id} to={`/juego/${g.id}`} className="pfav on">
                      <span className="pfav-icon"><Icon name={g.id} size={20} /></span>
                      <span className="pfav-name">{g.name}</span>
                      <Icon name="chevron" size={14} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
        <aside className="pp-side">
          <section className="card">
            <div className="card-head"><h2>Actividad</h2></div>
            <div className="card-pad profile-stats">
              <div><span>Jugadas</span><b className="num">{s.bets.toLocaleString('es-AR')}</b></div>
              <div><span>Juega más a</span><b>{favGame?.name ?? '—'}</b></div>
            </div>
          </section>
          <section className="card card-pad pp-since">
            <span className="eyebrow">Miembro desde</span>
            <b>{p.memberSince ? new Date(p.memberSince).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</b>
          </section>
          {!p.self && user && <p className="field-help">¿Este perfil no respeta las <Link to="/legal/perfil">normas</Link>? Avisale al staff de VW-RP.</p>}
        </aside>
      </div>
    </div>
  );
}
