import { useEffect, useState } from 'react';
import { Link } from '../lib/router';
import { api } from '../lib/api';
import { catalog, loadAssetsInfo, session, useStore, type GameEntry } from '../lib/store';
import { GAME_NAMES, money, mult, time } from '../lib/format';
import { Icon } from '../components/Icon';
import { vipName } from '../../../shared/profile';
import { GameRow } from '../components/GameTile';
import { SearchBar } from '../components/Layout';
import { byPopular, groupById, useActivity } from '../lib/games';

interface LiveBet { id: number; game: string; player: string; pid: number | null; amount: number; payout: number; m100: number; at: number }

export function LiveBets({ compact }: { compact?: boolean }) {
  const [bets, setBets] = useState<LiveBet[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => api<{ bets: LiveBet[] }>('/api/bets/live').then((r) => alive && setBets(r.bets)).catch(() => null);
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return (
    <div className="card">
      <div className="card-head"><h2>Apuestas en vivo</h2><span className="badge"><span className="dot ok" />En vivo</span></div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Juego</th><th>Jugador</th>{!compact && <th className="hide-sm">Hora</th>}<th className="r">Apuesta</th><th className="r">Multip.</th><th className="r">Pago</th></tr>
          </thead>
          <tbody>
            {bets === null && <tr><td colSpan={6}><div className="skeleton" style={{ height: 18 }} /></td></tr>}
            {bets?.length === 0 && <tr><td colSpan={6} className="empty">Todavía no hay apuestas. Sé el primero.</td></tr>}
            {bets?.map((b) => (
              <tr key={b.id}>
                <td>{GAME_NAMES[b.game] ?? b.game}</td>
                <td className="muted">{b.pid ? <Link to={`/jugador/${b.pid}`} className="live-player">{b.player}</Link> : b.player}</td>
                {!compact && <td className="faint hide-sm">{time(b.at)}</td>}
                <td className="r">{money(b.amount)}</td>
                <td className="r muted">{mult(b.m100)}</td>
                <td className={`r ${b.payout > b.amount ? 'win' : 'faint'}`}>{b.payout > 0 ? money(b.payout) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface NewsItem { id: number; title: string; html: string; author: string; date: string }
interface News { items: NewsItem[] }

/** Texto plano del HTML (ya saneado en el servidor) para el resumen de una tarjeta. */
export function newsExcerpt(html: string, max = 140): string {
  const t = new DOMParser().parseFromString(html, 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}
export const newsDate = (d: string) => d.slice(0, 10).split('-').reverse().join('/');

let newsCache: Promise<News> | null = null;
export function loadNews(): Promise<News> {
  if (!newsCache) newsCache = api<News>('/api/vwrp/news').catch((e) => { newsCache = null; throw e; });
  return newsCache;
}

/** Las últimas novedades del servidor, en tarjetas. */
function NewsRow() {
  const [news, setNews] = useState<News | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { loadNews().then(setNews).catch(() => setErr(true)); }, []);
  if (err) return null;
  return (
    <section className="row-sec">
      <div className="row-head">
        <Link to="/novedades" className="row-title"><Icon name="news" size={17} /><h2>Novedades de VW-RP</h2><Icon name="chevron" size={15} /></Link>
      </div>
      <div className="news-grid">
        {!news && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 128, borderRadius: 10 }} />)}
        {news?.items.slice(0, 4).map((n) => (
          <Link key={n.id} to={`/novedades#${n.id}`} className="news-tile">
            <b>{n.title}</b>
            <span className="muted">{newsExcerpt(n.html, 110)}</span>
            <small className="faint">Publicado el <b>{newsDate(n.date)}</b></small>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Las dos portadas grandes de arriba. */
function HeroCards() {
  const { user } = useStore(session);
  const { total, loaded } = useActivity();
  const level = user?.profile?.vip ?? 0;
  return (
    <div className="hero-cards">
      <Link to="/casino" className="hero-card">
        <div className="hero-art" style={{ backgroundImage: 'url(/img/fichas.png)', backgroundPosition: 'center 40%' }} />
        <span className="hero-title">Casino</span>
        <div className="hero-foot">
          <span><Icon name="grid" size={16} />Jugá ahora</span>
          <span className="hero-live"><span className="tile-dot on" />{loaded ? <><b className="num">{total}</b> jugando</> : '…'}</span>
        </div>
      </Link>
      <Link to="/tienda" className="hero-card">
        <div className="hero-art" style={{ backgroundImage: 'url(/img/cartas.png)', backgroundPosition: 'right center' }} />
        <span className="hero-title">Tienda VIP</span>
        <div className="hero-foot">
          <span><Icon name="shop" size={16} />Ver pases</span>
          <span className="hero-live">{user ? <>Tu nivel: <b>{vipName(level)}</b></> : 'Colores, marcos y juegos'}</span>
        </div>
      </Link>
    </div>
  );
}

/** Juegos jugados hace poco por vos (el más reciente primero). */
export function useRecentGames(limit = 8): GameEntry[] | null {
  const { user } = useStore(session);
  const { games } = useStore(catalog);
  const [recent, setRecent] = useState<string[] | null>(null);
  useEffect(() => {
    if (!user) { setRecent([]); return; }
    api<{ bets: { game: string }[] }>('/api/bets/mine?page=1')
      .then((r) => setRecent([...new Set(r.bets.map((b) => b.game))]))
      .catch(() => setRecent([]));
  }, [user?.id]);
  if (recent === null) return null;
  return recent.map((id) => games.find((g) => g.id === id)).filter(Boolean).slice(0, limit) as GameEntry[];
}

export function Lobby() {
  useEffect(() => { loadAssetsInfo(); }, []);
  const { games } = useStore(catalog);
  const { games: counts } = useActivity();
  const recent = useRecentGames();
  const group = (id: string) => games.filter(groupById(id)!.test);
  return (
    <div className="home">
      <HeroCards />
      <SearchBar />
      <GameRow title="Juegos en tendencia" icon="trend" to="/casino" games={byPopular(games, counts)} />
      {recent && recent.length > 0 && <GameRow title="Volver a jugar" icon="clock" to="/casino/recientes" games={recent} />}
      <GameRow title="Originales de Vices" icon="star" to="/casino/originales" games={byPopular(group('originales'), counts)} />
      <GameRow title="Juegos de mesa" icon="blackjack" to="/casino/mesa" games={group('mesa')} />
      <section className="row-sec"><LiveBets /></section>
      <NewsRow />
    </div>
  );
}
