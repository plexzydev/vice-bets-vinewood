export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];
/** Código de carta igual al nombre del nodo sin el prefijo: 'AS', '10H', 'QC'. */
export type CardCode = string;

export function cardFromIndex(i: number): CardCode {
  return RANKS[i % 13] + SUITS[Math.floor(i / 13)];
}

export function rankOf(code: CardCode): Rank {
  return code.slice(0, -1) as Rank;
}

export function suitOf(code: CardCode): Suit {
  return code.slice(-1) as Suit;
}

/** Mazo infinito: cada carta sale de un número independiente (como Stake). */
export function drawInfinite(f: number): CardCode {
  return cardFromIndex(Math.floor(f * 52));
}

export const FULL_DECK: CardCode[] = Array.from({ length: 52 }, (_, i) => cardFromIndex(i));
