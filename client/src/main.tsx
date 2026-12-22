import { StrictMode, Suspense, lazy, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles/base.css';
import './styles/app.css';
import './styles/vb.css';
import { Layout } from './components/Layout';
import { navigate, useLocation, safeReturn } from './lib/router';
import { catalog, refreshCatalog, refreshSession, session, useStore } from './lib/store';
import { isGameId } from '../../shared/catalog';
import { Lobby } from './pages/Lobby';
import { DocsShell, LegalPage } from './pages/Docs';
import { Landing } from './pages/Landing';
import { GameDocsPage } from './pages/GameDocs';
import { Login } from './pages/Login';
import { CharacterPick } from './pages/CharacterPick';
import { ProfileShell } from './pages/ProfileShell';

const GamePage = lazy(() => import('./pages/GamePage'));
const Wallet = lazy(() => import('./pages/Wallet'));
const History = lazy(() => import('./pages/History'));
const Fair = lazy(() => import('./pages/Fair'));
const Admin = lazy(() => import('./pages/Admin'));
const Profile = lazy(() => import('./pages/Profile'));
const Shop = lazy(() => import('./pages/Shop'));
const Players = lazy(() => import('./pages/Players'));
const Casino = lazy(() => import('./pages/Casino'));
const News = lazy(() => import('./pages/News'));
const Sponsors = lazy(() => import('./pages/Sponsors'));
const SponsorDetail = lazy(() => import('./pages/Sponsors').then((m) => ({ default: m.SponsorDetail })));
const Support = lazy(() => import('./pages/Support'));
const AdminSupport = lazy(() => import('./pages/AdminSupport'));
const PlayerProfile = lazy(() => import('./pages/Players').then((m) => ({ default: m.PlayerProfile })));

function RequireUser({ children, admin }: { children: React.ReactNode; admin?: boolean }) {
  const { user, loaded } = useStore(session);
  useEffect(() => {
    if (loaded && !user) navigate('/ingresar?volver=' + encodeURIComponent(location.pathname), true);
  }, [loaded, user]);
  if (!loaded || !user) return null;
  if (admin && user.role !== 'admin') return <div className="empty">No tenés acceso a esta sección.</div>;
  return <>{children}</>;
}

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, true), [to]);
  return null;
}

function NotFound() {
  return (
    <div className="empty">
      <h1 style={{ color: 'var(--text)', marginBottom: 8 }}>Página no encontrada</h1>
      <p>La dirección no existe.</p>
    </div>
  );
}

function App() {
  const { path } = useLocation();
  const { loaded } = useStore(catalog);
  useEffect(() => {
    refreshSession();
    refreshCatalog();
  }, []);
  useEffect(() => {
    const id = path.startsWith('/juego/') ? path.slice(7) : null;
    document.title = id && isGameId(id) ? `${catalog.get().games.find((g) => g.id === id)?.name ?? ''} · Vices Bets` : 'Vices Bets';
  }, [path, loaded]);

  const { user, loaded: sessionLoaded } = useStore(session);
  // Después de ingresar con VW-RP se vuelve a la página donde estaba el jugador.
  useEffect(() => {
    if (!user) return;
    const v = sessionStorage.getItem('vb_volver');
    if (v) { sessionStorage.removeItem('vb_volver'); const safe = safeReturn(v); if (safe) navigate(safe, true); }
  }, [user]);

  if (path === '/ingresar') return <Login />;
  if (path === '/elegir-personaje') return <CharacterPick />;
  // Presentación para quien todavía no ingresó; con sesión, el lobby.
  if (path === '/' && !user) return sessionLoaded ? <Landing /> : null;

  let page: React.ReactNode;
  if (path === '/' || path === '/lobby') page = <Lobby />;
  else if (path === '/casino' || /^\/casino\/[a-z]{1,20}$/.test(path)) page = <Casino key="casino" cat={path.slice(8)} />;
  else if (path === '/novedades') page = <News />;
  else if (path === '/patrocinios') page = <Sponsors />;
  else if (/^\/patrocinios\/[a-z0-9-]{1,40}$/.test(path)) page = <SponsorDetail slug={path.slice(13)} />;
  else if (path.startsWith('/juego/')) {
    const id = path.slice(7);
    page = isGameId(id) ? <GamePage key={id} id={id} /> : <NotFound />;
  } else if (path === '/billetera' || path === '/historial') {
    // Direcciones viejas: ahora viven dentro de Perfil
    page = <Redirect to={path === '/billetera' ? '/perfil/billetera' : '/perfil/historial'} />;
  } else if (path === '/perfil') page = <RequireUser><ProfileShell tab="perfil"><Profile /></ProfileShell></RequireUser>;
  else if (path === '/perfil/billetera') page = <RequireUser><ProfileShell tab="billetera"><Wallet /></ProfileShell></RequireUser>;
  else if (path === '/perfil/historial') page = <RequireUser><ProfileShell tab="historial"><History /></ProfileShell></RequireUser>;
  else if (path === '/tienda') page = <RequireUser><Shop /></RequireUser>;
  else if (path === '/jugadores') page = <RequireUser><Players /></RequireUser>;
  else if (/^\/jugador\/[1-9][0-9]{0,9}$/.test(path)) { const pid = Number(path.slice(9)); page = <RequireUser><PlayerProfile key={pid} id={pid} /></RequireUser>; }
  else if (path === '/justo' || path === '/docs/verificacion') page = <DocsShell path="/docs/verificacion" title="Verificación de resultados"><Fair /></DocsShell>;
  else if (path.startsWith('/legal/')) page = <LegalPage path={path} />;
  else if (path === '/docs' || path.startsWith('/docs/juegos')) page = <GameDocsPage path={path === '/docs' ? '/docs/juegos' : path} />;
  else if (path === '/admin') page = <RequireUser admin><Admin /></RequireUser>;
  else if (path === '/admin/soporte' || /^\/admin\/soporte\/[1-9][0-9]{0,9}$/.test(path)) page = <RequireUser admin><AdminSupport path={path} /></RequireUser>;
  else if (path === '/soporte' || path === '/soporte/nueva' || /^\/soporte\/[1-9][0-9]{0,9}$/.test(path)) page = <Support path={path} />;
  else page = <NotFound />;

  return (
    <Layout>
      <Suspense fallback={<div className="empty">Cargando…</div>}>{page}</Suspense>
    </Layout>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
