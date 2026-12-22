import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { catalog, session, setBalance, toast, useStore, type GameEntry } from '../lib/store';
import { navigate, Link } from '../lib/router';
import { money, mult, parseAmount } from '../lib/format';
import type { GameId } from '../../../shared/catalog';
import { Icon } from '../components/Icon';
import { GameArt } from '../components/GameTile';
import { byPopular, useActivity } from '../lib/games';

export interface FairRef { serverSeedHash: string; clientSeed: string; nonce: number }
export interface BetSummary { id: number; game: GameId; amount: number; payout: number; m100: number; status: 'open' | 'settled'; createdAt: number; capped?: boolean }
export interface Outcome { won: boolean; text: string }

export function useEntry(id: GameId): GameEntry | undefined {
  const { games } = useStore(catalog);
  return games.find((g) => g.id === id);
}

/** Si no hay sesión, manda a ingresar y devuelve false. */
export function needUser(): boolean {
  if (session.get().user) return true;
  navigate('/ingresar?volver=' + encodeURIComponent(location.pathname));
  return false;
}

export function showError(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 401) { toast('Tu sesión terminó. Ingresá de nuevo.', 'error'); needUser(); return; }
    toast(e.message, 'error');
  } else {
    console.error(e);
    toast('Ocurrió un error inesperado.', 'error');
  }
}

/**
 * Saldo: apenas llega la respuesta se muestra el descuento de la apuesta; el premio se suma recién
 * cuando termina la animación, así el saldo nunca adelanta el resultado.
 */
export function balanceAfterBet(balance: number | undefined, payout: number) {
  if (typeof balance === 'number') setBalance(balance - payout);
  return () => setBalance(balance);
}

/** Crea una escena 3D dentro de un div y la libera al desmontar. */
export function useScene<T extends { dispose(): void }>(factory: (el: HTMLElement) => Promise<T>, deps: unknown[] = []) {
  const ref = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let made: T | null = null;
    const el = ref.current!;
    factory(el)
      .then((s) => {
        if (!alive) { s.dispose(); return; }
        made = s;
        setScene(s);
      })
      .catch((e) => { console.error(e); if (alive) setFailed(true); });
    return () => { alive = false; made?.dispose(); setScene(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ref, scene, failed };
}

export function StageBox({ sceneRef, ready, failed, children }: { sceneRef?: React.RefObject<HTMLDivElement | null>; ready?: boolean; failed?: boolean; children?: ReactNode }) {
  return (
    <div className="stage">
      {sceneRef && <div ref={sceneRef} style={{ position: 'absolute', inset: 0 }} />}
      {sceneRef && !ready && !failed && <div className="loading">Preparando la mesa…</div>}
      {failed && <div className="loading">No se pudo iniciar el 3D en este navegador (WebGL).</div>}
      {children}
    </div>
  );
}

export function ResultBanner({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return null;
  return <div key={outcome.text + Math.random()} className={`result-banner ${outcome.won ? 'win' : 'loss'}`}>{outcome.text}</div>;
}

export function outcomeOf(bet: BetSummary, extra0?: string): Outcome {
  // Si el premio pasó la ganancia máxima, se avisa que se cobró el tope
  const extra = bet.capped ? [extra0, 'tope de ganancia'].filter(Boolean).join(' · ') : extra0;
  if (bet.payout > bet.amount) return { won: true, text: `Ganaste ${money(bet.payout)} · ${mult(bet.m100)}${extra ? ' · ' + extra : ''}` };
  if (bet.payout === bet.amount) return { won: true, text: `Recuperás tu apuesta${extra ? ' · ' + extra : ''}` };
  if (bet.payout > 0) return { won: false, text: `Cobrás ${money(bet.payout)} · ${mult(bet.m100)}${extra ? ' · ' + extra : ''}` };
  return { won: false, text: extra ? `${extra} · Sin premio` : 'Sin premio' };
}

export function AmountInput({ value, onChange, entry, disabled, label = 'Monto' }: { value: string; onChange: (v: string) => void; entry?: GameEntry; disabled?: boolean; label?: string }) {
  const n = parseAmount(value);
  const set = (x: number) => {
    const lo = entry?.minBet ?? 1, hi = entry?.maxBet ?? 1e9;
    onChange(String(Math.max(lo, Math.min(hi, Math.floor(x)))));
  };
  const invalid = value !== '' && (!Number.isFinite(n) || (entry && (n < entry.minBet || n > entry.maxBet)));
  return (
    <div className="field">
      <div className="between">
        <label htmlFor="amount">{label}</label>
        {entry && <span className="faint" style={{ fontSize: 11.5 }}>{money(entry.minBet)} – {money(entry.maxBet)}</span>}
      </div>
      <div className="input-group" style={invalid ? { borderColor: 'rgba(238,122,106,.6)' } : undefined}>
        <span className="prefix">$</span>
        <input id="amount" inputMode="numeric" autoComplete="off" value={value} disabled={disabled}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, '').slice(0, 13))} />
        <button type="button" disabled={disabled || !Number.isFinite(n)} onClick={() => set(n / 2)}>½</button>
        <button type="button" disabled={disabled || !Number.isFinite(n)} onClick={() => set(n * 2)}>2×</button>
      </div>
    </div>
  );
}

/** Valida el monto en el navegador (el servidor vuelve a validar todo). */
export function checkAmount(value: string, entry: GameEntry | undefined): number | null {
  const n = parseAmount(value);
  if (!Number.isSafeInteger(n) || n <= 0) { toast('Ingresá un monto entero y positivo.', 'error'); return null; }
  if (entry && n < entry.minBet) { toast(`La apuesta mínima es ${money(entry.minBet)}.`, 'error'); return null; }
  if (entry && n > entry.maxBet) { toast(`La apuesta máxima es ${money(entry.maxBet)}.`, 'error'); return null; }
  if (session.get().user && n > session.get().balance + session.get().bonus) { toast('No te alcanza el saldo. Depositá desde la billetera.', 'error'); return null; }
  return n;
}

