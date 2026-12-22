import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { api, post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { session, setBalance, useStore } from '../lib/store';
import { CardTable, type CardHandle } from '../three/scenes/cards';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, useScene, type BetSummary, type FairRef, type Outcome } from './shell';

interface Hand { cards: string[]; bet: number; doubled: boolean; total: number; soft: boolean; result: string | null; payout: number | null }
interface BJView { phase: 'player' | 'done'; dealer: (string | null)[]; dealerTotal: number; hands: Hand[]; active: number; actions: string[]; multipliers: { win: number; blackjack: number } }
interface BJResponse { state: BJView; bet: BetSummary; balance?: number; fair: FairRef | null }

const RESULT: Record<string, string> = { blackjack: 'Blackjack', win: 'Ganaste', push: 'Empate', lose: 'Perdiste', bust: 'Te pasaste' };
const ACTIONS: { id: string; label: string }[] = [
  { id: 'hit', label: 'Pedir' }, { id: 'stand', label: 'Plantarse' }, { id: 'double', label: 'Doblar' }, { id: 'split', label: 'Dividir' },
];

/** Lleva la cuenta de qué cartas ya están en la mesa y reparte solo las nuevas. */
class Renderer {
  dealer: CardHandle[] = [];
  hands: CardHandle[][] = [];
  constructor(private t: CardTable) {}
  private dealerPos(i: number) {
    const w = this.t.cardWidth;
    return new THREE.Vector3((i - 0.5) * (w + 0.01), 0, -0.15);
  }
  private handPos(h: number, n: number, i: number) {
    const w = this.t.cardWidth;
    const x0 = n === 1 ? 0 : h === 0 ? -0.15 : 0.15;
    return new THREE.Vector3(x0 - w * 0.22 + i * w * 0.44, 0, 0.12 - i * 0.012);
  }
  async reset() {
    this.dealer = [];
    this.hands = [];
    await this.t.clear();
  }
  async sync(v: BJView, initial: boolean) {
    // División: la segunda carta de la primera mano pasa a la segunda mano
    if (v.hands.length === 2 && this.hands.length === 1) {
      const moved = this.hands[0].splice(1, 1)[0];
      this.hands.push([moved]);
      await Promise.all([this.t.move(this.hands[0][0], this.handPos(0, 2, 0)), this.t.move(moved, this.handPos(1, 2, 0))]);
    }
    const n = v.hands.length;
    if (initial && this.hands.length === 0 && this.dealer.length === 0) {
      // Reparto inicial intercalado: jugador, crupier, jugador, crupier
      this.hands = v.hands.map(() => []);
      const p = v.hands[0].cards;
      this.hands[0].push(await this.t.deal(this.handPos(0, n, 0), p[0], true, 0));
      this.dealer.push(await this.t.deal(this.dealerPos(0), v.dealer[0], true));
      this.hands[0].push(await this.t.deal(this.handPos(0, n, 1), p[1], true, 1));
      this.dealer.push(await this.t.deal(this.dealerPos(1), v.dealer[1] ?? null, false));
    }
    for (let h = 0; h < n; h++) {
      this.hands[h] ??= [];
      const cards = v.hands[h].cards;
      for (let i = this.hands[h].length; i < cards.length; i++) this.hands[h].push(await this.t.deal(this.handPos(h, n, i), cards[i], true, i));
    }
    // Carta tapada del crupier y cartas que pidió
    const hole = this.dealer[1];
    if (hole && !hole.faceUp && v.dealer[1]) await this.t.flip(hole, v.dealer[1]);
    for (let i = this.dealer.length; i < v.dealer.length; i++) {
      const c = v.dealer[i];
      this.dealer.push(await this.t.deal(this.dealerPos(i), c, !!c));
    }
  }
}

