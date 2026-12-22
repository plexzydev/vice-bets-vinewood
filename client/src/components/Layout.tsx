import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, navigate, useLocation } from '../lib/router';
import { catalog, session, toasts, useStore, refreshSession, type GameEntry } from '../lib/store';
import { post, api } from '../lib/api';
import { money } from '../lib/format';
import { GROUPS, matchGame, openSearch, searchUi } from '../lib/games';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { GameTile } from './GameTile';
import { vipName } from '../../../shared/profile';
import { useSponsors } from '../lib/sponsors';
import { useSupportBadge } from '../lib/support';

interface Status { online: boolean; players: number; maxPlayers: number; state: string }

function useServerStatus() {
  const [st, setSt] = useState<Status | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => api<Status>('/api/vwrp/status').then((s) => alive && (setSt(s), setErr(false))).catch(() => alive && setErr(true));
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return { st, err };
}

const STATE_LABEL: Record<string, string> = { abierto: 'Abierto', cerrado: 'Cerrado', mantenimiento: 'Mantenimiento', desconocido: 'Sin datos' };

export function ServerStatus() {
  const { st, err } = useServerStatus();
  if (err && !st) return <span className="status-pill"><span className="dot off" />VW-RP sin conexión</span>;
  if (!st) return <span className="status-pill"><span className="dot" />VW-RP</span>;
  const cls = st.state === 'abierto' && st.online ? 'ok' : st.state === 'mantenimiento' ? 'warn' : 'off';
  return (
    <span className="status-pill" title="Estado del servidor de rol">
      <span className={`dot ${cls}`} />
      VW-RP · {STATE_LABEL[st.state] ?? st.state} · <b className="num">{st.players}/{st.maxPlayers}</b>
    </span>
  );
}

async function logout() {
  await post('/api/auth/logout').catch(() => null);
  await refreshSession();
  navigate('/');
}

