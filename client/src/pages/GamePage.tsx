import { lazy, Suspense } from 'react';
import { isRetired, type GameId } from '../../../shared/catalog';
import { catalog, session, useStore } from '../lib/store';
import { Link } from '../lib/router';
import { Icon } from '../components/Icon';
import { vipName } from '../../../shared/profile';
import { LiveBets } from './Lobby';

const GAMES: Partial<Record<GameId, React.LazyExoticComponent<() => React.ReactElement>>> = {
  ruleta: lazy(() => import('../games/Roulette')),
  blackjack: lazy(() => import('../games/Blackjack')),
  poker: lazy(() => import('../games/Poker')),
  baccarat: lazy(() => import('../games/Baccarat')),
  dados: lazy(() => import('../games/Dice')),
  plinko: lazy(() => import('../games/Plinko')),
  tragamonedas: lazy(() => import('../games/Slots')),
  huerta: lazy(() => import('../games/ScatterSlot').then((m) => ({ default: m.HuertaGame }))),
  boveda: lazy(() => import('../games/ScatterSlot').then((m) => ({ default: m.BovedaGame }))),
  pollito: lazy(() => import('../games/Chicken')),
  minas: lazy(() => import('../games/Mines')),
  crash: lazy(() => import('../games/Crash')),
};

export default function GamePage({ id }: { id: GameId }) {
  const { loaded, games } = useStore(catalog);
  const { user } = useStore(session);
  const Game = GAMES[id];
  const entry = games.find((x) => x.id === id);
  const minVip = entry?.minVip ?? 0;
  // Juegos retirados: las apuestas viejas siguen en el historial, pero la mesa ya no existe.
  if (!Game || isRetired(id)) {
    return (
      <div className="card vip-gate">
        <Icon name="clock" size={28} />
        <h1>Este juego ya no está disponible</h1>
        <p className="muted">Lo reemplazamos por juegos nuevos. Tus apuestas anteriores siguen en tu historial y se pueden verificar.</p>
        <div className="vip-gate-actions">
          <Link to="/casino" className="btn btn-primary">Ir al casino</Link>
          {user && <Link to="/perfil/historial" className="btn btn-ghost">Ver mi historial</Link>}
        </div>
      </div>
    );
  }
  // El servidor es el que decide (rechaza la apuesta); esto solo evita cargar un juego que no vas a poder usar.
  if (loaded && entry && minVip > (user?.profile?.vip ?? 0)) {
    return (
      <div className="card vip-gate">
        <Icon name="lock" size={28} />
        <h1>{entry.name} es un juego VIP</h1>
        <p className="muted">Se juega desde el nivel <b>{vipName(minVip)}</b>. Subís de nivel con lo que apostás, o con una membresía que da el staff.</p>
        <div className="vip-gate-actions">
          {user ? <Link to="/perfil" className="btn btn-primary">Ver mi nivel</Link> : <Link to="/ingresar" className="btn btn-primary">Ingresar</Link>}
          <Link to="/lobby" className="btn btn-ghost">Volver al lobby</Link>
        </div>
      </div>
    );
  }
  return (
    <>
      {loaded ? (
        <Suspense fallback={<div className="empty">Cargando el juego…</div>}>
          <Game />
        </Suspense>
      ) : (
        <div className="skeleton" style={{ height: 600 }} />
      )}
      <section className="section">
        <LiveBets compact />
      </section>
    </>
  );
}
