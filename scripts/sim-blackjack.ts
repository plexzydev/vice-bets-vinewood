/**
 * Simula blackjack con estrategia básica (control: los pagos salen de BJ_TABLE en shared/games/blackjack.ts, calculada en forma exacta).
 * Uso: npx tsx scripts/sim-blackjack.ts [manos]
 */
import { randomBytes } from 'node:crypto';
import { drawInfinite, rankOf } from '../shared/cards.js';
import { bjActions, bjAct, bjFinish, bjStart, cardValue, handTotal, type BJAction, type BJState } from '../shared/games/blackjack.js';

export function basicStrategy(s: BJState): BJAction {
  const acts = bjActions(s);
  const h = s.hands[s.active];
  const up = cardValue(s.dealer[0]);
  const { total, soft } = handTotal(h.cards);
  const can = (a: BJAction) => acts.includes(a);
  if (can('split')) {
    const r = rankOf(h.cards[0]);
    const v = cardValue(h.cards[0]);
    const split =
      r === 'A' || r === '8' ||
      ((r === '2' || r === '3' || r === '7') && up <= 7) ||
      (r === '4' && (up === 5 || up === 6)) ||
      (r === '6' && up <= 6) ||
      (r === '9' && (up <= 6 || up === 8 || up === 9));
    if (split && v !== 10) return 'split';
  }
  if (soft) {
    if (total >= 19) return 'stand';
    if (total === 18) {
      if (up >= 3 && up <= 6) return can('double') ? 'double' : 'stand';
      return up <= 8 ? 'stand' : 'hit';
    }
    const dbl = (total === 17 && up >= 3 && up <= 6) || ((total === 15 || total === 16) && up >= 4 && up <= 6) || ((total === 13 || total === 14) && up >= 5 && up <= 6);
    return dbl && can('double') ? 'double' : 'hit';
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return up <= 6 ? 'stand' : 'hit';
  if (total === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit';
  if (total === 11) return up <= 10 && can('double') ? 'double' : 'hit';
  if (total === 10) return up <= 9 && can('double') ? 'double' : 'hit';
  if (total === 9) return up >= 3 && up <= 6 && can('double') ? 'double' : 'hit';
  return 'hit';
}

if (process.argv[1]?.includes('sim-blackjack')) {
  const N = Number(process.argv[2] ?? 2_000_000);
  let W = 0, P = 0, staked = 0;
  let pool = randomBytes(0), pi = 0;
  const rnd = () => {
    if (pi + 4 > pool.length) { pool = randomBytes(1 << 16); pi = 0; }
    const v = pool.readUInt32BE(pi) / 2 ** 32; pi += 4; return v;
  };
  for (let i = 0; i < N; i++) {
    const cards: string[] = [];
    const cardAt = (k: number) => { while (cards.length <= k) cards.push(drawInfinite(rnd())); return cards[k]; };
    const s = bjStart(1000, cardAt);
    while (s.phase === 'player') bjAct(s, basicStrategy(s), cardAt);
    bjFinish(s, cardAt, 200, 250);
    for (const h of s.hands) {
      staked += h.bet;
      if (h.result === 'push') P += h.payout!;
      else W += h.payout!;
    }
  }
  console.log(`manos=${N}  W=${(W / staked).toFixed(4)}  P=${(P / staked).toFixed(4)}  RTP base=${((W + P) / staked * 100).toFixed(3)}%`);
  }