/** Patrocinios: se despliega dentro del menú con la lista de patrocinios. Contraída la barra, va a la página. */
function SponsorsMenu({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const { path } = useLocation();
  const { list } = useSponsors();
  const here = path === '/patrocinios' || path.startsWith('/patrocinios/');
  const [open, setOpen] = useState(here);
  useEffect(() => { if (here) setOpen(true); }, [here]);
  if (collapsed) {
    return (
      <Link to="/patrocinios" className="sn-item" aria-current={here ? 'page' : undefined} title="Patrocinios" onClick={onNavigate}>
        <Icon name="handshake" size={17} /><span className="sn-label">Patrocinios</span>
      </Link>
    );
  }
  return (
    <div className={`sn-acc ${open ? 'open' : ''}`}>
      <button className="sn-item" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="sn-sponsors">
        <Icon name="handshake" size={17} />
        <span className="sn-label">Patrocinios</span>
        <Icon name="chevdown" size={14} className="sn-chev sn-acc-chev" />
      </button>
      {open && (
        <div className="sn-acc-list" id="sn-sponsors">
          <Link to="/patrocinios" className="sn-sub" aria-current={path === '/patrocinios' ? 'page' : undefined} onClick={onNavigate}>Todos</Link>
          {list.map((s) => (
            <Link key={s.slug} to={`/patrocinios/${s.slug}`} className="sn-sub" aria-current={path === `/patrocinios/${s.slug}` ? 'page' : undefined} onClick={onNavigate}>
              {s.logoUrl ? <img src={s.logoUrl} alt="" /> : <span className="sn-sub-dot" />}
              <span>{s.name}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

type View = 'main' | 'casino' | 'cuenta';
const viewFor = (p: string): View => (p.startsWith('/casino') || p.startsWith('/juego/') ? 'casino' : p.startsWith('/perfil') ? 'cuenta' : 'main');

function Sidebar({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle: () => void; onNavigate: () => void }) {
  const { path } = useLocation();
  const { user } = useStore(session);
  const { games } = useStore(catalog);
  const [view, setView] = useState<View>(() => viewFor(path));
  useEffect(() => setView(viewFor(path)), [path]);
  const myVip = user?.profile?.vip ?? 0;
  const badge = useSupportBadge(path);
  const count = (n: number | null) => (n ? <span className="sn-count" aria-label={`${n} sin leer`}>{n > 99 ? '99+' : n}</span> : undefined);

  const item = (to: string, icon: string, label: string, opts: { extra?: ReactNode; match?: (p: string) => boolean } = {}) => {
    const active = opts.match ? opts.match(path) : path === to;
    return (
      <Link key={to + label} to={to} className="sn-item" aria-current={active ? 'page' : undefined} title={collapsed ? label : undefined} onClick={onNavigate}>
        <Icon name={icon} size={17} />
        <span className="sn-label">{label}</span>
        {opts.extra}
      </Link>
    );
  };
  /** Entra a una sección (Casino, Mi cuenta). Contraída, va directo a la página. */
  const drill = (v: View, to: string, icon: string, label: string) => collapsed
    ? item(to, icon, label, { match: (p) => viewFor(p) === v })
    : (
      <button key={v} className="sn-item" onClick={() => setView(v)} aria-expanded={false}>
        <Icon name={icon} size={17} />
        <span className="sn-label">{label}</span>
        <Icon name="chevron" size={14} className="sn-chev" />
      </button>
    );
  const back = (label: string) => (
    <button className="sn-back" onClick={() => setView('main')}><Icon name="back" size={15} /><span>{label}</span></button>
  );
  const gameExtra = (g: GameEntry) => {
    if (!g.enabled) return <span className="sn-tag off">Pausa</span>;
    const min = g.minVip ?? 0;
    if (min > 0) return <span className={`sn-tag ${myVip >= min ? 'vip' : 'locked'}`} title={`Para miembros VIP ${vipName(min)} o más`}>{myVip >= min ? 'VIP' : <Icon name="lock" size={12} />}</span>;
    return undefined;
  };
  const tab = (to: string, icon: string, label: string, active: boolean) => (
    <Link to={to} className="sn-tab" aria-current={active ? 'page' : undefined} aria-label={label} title={label} onClick={onNavigate}><Icon name={icon} size={17} /></Link>
  );

  const showing: View = collapsed ? 'main' : view;
  return (
    <aside className="sn" aria-label="Navegación">
      <div className="sn-top">
        <button className="sn-toggle" onClick={onToggle} aria-label={collapsed ? 'Expandir la barra' : 'Contraer la barra'} title={collapsed ? 'Expandir' : 'Contraer'}>
          <Icon name={collapsed ? 'expand' : 'collapse'} size={18} />
        </button>
        <div className="sn-tabs">
          {tab('/lobby', 'home', 'Inicio', path === '/lobby' || path === '/')}
          {tab('/casino', 'grid', 'Casino', viewFor(path) === 'casino')}
          {tab('/jugadores', 'users', 'Jugadores', path === '/jugadores' || path.startsWith('/jugador/'))}
        </div>
      </div>

      <nav className="sn-panel" aria-label="Menú">
        {showing === 'main' && (
          <>
            <div className="sn-group">
              {drill('casino', '/casino', 'grid', 'Casino')}
              {user && drill('cuenta', '/perfil', 'user', 'Mi cuenta')}
            </div>
            <div className="sn-group">
              <div className="sn-eyebrow">Recompensas</div>
              {item('/tienda', 'shop', 'Tienda VIP')}
            </div>
            <div className="sn-group">
              <div className="sn-eyebrow">Comunidad</div>
              {item('/jugadores', 'users', 'Jugadores', { match: (p) => p === '/jugadores' || p.startsWith('/jugador/') })}
              {item('/novedades', 'news', 'Novedades de VW-RP')}
              <SponsorsMenu collapsed={collapsed} onNavigate={onNavigate} />
            </div>
            <div className="sn-group">
              <div className="sn-eyebrow">Ayuda</div>
              {item('/docs/juegos', 'book', 'Cómo se juega', { match: (p) => p === '/docs' || p.startsWith('/docs/juegos') })}
              {item('/docs/verificacion', 'shield', 'Juego justo', { match: (p) => p === '/docs/verificacion' || p === '/justo' })}
              {item('/legal/juego-responsable', 'heart', 'Juego responsable')}
              {item('/soporte', 'help', 'Soporte', { match: (p) => p === '/soporte' || p.startsWith('/soporte/'), extra: count(badge.mine) })}
            </div>
            {user?.role === 'admin' && (
              <div className="sn-group">
                <div className="sn-eyebrow">Staff</div>
                {item('/admin', 'admin', 'Administración')}
                {item('/admin/soporte', 'help', 'Consultas de soporte', { match: (p) => p.startsWith('/admin/soporte'), extra: count(badge.staff) })}
              </div>
            )}
          </>
        )}

        {showing === 'casino' && (
          <>
            {back('Casino')}
            <div className="sn-group">
              <div className="sn-eyebrow">Mi casino</div>
              {item('/casino', 'grid', 'Inicio del casino')}
              {user && item('/casino/recientes', 'clock', 'Jugados hace poco')}
              {user && item('/perfil/historial', 'history', 'Mis apuestas')}
            </div>
            <div className="sn-group">
              <div className="sn-eyebrow">Categorías</div>
              {GROUPS.filter((gr) => games.some(gr.test)).map((gr) => item(`/casino/${gr.id}`, gr.icon, gr.name))}
            </div>
            <div className="sn-group">
              <div className="sn-eyebrow">Juegos</div>
              {games.map((g) => item(`/juego/${g.id}`, g.id, g.name, { extra: gameExtra(g) }))}
            </div>
          </>
        )}

        {showing === 'cuenta' && user && (
          <>
            {back('Mi cuenta')}
            <div className="sn-group">
              {item('/perfil', 'user', 'Perfil')}
              {item('/perfil/billetera', 'wallet', 'Billetera')}
              {item('/perfil/historial', 'history', 'Historial')}
              {item('/tienda', 'shop', 'Tienda VIP')}
              {item(`/jugador/${user.id}`, 'eye', 'Mi perfil público')}
            </div>
            <div className="sn-group">
              {item('/elegir-personaje', 'swap', 'Cambiar de personaje')}
              <button className="sn-item" onClick={logout}><Icon name="logout" size={17} /><span className="sn-label">Salir</span></button>
            </div>
          </>
        )}
      </nav>

      <div className="sn-foot"><ServerStatus /></div>
    </aside>
  );
}

function Header({ onMenu }: { onMenu: () => void }) {
  const { user, balance, bonus } = useStore(session);
  return (
    <header className="hd">
      <div className="hd-in">
        <button className="hd-icon hd-menu" onClick={onMenu} aria-label="Abrir menú"><Icon name="menu" size={19} /></button>
        <Link to="/lobby" className="hd-logo" aria-label="Vices Bets, inicio">
          <img src="/assets/textures/logo_wordmark.png" alt="Vices Bets" />
        </Link>
        <div className="hd-center">
          {user && (
            <div className="hd-wallet">
              <Link to="/perfil/billetera" className="hd-balance num" aria-label="Saldo" title="Saldo del casino">{money(balance)}</Link>
              {bonus > 0 && <Link to="/perfil/billetera" className="hd-bonus num" aria-label={`Bono: ${money(bonus)}`} title="Bono: solo para apostar, no se puede retirar. Lo que ganes va a tu saldo.">+{money(bonus)} <span>bono</span></Link>}
              <Link to="/perfil/billetera" className="hd-deposit" aria-label="Billetera" title="Depositar o retirar"><Icon name="wallet" size={17} /><span>Billetera</span></Link>
            </div>
          )}
        </div>
        <div className="hd-right">
          <button className="hd-icon" onClick={() => openSearch()} aria-label="Buscar" title="Buscar (Ctrl + K)"><Icon name="search" size={19} /></button>
          {user ? (
            <Link to="/perfil" className="hd-user" title={user.displayName} aria-label="Mi perfil">
              <Avatar name={user.displayName} look={user.profile} size={30} />
            </Link>
          ) : (
            <Link to="/ingresar" className="btn btn-primary btn-sm">Ingresar</Link>
          )}
        </div>
      </div>
    </header>
  );
}

/** Buscador de juegos (Ctrl + K). */
function SearchModal() {
  const { open, q } = useStore(searchUi);
  const { games } = useStore(catalog);
  const input = useRef<HTMLInputElement>(null);
  const { path } = useLocation();
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 0); }, [open]);
  useEffect(() => { searchUi.set({ open: false }); }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchUi.set((s) => ({ open: !s.open })); }
      else if (e.key === 'Escape') searchUi.set({ open: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const found = useMemo(() => games.filter((g) => matchGame(g, q)), [games, q]);
  if (!open) return null;
  return (
    <div className="srch" role="dialog" aria-modal="true" aria-label="Buscar juegos" onMouseDown={(e) => e.target === e.currentTarget && searchUi.set({ open: false })}>
      <div className="srch-box">
        <label className="search-bar is-input">
          <Icon name="search" size={18} />
          <input ref={input} value={q} onChange={(e) => searchUi.set({ q: e.target.value.slice(0, 40) })} placeholder="Buscar juegos" aria-label="Buscar juegos" />
          <button className="kbd" onClick={() => searchUi.set({ open: false })} aria-label="Cerrar">Esc</button>
        </label>
        <div className="srch-body">
          {q.trim() === '' && <div className="srch-hint">Escribí el nombre de un juego o una categoría, por ejemplo <b>cartas</b>, <b>tragamonedas</b> o <b>originales</b>.</div>}
          {found.length === 0 ? (
            <div className="srch-hint">No hay juegos con «{q}».</div>
          ) : (
            <div className="tile-grid tile-grid-sm">{found.map((g) => <GameTile key={g.id} g={g} size="sm" />)}</div>
          )}
          {q.trim().length >= 2 && (
            <Link to={`/jugadores?q=${encodeURIComponent(q.trim())}`} className="srch-players"><Icon name="users" size={16} />Buscar «{q.trim()}» entre los jugadores<Icon name="chevron" size={14} /></Link>
          )}
        </div>
      </div>
    </div>
  );
}

/** Barra de búsqueda de las portadas: abre el buscador. */
export function SearchBar() {
  return (
    <button className="search-bar" onClick={() => openSearch()}>
      <Icon name="search" size={18} />
      <span>Buscar juegos</span>
      <span className="kbd">Ctrl + K</span>
    </button>
  );
}

function Footer() {
  const col = (title: string, links: [string, string][]) => (
    <div className="ft-col">
      <h3>{title}</h3>
      {links.map(([to, t]) => <Link key={to} to={to}>{t}</Link>)}
    </div>
  );
  return (
    <footer className="ft">
      <div className="ft-in">
        <div className="ft-cols">
          {col('Casino', [['/casino', 'Inicio del casino'], ['/casino/originales', 'Originales'], ['/casino/tragamonedas', 'Tragamonedas'], ['/casino/mesa', 'Juegos de mesa']])}
          {col('Comunidad', [['/jugadores', 'Jugadores'], ['/novedades', 'Novedades de VW-RP'], ['/patrocinios', 'Patrocinios'], ['/tienda', 'Tienda VIP']])}
          {col('Ayuda', [['/docs/juegos', 'Cómo se juega'], ['/docs/verificacion', 'Juego justo'], ['/legal/juego-responsable', 'Juego responsable'], ['/soporte', 'Soporte'], ['/soporte#preguntas', 'Preguntas frecuentes']])}
          {col('Legales', [['/legal/terminos', 'Términos (OOC)'], ['/legal/terminos-ic', 'Términos (IC)'], ['/legal/especificaciones', 'Especificaciones'], ['/legal/perfil', 'Normas del perfil']])}
        </div>
        <div className="ft-bottom">
          <img src="/assets/textures/logo_wordmark.png" alt="Vices Bets" />
          <p>Vices Bets es el casino del servidor de rol VW-RP. Se juega con el dinero del personaje: no se usa ni se gana dinero real.</p>
          <ServerStatus />
        </div>
      </div>
    </footer>
  );
}

function Toasts() {
  const { list } = useStore(toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  // Barra contraída o expandida (se recuerda en este navegador)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('vb_side') === 'chica');
  const toggle = () => setCollapsed((c) => { localStorage.setItem('vb_side', c ? 'grande' : 'chica'); return !c; });
  const { path } = useLocation();
  useEffect(() => setNavOpen(false), [path]);
  return (
    <div className={`app vb ${navOpen ? 'nav-open' : ''} ${collapsed ? 'side-collapsed' : ''}`}>
      <Sidebar collapsed={collapsed && !navOpen} onToggle={navOpen ? () => setNavOpen(false) : toggle} onNavigate={() => setNavOpen(false)} />
      <div className="scrim" onClick={() => setNavOpen(false)} />
      <div className="vb-main">
        <Header onMenu={() => setNavOpen(true)} />
        <main className="content vb-content">{children}</main>
        <Footer />
      </div>
      <SearchModal />
      <Toasts />
    </div>
  );
}
