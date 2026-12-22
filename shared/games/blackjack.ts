import { rankOf, type CardCode } from '../cards.js';

/**
 * Blackjack con mazo infinito (cada carta sale de un número independiente, como Stake).
 * Reglas: el crupier se planta con 17 blando, mira si tiene blackjack con As o figura a la vista,
 * blackjack paga 3:2, doblar con las dos primeras cartas, una sola división (los ases reciben una carta), sin seguro.
 * Orden de reparto: jugador, crupier (visible), jugador, crupier (tapada); después, en orden de pedido.
 */
export type BJAction = 'hit' | 'stand' | 'double' | 'split';
export type BJResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export interface BJHand {
  cards: CardCode[];
  bet: number;
  doubled: boolean;
  done: boolean;
  splitAces: boolean;
  result?: BJResult;
  payout?: number;
}

export interface BJState {
  cursor: number;
  dealer: CardCode[];
  hands: BJHand[];
  active: number;
  phase: 'player' | 'done';
  split: boolean;
}

export type CardAt = (index: number) => CardCode;

export function cardValue(c: CardCode): number {
  const r = rankOf(c);
  if (r === 'A') return 11;
  if (r === 'J' || r === 'Q' || r === 'K' || r === '10') return 10;
  return Number(r);
}

export function handTotal(cards: CardCode[]): { total: number; soft: boolean } {
  let total = 0, aces = 0;
  for (const c of cards) {
    const v = cardValue(c);
    total += v;
    if (v === 11) aces++;
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

export function isBlackjack(cards: CardCode[]): boolean {
  return cards.length === 2 && handTotal(cards).total === 21;
}

function draw(s: BJState, cardAt: CardAt): CardCode {
  return cardAt(s.cursor++);
}

export function bjStart(bet: number, cardAt: CardAt): BJState {
  const s: BJState = { cursor: 0, dealer: [], hands: [], active: 0, phase: 'player', split: false };
  const p1 = draw(s, cardAt), d1 = draw(s, cardAt), p2 = draw(s, cardAt), d2 = draw(s, cardAt);
  s.hands.push({ cards: [p1, p2], bet, doubled: false, done: false, splitAces: false });
  s.dealer = [d1, d2];
  const dealerBJ = isBlackjack(s.dealer);
  const playerBJ = isBlackjack(s.hands[0].cards);
  // El crupier mira con As o carta de 10 a la vista: si tiene blackjack, la mano termina acá.
  if (dealerBJ || playerBJ) {
    s.hands[0].done = true;
    s.phase = 'done';
  }
  return s;
}

export function bjActions(s: BJState): BJAction[] {
  if (s.phase !== 'player') return [];
  const h = s.hands[s.active];
  if (!h || h.done) return [];
  const acts: BJAction[] = ['hit', 'stand'];
  if (h.cards.length === 2 && !h.splitAces) acts.push('double');
  if (!s.split && h.cards.length === 2 && rankOf(h.cards[0]) === rankOf(h.cards[1])) acts.push('split');
  return acts;
}

/** Apuesta extra que hay que descontar antes de aplicar la acción. */
export function bjExtraStake(s: BJState, a: BJAction): number {
  if (a === 'double' || a === 'split') return s.hands[s.active].bet;
  return 0;
}

function advance(s: BJState, cardAt: CardAt) {
  while (s.active < s.hands.length && s.hands[s.active].done) s.active++;
  if (s.active < s.hands.length) {
    const h = s.hands[s.active];
    // Mano recién dividida: recibe su segunda carta al activarse.
    if (h.cards.length === 1) {
      h.cards.push(draw(s, cardAt));
      if (h.splitAces || handTotal(h.cards).total === 21) { h.done = true; return advance(s, cardAt); }
    }
    return;
  }
  s.phase = 'done';
}

export function bjAct(s: BJState, a: BJAction, cardAt: CardAt): void {
  if (!bjActions(s).includes(a)) throw new Error('accion_invalida');
  const h = s.hands[s.active];
  switch (a) {
    case 'hit': {
      h.cards.push(draw(s, cardAt));
      if (handTotal(h.cards).total >= 21) h.done = true;
      break;
    }
    case 'stand':
      h.done = true;
      break;
    case 'double':
      h.bet *= 2;
      h.doubled = true;
      h.cards.push(draw(s, cardAt));
      h.done = true;
      break;
    case 'split': {
      const aces = rankOf(h.cards[0]) === 'A';
      const second: BJHand = { cards: [h.cards[1]], bet: h.bet, doubled: false, done: false, splitAces: aces };
      h.cards = [h.cards[0]];
      h.splitAces = aces;
      s.hands.splice(s.active + 1, 0, second);
      s.split = true;
      h.cards.push(draw(s, cardAt));
      if (aces || handTotal(h.cards).total === 21) h.done = true;
      break;
    }
  }
  advance(s, cardAt);
}

/** Juega el crupier (si hace falta) y calcula el pago de cada mano. */
export function bjFinish(s: BJState, cardAt: CardAt, winM100: number, bjM100: number): number {
  if (s.phase !== 'done') throw new Error('mano_en_curso');
  const dealerBJ = isBlackjack(s.dealer);
  const anyAlive = s.hands.some((h) => handTotal(h.cards).total <= 21);
  const naturalEnd = s.hands.length === 1 && s.hands[0].cards.length === 2 && (dealerBJ || isBlackjack(s.hands[0].cards)) && !s.split;
  if (anyAlive && !naturalEnd) {
    while (true) {
      const t = handTotal(s.dealer);
      if (t.total >= 17) break; // se planta con 17 blando
      s.dealer.push(draw(s, cardAt));
    }
  }
  const dealerTotal = handTotal(s.dealer).total;
  let total = 0;
  for (const h of s.hands) {
    const t = handTotal(h.cards).total;
    const natural = !s.split && isBlackjack(h.cards);
    if (t > 21) { h.result = 'bust'; h.payout = 0; }
    else if (natural && !dealerBJ) { h.result = 'blackjack'; h.payout = Math.floor((h.bet * bjM100) / 100); }
    else if (dealerBJ && !natural) { h.result = 'lose'; h.payout = 0; }
    else if (natural && dealerBJ) { h.result = 'push'; h.payout = h.bet; }
    else if (dealerTotal > 21 || t > dealerTotal) { h.result = 'win'; h.payout = Math.floor((h.bet * winM100) / 100); }
    else if (t === dealerTotal) { h.result = 'push'; h.payout = h.bet; }
    else { h.result = 'lose'; h.payout = 0; }
    total += h.payout;
  }
  return total;
}

/**
 * Pagos del blackjack calculados en forma exacta con la mejor estrategia posible (mazo infinito, reglas de este juego):
 * [RTP real en puntos básicos (redondeado hacia arriba), mano ganada, blackjack]. Se elige el par más alto cuyo RTP real
 * no pasa el configurado, así ni jugando perfecto se cobra más de lo que fija el admin.
 */
export const BJ_TABLE: ReadonlyArray<readonly [number, number, number]> = [
  [8303, 165, 205], [8308, 165, 206], [8344, 166, 205], [8348, 166, 206], [8353, 166, 207], [8388, 167, 206], [8392, 167, 207], [8397, 167, 208],
  [8441, 168, 208], [8446, 168, 209], [8450, 168, 210], [8485, 169, 209], [8490, 169, 210], [8494, 169, 211], [8536, 170, 210], [8541, 170, 211],
  [8545, 170, 212], [8580, 171, 211], [8585, 171, 212], [8589, 171, 213], [8629, 172, 213], [8633, 172, 214], [8637, 172, 215], [8673, 173, 214],
  [8677, 173, 215], [8682, 173, 216], [8718, 174, 215], [8722, 174, 216], [8726, 174, 217], [8764, 175, 216], [8768, 175, 217], [8772, 175, 218],
  [8817, 176, 218], [8821, 176, 219], [8826, 176, 220], [8861, 177, 219], [8866, 177, 220], [8870, 177, 221], [8914, 178, 220], [8919, 178, 221],
  [8923, 178, 222], [8959, 179, 221], [8964, 179, 222], [8968, 179, 223], [9008, 180, 223], [9012, 180, 224], [9017, 180, 225], [9053, 181, 224],
  [9057, 181, 225], [9061, 181, 226], [9099, 182, 225], [9103, 182, 226], [9107, 182, 227], [9149, 183, 226], [9153, 183, 227], [9157, 183, 228],
  [9199, 184, 228], [9204, 184, 229], [9208, 184, 230], [9245, 185, 229], [9249, 185, 230], [9253, 185, 231], [9289, 186, 230], [9294, 186, 231],
  [9298, 186, 232], [9337, 187, 231], [9341, 187, 232], [9345, 187, 233], [9388, 188, 233], [9393, 188, 234], [9397, 188, 235], [9442, 189, 234],
  [9446, 189, 235], [9450, 189, 236], [9487, 190, 235], [9491, 190, 236], [9495, 190, 237], [9533, 191, 236], [9537, 191, 237], [9541, 191, 238],
  [9582, 192, 238], [9586, 192, 239], [9590, 192, 240], [9627, 193, 239], [9631, 193, 240], [9635, 193, 241], [9672, 194, 240], [9676, 194, 241],
  [9681, 194, 242], [9719, 195, 241], [9723, 195, 242], [9727, 195, 243], [9768, 196, 243], [9772, 196, 244], [9776, 196, 245], [9813, 197, 244],
  [9817, 197, 245], [9821, 197, 246], [9858, 198, 245], [9862, 198, 246], [9866, 198, 247], [9902, 199, 246], [9906, 199, 247], [9910, 199, 248],
  [9951, 200, 248], [9955, 200, 249], [9959, 200, 250],
];

/** Pagos (centésimas) de mano ganada y de blackjack para un RTP objetivo. Los empates devuelven la apuesta. */
export function bjMultipliers(rtpBps: number): { win: number; blackjack: number } {
  let pick = BJ_TABLE[0];
  for (const r of BJ_TABLE) if (r[0] <= rtpBps) pick = r;
  return { win: pick[1], blackjack: pick[2] };
}

/** Vista para el navegador: la carta tapada del crupier no sale del servidor hasta el final. */
export function bjPublic(s: BJState) {
  return {
    phase: s.phase,
    dealer: s.phase === 'done' ? s.dealer : [s.dealer[0], null],
    dealerTotal: s.phase === 'done' ? handTotal(s.dealer).total : handTotal([s.dealer[0]]).total,
    hands: s.hands.map((h) => ({ cards: h.cards, bet: h.bet, doubled: h.doubled, total: handTotal(h.cards).total, soft: handTotal(h.cards).soft, result: h.result ?? null, payout: h.payout ?? null })),
    active: s.active,
    actions: bjActions(s),
  };
}
