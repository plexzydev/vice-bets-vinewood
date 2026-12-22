import { drawInfinite, rankOf, type CardCode } from '../cards.js';
import type { FloatSource } from '../fair.js';

/** Baccarat (punto y banca) con mazo infinito y reglas estándar de tercera carta. */
export type BacSide = 'player' | 'banker' | 'tie';
export const BAC_SIDES: BacSide[] = ['player', 'banker', 'tie'];

export function bacValue(c: CardCode): number {
  const r = rankOf(c);
  if (r === 'A') return 1;
  if (r === '10' || r === 'J' || r === 'Q' || r === 'K') return 0;
  return Number(r);
}

const total = (cards: CardCode[]) => cards.reduce((s, c) => s + bacValue(c), 0) % 10;

export function bankerDraws(bankerTotal: number, playerThird: number | null): boolean {
  if (playerThird === null) return bankerTotal <= 5;
  if (bankerTotal <= 2) return true;
  if (bankerTotal === 3) return playerThird !== 8;
  if (bankerTotal === 4) return playerThird >= 2 && playerThird <= 7;
  if (bankerTotal === 5) return playerThird >= 4 && playerThird <= 7;
  if (bankerTotal === 6) return playerThird === 6 || playerThird === 7;
  return false;
}

export interface BacOutcome {
  player: CardCode[];
  banker: CardCode[];
  playerTotal: number;
  bankerTotal: number;
  winner: BacSide;
  /** Orden en que salieron las cartas, para animar el reparto. */
  order: { side: 'player' | 'banker'; card: CardCode }[];
}

export function baccaratDeal(next: FloatSource): BacOutcome {
  const order: BacOutcome['order'] = [];
  const take = (side: 'player' | 'banker') => {
    const card = drawInfinite(next());
    order.push({ side, card });
    return card;
  };
  const player = [take('player')];
  const banker = [take('banker')];
  player.push(take('player'));
  banker.push(take('banker'));
  let pt = total(player), bt = total(banker);
  if (pt < 8 && bt < 8) {
    let third: number | null = null;
    if (pt <= 5) {
      const c = take('player');
      player.push(c);
      third = bacValue(c);
      pt = total(player);
    }
    if (bankerDraws(bt, third)) {
      banker.push(take('banker'));
      bt = total(banker);
    }
  }
  const winner: BacSide = pt > bt ? 'player' : bt > pt ? 'banker' : 'tie';
  return { player, banker, playerTotal: pt, bankerTotal: bt, winner, order };
}

/** Probabilidades exactas con mazo infinito (enumerando valores de carta). */
function exactProbabilities() {
  const w = (v: number) => (v === 0 ? 4 / 13 : 1 / 13);
  const res = { player: 0, banker: 0, tie: 0 };
  for (let p1 = 0; p1 < 10; p1++) for (let b1 = 0; b1 < 10; b1++) for (let p2 = 0; p2 < 10; p2++) for (let b2 = 0; b2 < 10; b2++) {
    const base = w(p1) * w(b1) * w(p2) * w(b2);
    const pt0 = (p1 + p2) % 10, bt0 = (b1 + b2) % 10;
    const add = (pt: number, bt: number, prob: number) => {
      if (pt > bt) res.player += prob; else if (bt > pt) res.banker += prob; else res.tie += prob;
    };
    if (pt0 >= 8 || bt0 >= 8) { add(pt0, bt0, base); continue; }
    if (pt0 <= 5) {
      for (let p3 = 0; p3 < 10; p3++) {
        const pt = (pt0 + p3) % 10;
        if (bankerDraws(bt0, p3)) for (let b3 = 0; b3 < 10; b3++) add(pt, (bt0 + b3) % 10, base * w(p3) * w(b3));
        else add(pt, bt0, base * w(p3));
      }
    } else if (bankerDraws(bt0, null)) {
      for (let b3 = 0; b3 < 10; b3++) add(pt0, (bt0 + b3) % 10, base * w(b3));
    } else add(pt0, bt0, base);
  }
  return res;
}

export const BAC_PROB = exactProbabilities();

/**
 * Pago total (centésimas) de cada apuesta para que todas tengan el mismo RTP.
 * Punto y banca devuelven la apuesta si hay empate. Con RTP 98,94% la banca paga 1,95x.
 */
export function baccaratMultipliers(rtpBps: number): Record<BacSide, number> {
  const T = rtpBps / 10000;
  return {
    player: Math.floor((100 * (T - BAC_PROB.tie)) / BAC_PROB.player),
    banker: Math.floor((100 * (T - BAC_PROB.tie)) / BAC_PROB.banker),
    tie: Math.floor((100 * T) / BAC_PROB.tie),
  };
}

export function baccaratPayout(side: BacSide, amount: number, winner: BacSide, mult: Record<BacSide, number>): number {
  if (side === winner) return Math.floor((amount * mult[side]) / 100);
  if (winner === 'tie') return amount; // punto y banca: se devuelve
  return 0;
}
