import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api, post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { session, setBalance, useStore } from '../lib/store';
import { CHICKEN_LEVELS, CHICKEN_LEVEL_IDS, chickenLadder, type ChickenLevel } from '../../../shared/games/chicken';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, type BetSummary, type FairRef, type Outcome } from './shell';

interface Playing { phase: 'playing'; level: ChickenLevel; lanes: number; step: number; m100: number; nextM100: number | null; cashout: number }
interface Done { phase: 'done'; level: ChickenLevel; lanes: number; step: number; crash: number | null; hit: boolean; m100: number }
type State = Playing | Done;

/** Ancho de la vereda y de cada carril (igual que en el CSS). */
const WALK = 132, LANE = 100;

/** Pollito de costado, con moñito dorado de la casa (dibujo propio). */
function Chick({ mood }: { mood: 'idle' | 'hit' | 'win' }) {
  return (
    <svg viewBox="0 0 120 120" className={`ck-chick ${mood}`} aria-hidden="true">
      <defs>
        <radialGradient id="ckBody" cx="38%" cy="32%" r="75%"><stop offset="0" stopColor="#fff7c9" /><stop offset=".55" stopColor="#ffd84a" /><stop offset="1" stopColor="#eda514" /></radialGradient>
        <radialGradient id="ckHead" cx="38%" cy="30%" r="75%"><stop offset="0" stopColor="#fff9d6" /><stop offset=".6" stopColor="#ffdc58" /><stop offset="1" stopColor="#f0ad1a" /></radialGradient>
        <linearGradient id="ckBeak" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffbf4d" /><stop offset="1" stopColor="#ee6a17" /></linearGradient>
        <linearGradient id="ckBow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe7a0" /><stop offset="1" stopColor="#c9952f" /></linearGradient>
      </defs>
      <ellipse className="ck-shadow" cx="58" cy="111" rx="30" ry="6" fill="#000" opacity=".4" />
      <g className="ck-legs" stroke="#f08a16" strokeWidth="4.5" strokeLinecap="round" fill="none">
        <path d="M50 90v14m-6 2h11" />
        <path d="M66 90v14m-5 2h11" />
      </g>
      <path d="M26 58c-12-6-18 4-12 12 2-6 6-8 12-6z" fill="#f2b51f" />
      <ellipse cx="56" cy="72" rx="34" ry="27" fill="url(#ckBody)" />
      <path className="ck-wing" d="M32 66c4 17 26 22 38 9-11 1-25-3-38-9z" fill="#efae1b" />
      <circle cx="75" cy="40" r="23" fill="url(#ckHead)" />
      <path d="M67 19c-1-8 6-11 9-6 2-6 10-5 9 2 5-2 9 3 5 8l-23 2z" fill="#ff5a4e" />
      <path d="M96 39l16 5-16 6z" fill="url(#ckBeak)" />
      <path d="M96 45l11 1-11 5z" fill="#d9591a" />
      {mood === 'hit' ? (
        <path d="M80 31l9 9M89 31l-9 9" stroke="#3e2723" strokeWidth="3.4" strokeLinecap="round" />
      ) : (
        <g>
          <circle cx="85" cy="36" r="6.2" fill="#fff" />
          <circle cx="87" cy="36.5" r="3.8" fill="#2b1d17" />
          <circle cx="88.4" cy="34.8" r="1.3" fill="#fff" />
          {mood === 'win' && <path d="M79 27q6-4 12 0" stroke="#3e2723" strokeWidth="2.2" fill="none" strokeLinecap="round" />}
        </g>
      )}
      <circle cx="86" cy="49" r="4.6" fill="#ff8a80" opacity=".5" />
      <path d="M62 60l-9-6v12zM70 60l9-6v12z" fill="url(#ckBow)" stroke="#a87a22" strokeWidth="1" strokeLinejoin="round" />
      <circle cx="66" cy="60" r="3.2" fill="#e8c35e" stroke="#a87a22" strokeWidth="1" />
    </svg>
  );
}

