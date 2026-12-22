import { useEffect, useRef, useState } from 'react';
import { api, post } from '../lib/api';
import { mult, parseAmount } from '../lib/format';
import { session, setBalance, useStore } from '../lib/store';
import { POKER_LABELS, type PokerHand } from '../../../shared/games/poker';
import { CardTable, type CardHandle } from '../three/scenes/cards';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, useScene, type BetSummary, type FairRef, type Outcome } from './shell';

interface DealState { hand: string[]; current: PokerHand | null; paytable: Record<PokerHand, number>; phase: 'draw' }
interface DoneState { hand: string[]; held: boolean[]; initial: string[]; result: PokerHand | null; m100: number; paytable: Record<PokerHand, number>; phase: 'done' }

const ORDER: PokerHand[] = ['ROYAL_FLUSH', 'STRAIGHT_FLUSH', 'FOUR_KIND', 'FULL_HOUSE', 'FLUSH', 'STRAIGHT', 'THREE_KIND', 'TWO_PAIR', 'JACKS_OR_BETTER'];
const RANK_NAME: Record<string, string> = { A: 'As', K: 'K', Q: 'Q', J: 'J' };
const cardName = (c: string) => `${RANK_NAME[c.slice(0, -1)] ?? c.slice(0, -1)} de ${{ S: 'picas', H: 'corazones', D: 'diamantes', C: 'tréboles' }[c.slice(-1)]}`;

export default function PokerGame() {
  const entry = useEntry('poker');
  const { user } = useStore(session);
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [hand, setHand] = useState<string[]>([]);
  const [held, setHeld] = useState([false, false, false, false, false]);
  const [current, setCurrent] = useState<PokerHand | null>(null);
  const [phase, setPhase] = useState<'idle' | 'draw' | 'done'>('idle');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const { ref, scene, failed } = useScene((el) => CardTable.create(el, 'poker'));
  const handles = useRef<CardHandle[]>([]);
  const heldRef = useRef(held);
  heldRef.current = held;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const paytable: Record<PokerHand, number> | null = entry?.paytable ?? null;

  function toggle(i: number) {
    if (phaseRef.current !== 'draw') return;
    const next = heldRef.current.map((h, k) => (k === i ? !h : h));
    setHeld(next);
    const h = handles.current[i];
    if (h && scene) scene.setHeld(h, next[i]);
  }

  async function dealCards(cards: string[]) {
    if (!scene) return;
    await scene.clear();
    handles.current = [];
    for (let i = 0; i < 5; i++) handles.current.push(await scene.deal(scene.row(0, 0.04, i, 5, 0.014), cards[i], true));
  }

  useEffect(() => {
    if (!scene) return;
    scene.onCardClick = (h) => toggle(handles.current.indexOf(h));
    if (!user) return;
    api<{ active: { state: DealState; fair: FairRef } | null }>('/api/games/poker/active').then(async (r) => {
      if (!r.active) return;
      setFair(r.active.fair);
      setBusy(true);
      await dealCards(r.active.state.hand);
      setHand(r.active.state.hand);
      setCurrent(r.active.state.current);
      setPhase('draw');
      setBusy(false);
    }).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, user]);

  async function deal() {
    if (!needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    setHeld([false, false, false, false, false]);
    try {
      const r = await post<{ state: DealState; balance: number; fair: FairRef }>('/api/games/poker/deal', { amount: n });
      setBalance(r.balance);
      setFair(r.fair);
      await dealCards(r.state.hand);
      setHand(r.state.hand);
      setCurrent(r.state.current);
      setPhase('draw');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function draw() {
    setBusy(true);
    try {
      const r = await post<{ state: DoneState; bet: BetSummary; balance: number }>('/api/games/poker/draw', { held });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      for (let i = 0; i < 5; i++) {
        if (held[i]) continue;
        handles.current[i] = await scene!.replace(handles.current[i], r.state.hand[i]);
      }
      done();
      setHand(r.state.hand);
      setCurrent(r.state.result);
      setPhase('done');
      setOutcome(outcomeOf(r.bet, r.state.result ? POKER_LABELS[r.state.result] : undefined));
      setRecent((x) => [{ label: r.state.result ? POKER_LABELS[r.state.result] : '—', win: r.bet.payout > 0 }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy || phase === 'draw'} />
          {phase === 'draw' ? (
            <>
              <div className="field">
                <span className="label">Tocá las cartas que querés retener</span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
                  {hand.map((c, i) => (
                    <button key={i} className="btn btn-sm" aria-pressed={held[i]} aria-label={`${held[i] ? 'Soltar' : 'Retener'} ${cardName(c)}`} disabled={busy}
                      style={{ padding: 0, background: held[i] ? 'var(--gold)' : undefined, color: held[i] ? '#1d1606' : undefined, borderColor: held[i] ? 'var(--gold)' : undefined }}
                      onClick={() => toggle(i)}>{c.slice(0, -1)}{{ S: '♠', H: '♥', D: '♦', C: '♣' }[c.slice(-1)]}</button>
                  ))}
                </div>
              </div>
              <button className="btn btn-gold btn-lg btn-block" disabled={busy} onClick={draw}>{busy ? 'Cambiando…' : 'Cambiar cartas'}</button>
            </>
          ) : (
            <PlayButton busy={busy} disabled={!scene || !entry?.enabled} onClick={deal}>Repartir</PlayButton>
          )}
          <div className="grow" />
          {paytable && (
            <div className="paytable" aria-label="Tabla de pagos">
              {ORDER.map((k) => (
                <div key={k} className={current === k ? 'hit' : ''}><span>{POKER_LABELS[k]}</span><b>{mult(paytable[k])}</b></div>
              ))}
            </div>
          )}
        </>
      }
      stage={
        <StageBox sceneRef={ref} ready={!!scene} failed={failed}>
          <ResultBanner outcome={outcome} />
          {phase === 'draw' && <div className="hint">{current ? `Tenés ${POKER_LABELS[current]}` : 'Sin juego todavía'} · tocá una carta para retenerla</div>}
          {phase === 'idle' && scene && <div className="hint">Jacks or Better: pagan los pares de J o mejores</div>}
        </StageBox>
      }
      foot={<><Recent items={recent} /></>}
    />
  );
}
