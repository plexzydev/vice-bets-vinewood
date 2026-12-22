import { FULL_DECK, rankOf, suitOf, type CardCode } from '../cards.js';
import { shuffle, type FloatSource } from '../fair.js';

/** Póker de video "Jacks or Better" (tabla 9/6). Mazo de 52 mezclado con la semilla; los reemplazos salen en orden. */
export type PokerHand =
  | 'ROYAL_FLUSH' | 'STRAIGHT_FLUSH' | 'FOUR_KIND' | 'FULL_HOUSE' | 'FLUSH' | 'STRAIGHT' | 'THREE_KIND' | 'TWO_PAIR' | 'JACKS_OR_BETTER';

export const POKER_BASE: Record<PokerHand, number> = {
  ROYAL_FLUSH: 80000, STRAIGHT_FLUSH: 5000, FOUR_KIND: 2500, FULL_HOUSE: 900, FLUSH: 600,
  STRAIGHT: 400, THREE_KIND: 300, TWO_PAIR: 200, JACKS_OR_BETTER: 100,
};
export const POKER_LABELS: Record<PokerHand, string> = {
  ROYAL_FLUSH: 'Escalera real', STRAIGHT_FLUSH: 'Escalera de color', FOUR_KIND: 'Póker', FULL_HOUSE: 'Full',
  FLUSH: 'Color', STRAIGHT: 'Escalera', THREE_KIND: 'Pierna', TWO_PAIR: 'Doble par', JACKS_OR_BETTER: 'Par de J o más',
};
/** RTP de la tabla 9/6 con estrategia óptima. */
export const POKER_BASE_RTP_BPS = 9954;

/** Parte del RTP que aporta el par de J o más con estrategia óptima (21,46% de 99,54%). */
export const POKER_JACKS_SHARE_BPS = 2146;

/**
 * Tabla de pagos para el RTP pedido. El par de J o más siempre devuelve lo apostado (1x): ganar una mano
 * nunca te deja con menos de lo que pusiste. La ventaja de la casa sale de escalar las demás manos.
 */
export function pokerPaytable(rtpBps: number): Record<PokerHand, number> {
  const out = {} as Record<PokerHand, number>;
  const f = (rtpBps - POKER_JACKS_SHARE_BPS) / (POKER_BASE_RTP_BPS - POKER_JACKS_SHARE_BPS);
  for (const k of Object.keys(POKER_BASE) as PokerHand[]) out[k] = k === 'JACKS_OR_BETTER' ? POKER_BASE[k] : Math.floor(POKER_BASE[k] * f);
  return out;
}

const ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export function evaluatePoker(cards: CardCode[]): PokerHand | null {
  const ranks = cards.map((c) => ORDER.indexOf(rankOf(c))).sort((a, b) => a - b);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const unique = counts.size === 5;
  const wheel = unique && ranks.join(',') === '0,1,2,3,12';
  const straight = unique && (ranks[4] - ranks[0] === 4 || wheel);
  if (straight && flush) return ranks[0] === 8 ? 'ROYAL_FLUSH' : 'STRAIGHT_FLUSH';
  if (groups[0] === 4) return 'FOUR_KIND';
  if (groups[0] === 3 && groups[1] === 2) return 'FULL_HOUSE';
  if (flush) return 'FLUSH';
  if (straight) return 'STRAIGHT';
  if (groups[0] === 3) return 'THREE_KIND';
  if (groups[0] === 2 && groups[1] === 2) return 'TWO_PAIR';
  if (groups[0] === 2) {
    const pair = [...counts.entries()].find(([, n]) => n === 2)![0];
    if (pair >= 9) return 'JACKS_OR_BETTER';
  }
  return null;
}

export function pokerDeck(next: FloatSource): CardCode[] {
  return shuffle(FULL_DECK, next);
}

/** Cambia las cartas no retenidas por las siguientes del mazo, en orden. */
export function pokerDraw(deck: CardCode[], held: boolean[]): CardCode[] {
  const hand = deck.slice(0, 5);
  let k = 5;
  return hand.map((c, i) => (held[i] ? c : deck[k++]));
}