export function Recent({ items }: { items: { label: string; win: boolean }[] }) {
  return (
    <div className="recent" aria-label="Últimos resultados">
      {items.slice(0, 10).map((r, i) => <span key={i} className={r.win ? 'w' : ''}>{r.label}</span>)}
    </div>
  );
}

/** Modo teatro: la mesa usa todo el ancho (se recuerda en este navegador). */
function useTheater() {
  const [on, setOn] = useState(() => localStorage.getItem('vb_teatro') === '1');
  useEffect(() => {
    document.body.classList.toggle('theater', on);
    return () => document.body.classList.remove('theater');
  }, [on]);
  return [on, () => setOn((v) => { localStorage.setItem('vb_teatro', v ? '0' : '1'); return !v; })] as const;
}

function GameInfo({ entry }: { entry: GameEntry }) {
  const { games: counts, loaded } = useActivity();
  const { games } = useStore(catalog);
  const n = counts[entry.id] ?? 0;
  const more = byPopular(games.filter((g) => g.id !== entry.id && g.enabled), counts).slice(0, 4);
  return (
    <div className="gm-info">
      <section className="gm-about">
        <div className="gm-about-head">
          <span className="gm-icon"><Icon name={entry.id} size={24} /></span>
          <div className="gm-about-title">
            <h1>{entry.name}</h1>
            <p className="muted">{entry.tagline}</p>
          </div>
          <Link to={`/docs/juegos/${entry.id}`} className="btn btn-ghost btn-sm"><Icon name="book" size={15} />Cómo se juega</Link>
        </div>
        <div className="gm-stats">
          <span><span className={`tile-dot ${n > 0 ? 'on' : ''}`} />{loaded ? <><b className="num">{n}</b> jugando</> : '…'}</span>
          <span>Apuesta <b className="num">{money(entry.minBet)}</b> a <b className="num">{money(entry.maxBet)}</b></span>
          <span title="Lo máximo que podés ganar en una jugada, además de lo que apostaste.">Ganancia máx. <b className="num">{money(entry.maxPayout)}</b></span>
        </div>
      </section>
      {more.length > 0 && (
        <aside className="gm-more" aria-label="Juegos para vos">
          <h2><Icon name="star" size={16} />Juegos para vos</h2>
          {more.map((g) => (
            <Link key={g.id} to={`/juego/${g.id}`} className="gm-more-item">
              <span className="gm-more-art"><GameArt g={g} /></span>
              <span className="gm-more-text">
                <b>{g.name}</b>
                <small className="muted">{g.tagline}</small>
                <small><span className={`tile-dot ${(counts[g.id] ?? 0) > 0 ? 'on' : ''}`} /><b className="num">{counts[g.id] ?? 0}</b> jugando</small>
              </span>
            </Link>
          ))}
        </aside>
      )}
    </div>
  );
}

export function GameFrame({ entry, controls, stage, foot, wide }: { entry: GameEntry | undefined; controls: ReactNode; stage: ReactNode; foot?: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [theater, toggleTheater] = useTheater();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => null);
    else box.current?.requestFullscreen?.().catch(() => null);
  };
  return (
    <>
      {entry && !entry.enabled && <div className="notice warn" style={{ marginBottom: 16 }}>Este juego está desactivado por el momento. Podés mirar la mesa, pero no se aceptan apuestas.</div>}
      <div className="gm" ref={box}>
        <div className={wide ? 'game-layout wide' : 'game-layout'}>
          <aside className="controls">{controls}</aside>
          {stage}
          {foot && <div className="game-foot">{foot}</div>}
        </div>
        <div className="gm-bar">
          <div className="gm-bar-side">
            <button className="gm-tool" onClick={toggleFull} aria-pressed={full} title={full ? 'Salir de pantalla completa' : 'Pantalla completa'} aria-label="Pantalla completa"><Icon name="maximize" size={17} /></button>
            <button className="gm-tool" onClick={toggleTheater} aria-pressed={theater} title={theater ? 'Salir del modo teatro' : 'Modo teatro'} aria-label="Modo teatro"><Icon name="theater" size={17} /></button>
            {entry && <Link to={`/docs/juegos/${entry.id}`} className="gm-tool" title="Cómo se juega" aria-label="Cómo se juega"><Icon name="help" size={17} /></Link>}
          </div>
          <img className="gm-logo" src="/assets/textures/logo_wordmark.png" alt="Vices Bets" />
          <div className="gm-bar-side end">
            <Link to="/docs/verificacion" className="gm-fair"><Icon name="shield" size={16} />Juego justo</Link>
          </div>
        </div>
      </div>
      {entry && <GameInfo entry={entry} />}
    </>
  );
}

/** Botón principal: si no hay sesión invita a ingresar. */
export function PlayButton({ busy, disabled, onClick, children }: { busy?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  const { user } = useStore(session);
  if (!user) return <button className="btn btn-gold btn-lg btn-block" onClick={() => needUser()}>Ingresá para jugar</button>;
  return <button className="btn btn-gold btn-lg btn-block" disabled={busy || disabled} onClick={onClick}>{busy ? 'Jugando…' : children}</button>;
}

export function useDefaultAmount(entry: GameEntry | undefined) {
  const [amount, setAmount] = useState('');
  useEffect(() => {
    if (entry && amount === '') setAmount(String(Math.max(entry.minBet, 1000)));
  }, [entry, amount]);
  return [amount, setAmount] as const;
}
