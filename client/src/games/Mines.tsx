import { useEffect, useState } from 'react';
import { api, post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { session, setBalance, useStore } from '../lib/store';
import { minesMultiplier } from '../../../shared/games/mines';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, type BetSummary, type FairRef, type Outcome } from './shell';

interface Playing { phase: 'playing'; mines: number; revealed: number[]; m100: number; nextM100: number | null; cashout: number }
interface Done { phase: 'done'; mines: number; revealed: number[]; positions: number[]; hit: number | null; m100: number }
type State = Playing | Done;

const Gem = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="#6fd3a8" strokeWidth={1.5} strokeLinejoin="round"><path d="M6 4h12l3 5-9 11L3 9z" /><path d="M3 9h18M9 4l3 16 3-16" opacity=".55" /></svg>
);
const Mine = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="#ee7a6a" strokeWidth={1.6} strokeLinecap="round"><circle cx="12" cy="13" r="6" /><path d="M12 3v3M18.5 6.5l-2 2M21 13h-2M5 13H3M5.5 6.5l2 2" /></svg>
);

export default function MinesGame() {
  const entry = useEntry('minas');
  const { user } = useStore(session);
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [mines, setMines] = useState(3);
  const [state, setState] = useState<State | null>(null);
  const [bet, setBet] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);

  useEffect(() => {
    if (!user) return;
    api<{ active: { state: Playing; bet: BetSummary; fair: FairRef } | null }>('/api/games/minas/active').then((r) => {
      if (!r.active) return;
      setState(r.active.state);
      setMines(r.active.state.mines);
      setBet(r.active.bet.amount);
      setFair(r.active.fair);
    }).catch(() => null);
  }, [user]);

  function finish(r: { state: Done; bet: BetSummary; balance: number }) {
    balanceAfterBet(r.balance, r.bet.payout)();
    setState(r.state);
    setOutcome(r.state.hit !== null ? { won: false, text: 'Pisaste una mina' } : outcomeOf(r.bet));
    setRecent((x) => [{ label: r.state.hit !== null ? '0x' : mult(r.bet.m100), win: r.state.hit === null }, ...x]);
  }

  async function start() {
    if (!needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    try {
      const r = await post<{ state: Playing; balance: number; fair: FairRef; bet: BetSummary }>('/api/games/minas/start', { amount: n, mines });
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

  async function reveal(tile: number) {
    if (busy || state?.phase !== 'playing') return;
    setBusy(true);
    try {
      const r = await post<{ state: State; bet: BetSummary; balance?: number }>('/api/games/minas/reveal', { tile });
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
      finish(await post('/api/games/minas/cashout', {}));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  const playing = state?.phase === 'playing';
  const done = state?.phase === 'done' ? state : null;
  const rtp = entry?.rtpBps ?? 9800;

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy || playing} />
          <div className="field">
            <div className="between"><span className="label">Minas</span><b className="num">{mines}</b></div>
            <input type="range" min={1} max={24} value={mines} disabled={busy || playing} onChange={(e) => setMines(Number(e.target.value))} aria-label="Cantidad de minas" />
            <div className="faint" style={{ fontSize: 12 }}>Primera casilla segura: {mult(minesMultiplier(mines, 1, rtp))}</div>
          </div>
          {playing ? (
            <>
              <div className="stack-sm">
                <div className="kv"><span>Apuesta</span><b>{money(bet)}</b></div>
                <div className="kv"><span>Multiplicador actual</span><b>{mult(state.m100)}</b></div>
                <div className="kv"><span>Siguiente casilla</span><b>{state.nextM100 ? mult(state.nextM100) : '—'}</b></div>
              </div>
              <button className="btn btn-gold btn-lg btn-block" disabled={busy || state.revealed.length === 0} onClick={cashout}>
                {state.revealed.length ? `Retirar ${money(state.cashout)}` : 'Descubrí una casilla'}
              </button>
            </>
          ) : (
            <PlayButton busy={busy} disabled={!entry?.enabled} onClick={start}>Empezar</PlayButton>
          )}
          <div className="grow" />
        </>
      }
      stage={
        <StageBox>
          <div className="mines-wrap">
            <div className="mines-grid" role="grid" aria-label="Tablero de minas">
              {Array.from({ length: 25 }, (_, i) => {
                const safe = state?.revealed.includes(i);
                const isMine = done?.positions.includes(i);
                const cls = safe ? 'safe' : done && isMine ? `mine${done.hit === i ? '' : ' ghost'}` : done ? 'ghost' : '';
                return (
                  <button key={i} className={`tile ${cls}`} disabled={!playing || busy || safe} aria-label={`Casilla ${i + 1}`} onClick={() => reveal(i)}>
                    {safe ? <Gem /> : done && isMine ? <Mine /> : done ? <span style={{ opacity: 0.5 }}><Gem /></span> : null}
                  </button>
                );
              })}
            </div>
          </div>
          <ResultBanner outcome={outcome} />
        </StageBox>
      }
      foot={<><Recent items={recent} /></>}
    />
  );
}
