/** Catálogo de juegos. El id coincide con la miniatura assets/thumbs/<id>.webp (minas y crash tienen portada 2D). */
export const GAME_IDS = ['ruleta', 'blackjack', 'poker', 'baccarat', 'dados', 'plinko', 'tragamonedas', 'huerta', 'boveda', 'pollito', 'cascada', 'rodillos', 'minas', 'crash'] as const;
export type GameId = (typeof GAME_IDS)[number];

export interface GameInfo {
  id: GameId;
  name: string;
  tagline: string;
  category: 'mesa' | 'cartas' | 'originales';
  scene: '3d' | '2d';
  /** Ya no se juega: sigue en el historial y se puede verificar, pero no acepta apuestas ni aparece en el casino. */
  retired?: true;
}

export const GAMES: GameInfo[] = [
  { id: 'ruleta', name: 'Ruleta', tagline: 'Europea, un solo cero', category: 'mesa', scene: '3d' },
  { id: 'blackjack', name: 'Blackjack', tagline: 'Paga 3 a 2', category: 'cartas', scene: '3d' },
  { id: 'poker', name: 'Póker', tagline: 'Jacks or Better', category: 'cartas', scene: '3d' },
  { id: 'baccarat', name: 'Baccarat', tagline: 'Punto, banca o empate', category: 'cartas', scene: '3d' },
  { id: 'dados', name: 'Dados', tagline: 'Dos dados, apostá a la suma', category: 'mesa', scene: '3d' },
  { id: 'plinko', name: 'Plinko', tagline: 'De 8 a 16 filas', category: 'originales', scene: '3d' },
  { id: 'tragamonedas', name: 'Tragamonedas', tagline: 'Tres rodillos clásicos', category: 'originales', scene: '3d' },
  { id: 'huerta', name: 'Huerta', tagline: '6 × 5, paga en cualquier lugar', category: 'originales', scene: '2d' },
  { id: 'boveda', name: 'Bóveda', tagline: '6 × 5 con fichas multiplicadoras', category: 'originales', scene: '2d' },
  { id: 'pollito', name: 'Pollito', tagline: 'Cruzá la calle y retirate a tiempo', category: 'originales', scene: '2d' },
  { id: 'minas', name: 'Minas', tagline: 'Retirá antes de pisar una', category: 'originales', scene: '2d' },
  { id: 'crash', name: 'Crash', tagline: 'Retirá antes de que explote', category: 'originales', scene: '2d' },
  // Retirados el 20/12/2026 (reemplazados por Huerta y Bóveda)
  { id: 'cascada', name: 'Cascada', tagline: '5 × 5, grupos de 5 o más', category: 'originales', scene: '2d', retired: true },
  { id: 'rodillos', name: 'Rodillos', tagline: '5 rodillos y 20 líneas', category: 'originales', scene: '2d', retired: true },
];

/** Juegos que se pueden jugar (sin los retirados). */
export const ACTIVE_GAMES = GAMES.filter((g) => !g.retired);
export const isRetired = (id: GameId) => !!GAMES.find((g) => g.id === id)?.retired;

export interface GameSettings {
  game: GameId;
  enabled: boolean;
  /** Nivel VIP mínimo para jugarlo (0 = todos). */
  minVip: number;
  rtpBps: number;
  minBet: number;
  maxBet: number;
  maxPayout: number;
}

export const DEFAULT_RTP: Record<GameId, number> = {
  ruleta: 9900, blackjack: 9900, poker: 9800, baccarat: 9894, dados: 9800, plinko: 9800, tragamonedas: 9600, huerta: 9600, boveda: 9600, pollito: 9800, cascada: 9600, rodillos: 9600, minas: 9800, crash: 9700,
};

export function isGameId(x: unknown): x is GameId {
  return typeof x === 'string' && (GAME_IDS as readonly string[]).includes(x);
}