const CAR_COLORS = ['#d64545', '#2f7de1', '#e9edf0', '#26292c', '#2fa36b', '#8e5bd6', '#e58a2b', '#b0b7bd'];

/** Auto visto desde arriba, con el frente hacia abajo (baja por el carril). Cada carril tiene el suyo. */
function Car({ i }: { i: number }) {
  const taxi = i % 6 === 3;
  const body = taxi ? '#f4c21f' : CAR_COLORS[(i * 5) % CAR_COLORS.length];
  return (
    <div className="ck-car-box">
      <svg viewBox="0 0 64 120" className="ck-car" aria-hidden="true">
        <rect x="5" y="4" width="54" height="110" rx="17" fill={body} />
        <rect x="5" y="4" width="54" height="110" rx="17" fill="#000" opacity=".12" />
        <rect x="9" y="7" width="46" height="104" rx="14" fill={body} />
        <path d="M12 16h40l-3 15H15z" fill="#15202a" />
        <rect x="14" y="34" width="36" height="34" rx="7" fill="#000" opacity=".1" />
        <path d="M14 72h36l4 18H10z" fill="#15202a" />
        <path d="M17 75h12l-3 12h-12z" fill="#fff" opacity=".14" />
        <rect x="11" y="106" width="13" height="5" rx="2.5" fill="#fffbe0" />
        <rect x="40" y="106" width="13" height="5" rx="2.5" fill="#fffbe0" />
        <rect x="11" y="6" width="11" height="4" rx="2" fill="#ff3b30" />
        <rect x="42" y="6" width="11" height="4" rx="2" fill="#ff3b30" />
        <rect x="1" y="74" width="6" height="7" rx="2" fill={body} />
        <rect x="57" y="74" width="6" height="7" rx="2" fill={body} />
        {taxi && (
          <g>
            <rect x="21" y="44" width="22" height="12" rx="3" fill="#fff8d6" stroke="#2a2a2a" strokeWidth="1.2" />
            <text x="32" y="53" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#2a2a2a" fontFamily="Arial, sans-serif">TAXI</text>
          </g>
        )}
      </svg>
    </div>
  );
}

