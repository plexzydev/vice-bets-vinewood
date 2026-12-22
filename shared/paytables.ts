import type { GameId } from './catalog.js';
import { rouletteMultiplier } from './games/roulette.js';
import { PLINKO_MAX_ROWS, PLINKO_MIN_ROWS, PLINKO_RISKS, plinkoTable } from './games/plinko.js';
import { SLOT_PRIZE_LABELS, slotPaytable } from './games/slots.js';
import { baccaratMultipliers } from './games/baccarat.js';
import { CASCADE_CAP_M100, CASCADE_LABELS, CASCADE_SIZES, cascadePaytable } from './games/cascade.js';
import { LINE_LABELS, LINES_CAP_M100, linesPaytable } from './games/lines.js';
import { bjMultipliers } from './games/blackjack.js';
import { SC_CAP_M100, SCATTER_CONFIGS, scatterPaytable } from './games/scatter.js';
import { CHICKEN_LEVEL_IDS, chickenLadder } from './games/chicken.js';
import { pokerPaytable } from './games/poker.js';

/** Tabla de pagos que ve el jugador para un RTP dado. El servidor y el cliente usan la misma. */
export function paytableFor(game: GameId, r: number, slotStrip?: unknown): unknown {
  if (game === 'ruleta') return { straight: rouletteMultiplier('n0', r), dozen: rouletteMultiplier('dozen1', r), even: rouletteMultiplier('red', r) };
  if (game === 'plinko') {
    const t: Record<string, number[]> = {};
    for (let rows = PLINKO_MIN_ROWS; rows <= PLINKO_MAX_ROWS; rows++) for (const risk of PLINKO_RISKS) t[`${rows}:${risk}`] = plinkoTable(rows, risk, r);
    return t;
  }
  if (game === 'tragamonedas') return { strip: slotStrip, prizes: slotPaytable(slotStrip as any, r), labels: SLOT_PRIZE_LABELS };
  if (game === 'cascada') return { table: cascadePaytable(r), sizes: CASCADE_SIZES, labels: CASCADE_LABELS, cap: CASCADE_CAP_M100 };
  if (game === 'rodillos') return { table: linesPaytable(r), labels: LINE_LABELS, lines: 20, cap: LINES_CAP_M100 };
  if (game === 'huerta' || game === 'boveda') {
    const cfg = SCATTER_CONFIGS[game];
    return { table: scatterPaytable(cfg, r), symbols: cfg.symbols, cap: SC_CAP_M100, freeSpins: cfg.freeSpins, retrigger: cfg.retrigger, multValues: cfg.multValues, accumulate: cfg.accumulate };
  }
  if (game === 'pollito') return Object.fromEntries(CHICKEN_LEVEL_IDS.map((l) => [l, chickenLadder(l, r)]));
  if (game === 'baccarat') return baccaratMultipliers(r);
  if (game === 'blackjack') return bjMultipliers(r);
  if (game === 'poker') return pokerPaytable(r);
  return null;
}