export default function BlackjackGame() {
  const entry = useEntry('blackjack');
  const { user } = useStore(session);
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [view, setView] = useState<BJView | null>(null);
  const [busy, setBusy] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const { ref, scene, failed } = useScene((el) => CardTable.create(el, 'blackjack'));
  const renderer = useRef<Renderer | null>(null);

  // Si quedó una mano abierta (recarga de página), se retoma
  useEffect(() => {
    if (!scene || !user) return;
    renderer.current = new Renderer(scene);
    api<{ active: { state: BJView; bet: BetSummary; fair: FairRef } | null }>('/api/games/blackjack/active').then(async (r) => {
      if (!r.active) return;
      setFair(r.active.fair);
      setAnimating(true);
      await renderer.current!.sync(r.active.state, true);
      setAnimating(false);
      setView(r.active.state);
    }).catch(() => null);
  }, [scene, user]);

  async function apply(r: BJResponse, initial: boolean) {
    const settledNow = r.bet.status === 'settled';
    if (!settledNow) setBalance(r.balance);
    const done = settledNow ? balanceAfterBet(r.balance, r.bet.payout) : () => undefined;
    if (r.fair) setFair(r.fair);
    setAnimating(true);
    await renderer.current!.sync(r.state, initial);
    setAnimating(false);
    setView(r.state);
    if (settledNow) {
      done();
      const res = r.state.hands.map((h) => RESULT[h.result ?? ''] ?? '').join(' · ');
      setOutcome(outcomeOf(r.bet, res));
      setRecent((x) => [{ label: r.bet.payout > r.bet.amount ? mult(r.bet.m100) : r.bet.payout === r.bet.amount ? '1,00x' : '0x', win: r.bet.payout >= r.bet.amount }, ...x]);
    }
  }

  async function start() {
    if (!needUser() || !renderer.current) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    try {
      await renderer.current.reset();
      setView(null);
      const r = await post<BJResponse>('/api/games/blackjack/start', { amount: n });
      await apply(r, true);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function act(action: string) {
    setBusy(true);
    try {
      const r = await post<BJResponse>('/api/games/blackjack/action', { action });
      await apply(r, false);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  const playing = view?.phase === 'player';
  const disabled = busy || animating;
  const stake = view ? view.hands.reduce((a, h) => a + h.bet * (h.doubled ? 2 : 1), 0) : 0;

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={disabled || playing} />
          {playing ? (
            <div className="field">
              <span className="label">Tu jugada</span>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {ACTIONS.map((a) => (
                  <button key={a.id} className="btn" disabled={disabled || !view!.actions.includes(a.id)} onClick={() => act(a.id)}>{a.label}</button>
                ))}
              </div>
            </div>
          ) : (
            <PlayButton busy={busy} disabled={!scene || animating || !entry?.enabled} onClick={start}>Repartir</PlayButton>
          )}
          <div className="stack-sm">
            <div className="kv"><span>Crupier</span><b>{view ? view.dealerTotal : '—'}</b></div>
            {view?.hands.map((h, i) => (
              <div key={i} className="kv">
                <span>{view.hands.length > 1 ? `Mano ${i + 1}${playing && view.active === i ? ' (en juego)' : ''}` : 'Tu mano'}</span>
                <b>{h.soft && h.total <= 21 && view.phase === 'player' ? `${h.total - 10} / ${h.total}` : h.total}{h.result ? ` · ${RESULT[h.result]}` : ''}</b>
              </div>
            ))}
            {view && <div className="kv"><span>Apostado</span><b>{money(stake)}</b></div>}
          </div>
          <div className="grow" />
          {entry && (
            <div className="paytable">
              <div><span>Blackjack</span><b>{mult(entry.paytable?.blackjack ?? 250)}</b></div>
              <div><span>Mano ganadora</span><b>{mult(entry.paytable?.win ?? 200)}</b></div>
              <div><span>Empate</span><b>1,00x</b></div>
            </div>
          )}
        </>
      }
      stage={
        <StageBox sceneRef={ref} ready={!!scene} failed={failed}>
          <ResultBanner outcome={outcome} />
          {!view && scene && !busy && <div className="hint">Elegí el monto y tocá Repartir</div>}
        </StageBox>
      }
      foot={<><Recent items={recent} /></>}
    />
  );
}
