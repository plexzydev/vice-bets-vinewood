import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '../lib/router';
import { assets, session, useStore, type GameEntry } from '../lib/store';
import { GROUPS, useActivity } from '../lib/games';
import { vipName } from '../../../shared/profile';
import { Cover2D, type Cover2DId } from './Cover2D';
import { Icon } from './Icon';

const COVER2D = new Set(['minas', 'crash', 'cascada', 'rodillos', 'huerta', 'boveda', 'pollito']);

/** Arte de la portada: miniatura de Blender si existe; si no, la portada 2D; si no, el logo. */
export function GameArt({ g }: { g: GameEntry }) {
  const { thumbs } = useStore(assets);
  const thumb = thumbs.find((t) => t === `${g.id}.webp`) ?? thumbs.find((t) => t === `${g.id}.png`);
  if (thumb) return <img src={`/assets/thumbs/${thumb}`} alt="" loading="lazy" width={600} height={800} />;
  if (COVER2D.has(g.id)) return <Cover2D id={g.id as Cover2DId} />;
  return <div className="tile-plain"><img src="/assets/textures/logo_spade.png" alt="" /></div>;
}

/** Tarjeta vertical: arte, nombre grande abajo y cuántos están jugando. */
export function GameTile({ g, size }: { g: GameEntry; size?: 'sm' }) {
  const { user } = useStore(session);
  const { games: counts, loaded } = useActivity();
  const minVip = g.minVip ?? 0;
  const locked = minVip > (user?.profile?.vip ?? 0);
  const group = GROUPS.find((x) => x.id !== 'vip' && x.test(g));
  const n = counts[g.id] ?? 0;
  return (
    <Link to={`/juego/${g.id}`} className={`gt ${size === 'sm' ? 'gt-sm' : ''} ${g.enabled ? '' : 'is-off'} ${locked ? 'is-locked' : ''}`} aria-label={`${g.name}${locked ? `, VIP ${vipName(minVip)}` : ''}`}>
      <div className="tile-art">
        <GameArt g={g} />
        <div className="tile-shade" />
        {minVip > 0 && <span className="tile-vip">{locked && <Icon name="lock" size={11} />}VIP {vipName(minVip)}</span>}
        {!g.enabled && <span className="tile-off">En pausa</span>}
        <div className={`tile-name ${g.name.length > 9 ? 'long' : ''}`}>
          <b>{g.name}</b>
          <small>{group ? group.short : 'Vices Bets'}</small>
        </div>
      </div>
      <div className="tile-foot">
        <span className={`tile-dot ${n > 0 ? 'on' : ''}`} />
        {loaded ? <span><b className="num">{n}</b> jugando</span> : <span className="faint">…</span>}
      </div>
    </Link>
  );
}

/** Fila con título, enlace "ver todo" y flechas para desplazar. */
export function GameRow({ title, icon, to, games, empty }: { title: string; icon: string; to?: string; games: GameEntry[]; empty?: ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const update = () => {
    const el = track.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  };
  useEffect(() => {
    update();
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [games.length]);
  const move = (dir: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  if (games.length === 0 && !empty) return null;
  return (
    <section className="row-sec">
      <div className="row-head">
        {to ? (
          <Link to={to} className="row-title"><Icon name={icon} size={17} /><h2>{title}</h2><Icon name="chevron" size={15} /></Link>
        ) : (
          <span className="row-title"><Icon name={icon} size={17} /><h2>{title}</h2></span>
        )}
        {games.length > 0 && (
          <div className="row-arrows">
            <button className="arrow" onClick={() => move(-1)} disabled={edge.start} aria-label="Anteriores"><Icon name="chevron" size={15} className="flip" /></button>
            <button className="arrow" onClick={() => move(1)} disabled={edge.end} aria-label="Siguientes"><Icon name="chevron" size={15} /></button>
          </div>
        )}
      </div>
      {games.length === 0 ? <div className="row-empty">{empty}</div> : (
        <div className="row-track" ref={track} onScroll={update}>
          {games.map((g) => <GameTile key={g.id} g={g} />)}
        </div>
      )}
    </section>
  );
}