/** Nido con huevo de oro: la meta del otro lado de la calle. */
function Nest() {
  return (
    <svg viewBox="0 0 100 80" className="ck-nest" aria-hidden="true">
      <defs>
        <radialGradient id="ckEgg" cx="35%" cy="30%" r="80%"><stop offset="0" stopColor="#fff6cf" /><stop offset=".5" stopColor="#f0cc68" /><stop offset="1" stopColor="#b98a2a" /></radialGradient>
      </defs>
      <ellipse cx="50" cy="40" rx="17" ry="22" fill="url(#ckEgg)" />
      <path d="M14 48c4 18 20 26 36 26s32-8 36-26c-10 6-22 8-36 8s-26-2-36-8z" fill="#8a5a2b" />
      <path d="M16 52c10 4 22 6 34 6s24-2 34-6M20 60c8 3 18 5 30 5s22-2 30-5M26 67c7 2 15 3 24 3s17-1 24-3" stroke="#5e3a17" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** Plumas que vuelan cuando lo agarra un auto. */
const FEATHERS = [-150, -110, -70, -30, 15, 60, 105, 150];

export default function ChickenGame() {
  const entry = useEntry('pollito');
  const { user } = useStore(session);
  const [amount, setAmount] = useDefaultAmount(entry);
  const [level, setLevel] = useState<ChickenLevel>('medio');
  const [state, setState] = useState<State | null>(null);
  const [bet, setBet] = useState(0);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const road = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    api<{ active: { state: Playing; bet: BetSummary; fair: FairRef } | null }>('/api/games/pollito/active').then((r) => {
      if (!r.active) return;
      setState(r.active.state);
      setLevel(r.active.state.level);
      setBet(r.active.bet.amount);
      setFair(r.active.fair);
    }).catch(() => null);
  }, [user]);

  // La cámara sigue al pollito
  const step = state?.step ?? 0;
  useEffect(() => {
    const el = road.current;
    if (!el) return;
    const lane = el.querySelector<HTMLElement>(`[data-lane="${step}"]`);
    if (lane) el.scrollTo({ left: Math.max(0, lane.offsetLeft - el.clientWidth * 0.35), behavior: 'smooth' });
  }, [step, state?.phase]);

  function finish(r: { state: Done; bet: BetSummary; balance: number }) {
    balanceAfterBet(r.balance, r.bet.payout)();
    setState(r.state);
    setOutcome(r.state.hit ? { won: false, text: 'Lo agarró un auto' } : outcomeOf(r.bet, r.state.step >= r.state.lanes ? 'Cruzó toda la calle' : undefined));
    setRecent((x) => [{ label: r.state.hit ? '0x' : mult(r.bet.m100), win: !r.state.hit }, ...x]);
  }

  async function start() {
    if (!needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    try {
      const r = await post<{ state: Playing; balance: number; fair: FairRef; bet: BetSummary }>('/api/games/pollito/start', { amount: n, level });
      setBalance(r.balance);
      setFair(r.fair);
      setBet(n);
      setState(r.state);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function advance() {
    if (busy || state?.phase !== 'playing') return;
    setBusy(true);
    try {
      const r = await post<{ state: State; bet: BetSummary; balance?: number }>('/api/games/pollito/advance', {});
      if (r.state.phase === 'done') finish(r as { state: Done; bet: BetSummary; balance: number });
      else setState(r.state);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function cashout() {
    setBusy(true);
    try {
      finish(await post('/api/games/pollito/cashout', {}));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  // Teclado: espacio o flecha derecha cruza, Enter retira
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state?.phase !== 'playing' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); advance(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const playing = state?.phase === 'playing' ? state : null;
  const done = state?.phase === 'done' ? state : null;
  const shownLevel = state?.level ?? level;
  const rtp = entry?.rtpBps ?? 9800;
  const ladder = chickenLadder(shownLevel, rtp);
  const lanes = CHICKEN_LEVELS[shownLevel].lanes;
  // Dónde está el pollito: en la vereda (0) o en el carril step (1…lanes). Si lo agarró, está en el carril del choque.
  const at = done?.hit ? (done.crash ?? 0) + 1 : step;
  const crossed = !done?.hit && at >= lanes;
  const chickLeft = at === 0 ? WALK / 2 : crossed ? WALK + lanes * LANE + WALK / 2 : WALK + (at - 0.5) * LANE;
  const mood = done ? (done.hit ? 'hit' : 'win') : 'idle';

  return (
    <GameFrame
      entry={entry}
      wide
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy || !!playing} />
          <div className="field">
            <span className="label">Dificultad</span>
            <div className="seg seg-4" role="group" aria-label="Dificultad">
              {CHICKEN_LEVEL_IDS.map((l) => (
                <button key={l} aria-pressed={shownLevel === l} disabled={busy || !!playing} onClick={() => setLevel(l)}>{CHICKEN_LEVELS[l].name}</button>
              ))}
            </div>
            <div className="faint" style={{ fontSize: 12 }}>
              {CHICKEN_LEVELS[shownLevel].lanes} carriles · en cada uno lo agarra {Math.round(CHICKEN_LEVELS[shownLevel].p * 100)} de cada 100 veces · hasta {mult(ladder[ladder.length - 1])}
            </div>
          </div>
          {playing ? (
            <>
              <div className="stack-sm">
                <div className="kv"><span>Apuesta</span><b>{money(bet)}</b></div>
                <div className="kv"><span>Carril</span><b>{playing.step} de {playing.lanes}</b></div>
                <div className="kv"><span>Multiplicador actual</span><b>{mult(playing.m100)}</b></div>
                <div className="kv"><span>Siguiente carril</span><b>{playing.nextM100 ? mult(playing.nextM100) : '—'}</b></div>
              </div>
              <button className="btn btn-gold btn-lg btn-block" disabled={busy} onClick={advance}>Cruzar</button>
              <button className="btn btn-block" disabled={busy || playing.step === 0} onClick={cashout}>
                {playing.step ? `Retirar ${money(playing.cashout)}` : 'Cruzá un carril para retirar'}
              </button>
            </>
          ) : (
            <PlayButton busy={busy} disabled={!entry?.enabled} onClick={start}>Empezar</PlayButton>
          )}
          <div className="grow" />
          <p className="faint" style={{ fontSize: 11.5, lineHeight: 1.45 }}>Espacio o flecha derecha para cruzar. Retirate cuando quieras: si un auto agarra al pollito, perdés la apuesta.</p>
        </>
      }
      stage={
        <StageBox>
          <div className="ck-road" ref={road}>
            <div className="ck-strip">
              <div className="ck-walk" data-lane="0">
                <span className="ck-lamp" aria-hidden="true" />
                <span className="ck-walk-label">Salida</span>
              </div>
              {Array.from({ length: lanes }, (_, i) => {
                const n = i + 1;
                const passed = n <= at && !(done?.hit && n === at);
                const isCrash = !!done && done.crash === i;
                const isNext = !!playing && n === at + 1;
                // Tráfico de adorno: cada carril con su ritmo fijo (no depende del resultado, que el navegador no conoce).
                const dur = 2.4 + ((i * 37) % 17) / 10;
                const delay = ((i * 53) % 29) / 10;
                return (
                  <div
                    key={i}
                    data-lane={n}
                    className={`ck-lane ${passed ? 'passed' : ''} ${isNext ? 'next' : ''} ${isCrash ? 'crash' : ''} ${i === 0 ? 'first' : ''} ${n === lanes ? 'last' : ''}`}
                    onClick={isNext ? advance : undefined}
                    title={isNext ? 'Cruzar este carril' : undefined}
                  >
                    <div className="ck-sign"><span>{mult(ladder[i])}</span></div>
                    <div className={`ck-signal ${passed ? 'stop' : ''}`} aria-hidden="true"><i /><i /></div>
                    <div className="ck-stopline" />
                    <div className="ck-zebra" />
                    {!passed && !isCrash && (
                      <div className="ck-traffic" style={{ animationDuration: `${dur}s`, animationDelay: `-${delay}s` }}><Car i={i} /></div>
                    )}
                    {passed && <div className="ck-parked"><Car i={i} /></div>}
                    {isCrash && <div className={`ck-car-wrap ${done.hit ? 'hit' : 'ghost'}`}><Car i={i} /></div>}
                  </div>
                );
              })}
              <div className="ck-walk end" data-lane={lanes + 1}>
                <div className="ck-goal"><Nest /><b>{mult(ladder[ladder.length - 1])}</b></div>
                <span className="ck-walk-label">Llegada</span>
              </div>
              <div className="ck-chick-pos" style={{ left: chickLeft }}>
                <div className="ck-hop" key={`${at}-${mood}`}><Chick mood={mood} /></div>
                {done?.hit && FEATHERS.map((deg, k) => <span key={k} className="ck-feather" style={{ '--a': `${deg}deg`, animationDelay: `${0.32 + k * 0.015}s` } as CSSProperties} />)}
              </div>
            </div>
          </div>
          {playing && (
            <div className="ck-hud">
              <span>Multiplicador</span>
              <b>{mult(playing.m100)}</b>
              {playing.step > 0 && <em>Retirar {money(playing.cashout)}</em>}
            </div>
          )}
          <ResultBanner outcome={outcome} />
        </StageBox>
      }
      foot={<Recent items={recent} />}
    />
  );
}
