import { useEffect, useState } from 'react';
import { Link } from '../lib/router';
import { catalog, loadAssetsInfo, session, useStore } from '../lib/store';
import { GROUPS, byPopular, groupById, useActivity } from '../lib/games';
import { GameRow, GameTile } from '../components/GameTile';
import { SearchBar } from '../components/Layout';
import { Icon } from '../components/Icon';
import { LiveBets, useRecentGames } from './Lobby';

/** Tres destacados arriba: no son promociones con plata, solo atajos a lo que hay. */
function Highlights() {
  const items = [
    { to: '/casino/tragamonedas', img: '/img/maquinas.webp', tag: 'Tragamonedas', t: 'Huerta y Bóveda', d: '6 × 5, pagan en cualquier lugar y tienen tiradas gratis.' },
    { to: '/tienda', img: '/img/jackpot.webp', tag: 'Tienda VIP', t: 'Pases VIP', d: 'Colores, marcos y juegos exclusivos para tu perfil.' },
    { to: '/docs/verificacion', img: '/img/mesa.png', tag: 'Juego justo', t: 'Cada resultado se verifica', d: 'Comprobá cualquier jugada con su semilla.' },
  ];
  return (
    <div className="hl-row">
      {items.map((x) => (
        <Link key={x.to} to={x.to} className="hl-card">
          <div className="hl-art" style={{ backgroundImage: `url(${x.img})` }} />
          <div className="hl-text">
            <span className="hl-tag">{x.tag}</span>
            <b>{x.t}</b>
            <span className="muted">{x.d}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}

function Tabs({ current }: { current: string }) {
  const { games } = useStore(catalog);
  const { user } = useStore(session);
  const tabs = [
    { id: '', name: 'Inicio del casino', icon: 'grid' },
    ...(user ? [{ id: 'recientes', name: 'Jugados hace poco', icon: 'clock' }] : []),
    ...GROUPS.filter((g) => games.some(g.test)).map((g) => ({ id: g.id, name: g.short, icon: g.icon })),
  ];
  return (
    <nav className="pill-tabs" aria-label="Secciones del casino">
      {tabs.map((t) => (
        <Link key={t.id} to={t.id ? `/casino/${t.id}` : '/casino'} className="pill-tab" aria-current={current === t.id ? 'page' : undefined}>
          <Icon name={t.icon} size={15} />{t.name}
        </Link>
      ))}
    </nav>
  );
}

type Sort = 'popular' | 'az';

/** Una categoría en grilla, con orden. */
function GroupGrid({ id }: { id: string }) {
  const { games } = useStore(catalog);
  const { games: counts } = useActivity();
  const recent = useRecentGames(50);
  const [sort, setSort] = useState<Sort>('popular');
  const group = groupById(id);
  const list = id === 'recientes' ? recent ?? [] : games.filter(group?.test ?? (() => false));
  const sorted = id === 'recientes' ? list : sort === 'az' ? [...list].sort((a, b) => a.name.localeCompare(b.name, 'es')) : byPopular(list, counts);
  const title = id === 'recientes' ? 'Jugados hace poco' : group?.name ?? 'Casino';
  return (
    <section className="row-sec">
      <div className="row-head">
        <span className="row-title"><Icon name={id === 'recientes' ? 'clock' : group?.icon ?? 'grid'} size={17} /><h2>{title}</h2><span className="faint">{sorted.length}</span></span>
        {id !== 'recientes' && (
          <label className="sort">
            <Icon name="sort" size={15} /><span>Ordenar</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar">
              <option value="popular">Popular</option>
              <option value="az">A - Z</option>
            </select>
          </label>
        )}
      </div>
      {id === 'recientes' && recent === null ? <div className="skeleton" style={{ height: 240 }} /> : sorted.length === 0 ? (
        <div className="row-empty">{id === 'recientes' ? 'Todavía no jugaste. Elegí un juego y empezá.' : 'No hay juegos en esta categoría.'}</div>
      ) : (
        <div className="tile-grid">{sorted.map((g) => <GameTile key={g.id} g={g} />)}</div>
      )}
    </section>
  );
}

export default function Casino({ cat }: { cat: string }) {
  useEffect(() => { loadAssetsInfo(); }, []);
  const { games } = useStore(catalog);
  const { games: counts } = useActivity();
  const valid = cat === '' || cat === 'recientes' || !!groupById(cat);
  return (
    <div className="home">
      <Highlights />
      <SearchBar />
      <Tabs current={cat} />
      {!valid && <div className="row-empty">Esa categoría no existe. <Link to="/casino">Volver al casino</Link></div>}
      {valid && cat !== '' && <GroupGrid id={cat} />}
      {cat === '' && (
        <>
          {GROUPS.map((g) => {
            const list = games.filter(g.test);
            return list.length ? <GameRow key={g.id} title={g.name} icon={g.icon} to={`/casino/${g.id}`} games={byPopular(list, counts)} /> : null;
          })}
          <section className="row-sec"><LiveBets /></section>
        </>
      )}
    </div>
  );
}
