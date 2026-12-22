/**
 * Verificador en el navegador: recalcula una apuesta con las semillas, usando WebCrypto
 * y exactamente las mismas funciones de juego que usa el servidor (carpeta shared/).
 */
import { floatList, floatsFromBytes, hmacMessage } from '../../../shared/fair';
import { diceRoll } from '../../../shared/games/dice';
import { rouletteSpin, rouletteColor } from '../../../shared/games/roulette';
import { plinkoBucket, plinkoPath, type PlinkoRisk } from '../../../shared/games/plinko';
import { slotStops } from '../../../shared/games/slots';
import { baccaratDeal } from '../../../shared/games/baccarat';
import { CASCADE_LABELS, cascadeEvaluate } from '../../../shared/games/cascade';
import { LINE_LABELS, linesStops, linesWindow } from '../../../shared/games/lines';
import { minePositions } from '../../../shared/games/mines';
import { SC_COLS, SC_ROWS, SCATTER_VERSIONS, scatterEvaluate, scatterVersionOf, type ScResult } from '../../../shared/games/scatter';
import { CHICKEN_LEVELS, chickenCrash, isChickenLevel, type ChickenLevel } from '../../../shared/games/chicken';
import { pokerDeck } from '../../../shared/games/poker';
import { drawInfinite } from '../../../shared/cards';
import { crashPoint } from '../../../shared/games/crash';
import { mult } from './format';
import type { GameId } from '../../../shared/catalog';

const enc = new TextEncoder();

export async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function floatsFor(serverSeed: string, clientSeed: string, nonce: number, count: number): Promise<number[]> {
  const key = await crypto.subtle.importKey('raw', enc.encode(serverSeed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const out: number[] = [];
  for (let round = 0; out.length < count; round++) {
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(hmacMessage(clientSeed, nonce, round)));
    out.push(...floatsFromBytes(new Uint8Array(sig)));
  }
  return out;
}

export interface VerifyInput { game: GameId; serverSeed: string; clientSeed: string; nonce: number; params?: any; rtpBps?: number }

/** Devuelve una descripción legible del resultado que dan las semillas. */
export async function verifyBet(v: VerifyInput): Promise<{ hash: string; lines: string[] }> {
  const hash = await sha256hex(v.serverSeed);
  // Cascada puede necesitar muchos números (cada caída trae símbolos nuevos)
  const f = await floatsFor(v.serverSeed, v.clientSeed, v.nonce, v.game === 'cascada' ? 1100 : 64);
  const next = floatList(f);
  const lines: string[] = [];
  switch (v.game) {
    case 'dados': {
      const [a, b] = diceRoll(next);
      lines.push(`Dados: ${a} y ${b} (suma ${a + b})`);
      break;
    }
    case 'ruleta': {
      const n = rouletteSpin(next);
      lines.push(`Número: ${n} (${{ red: 'rojo', black: 'negro', green: 'verde' }[rouletteColor(n)]})`);
      break;
    }
    case 'plinko': {
      const rows = Number(v.params?.rows ?? 12);
      const path = plinkoPath(next, rows);
      lines.push(`Filas: ${rows}${v.params?.risk ? ` · riesgo ${({ low: 'bajo', medium: 'medio', high: 'alto' } as Record<PlinkoRisk, string>)[v.params.risk as PlinkoRisk]}` : ''}`);
      lines.push(`Camino: ${path.map((p) => (p ? 'D' : 'I')).join(' ')}`);
      lines.push(`Casillero: ${plinkoBucket(path)} (contando desde 0 a la izquierda)`);
      break;
    }
    case 'tragamonedas': {
      lines.push(`Paradas de los rodillos: ${slotStops(next).join(', ')}`);
      break;
    }
    case 'cascada': {
      // El tablero no depende del RTP; los premios sí, por eso se muestran los grupos y no el monto.
      const r = cascadeEvaluate(next, v.rtpBps ?? 9600);
      const row = (g: readonly string[], i: number) => g.slice(i * 5, i * 5 + 5).map((s) => CASCADE_LABELS[s as keyof typeof CASCADE_LABELS].slice(0, 3)).join(' ');
      const first = r.steps[0]?.grid ?? r.final;
      lines.push('Tablero inicial (fila por fila):');
      for (let i = 0; i < 5; i++) lines.push(`  ${row(first, i)}`);
      if (r.steps.length === 0) lines.push('Sin grupos de 5 o más: no paga.');
      r.steps.forEach((st, k) => lines.push(`Caída ${k + 1}: ${st.groups.map((g) => `${g.cells.length} × ${CASCADE_LABELS[g.sym]}`).join(', ')}`));
      break;
    }
    case 'rodillos': {
      const stops = linesStops(next);
      const w = linesWindow(stops);
      lines.push(`Paradas de los rodillos: ${stops.join(', ')}`);
      for (let row = 0; row < 3; row++) lines.push(`  Fila ${row + 1}: ${w.map((reel) => LINE_LABELS[reel[row]]).join(' · ')}`);
      break;
    }
    case 'huerta':
    case 'boveda': {
      // Las caídas y las tiradas gratis usan una cantidad variable de números: se piden más hasta que alcancen.
      const version = scatterVersionOf(v.params);
      let r: ScResult | null = null;
      for (let n = 2048; !r; n *= 4) {
        const more = await floatsFor(v.serverSeed, v.clientSeed, v.nonce, n);
        try { r = scatterEvaluate(v.game, floatList(more), v.rtpBps ?? 9600, version); } catch (e) { if (n > 600_000) throw e; }
      }
      const cfg = SCATTER_VERSIONS[version][v.game];
      lines.push(`Tabla de pagos: versión ${version}`);
      const nameOf = (c: string) => (c === 'Z' ? (v.game === 'huerta' ? 'Sol' : 'Caja fuerte') : c.startsWith('x') ? `${c.slice(1)}x` : cfg.symbols.find((x) => x.code === c)?.name ?? c);
      const first = r.spin.steps[0]?.grid ?? r.spin.final;
      lines.push('Tablero inicial (fila por fila):');
      for (let i = 0; i < SC_ROWS; i++) lines.push(`  ${first.slice(i * SC_COLS, i * SC_COLS + SC_COLS).map((c) => nameOf(c).slice(0, 4)).join(' · ')}`);
      if (r.spin.steps.length === 0) lines.push('Ningún símbolo 8 o más veces.');
      r.spin.steps.forEach((st, k) => lines.push(`Caída ${k + 1}: ${st.wins.map((w) => `${w.count} × ${nameOf(w.sym)}`).join(', ')}`));
      if (r.spin.mult) lines.push(`Multiplicador: ${r.spin.mult}x`);
      if (r.spin.scatters >= 4) lines.push(`${r.spin.scatters} × ${nameOf('Z')}: ${r.free.length} tiradas gratis`);
      r.free.forEach((fs, k) => lines.push(`  Gratis ${k + 1}: ${fs.steps.length ? `${fs.steps.length} caída(s)` : 'sin premio'}${fs.mult ? ` · ${fs.mult}x` : ''}`));
      lines.push(`Total: ${mult(r.m100)}${r.capped ? ' (tope)' : ''}`);
      break;
    }
    case 'pollito': {
      const level: ChickenLevel = isChickenLevel(v.params?.level) ? v.params.level : 'medio';
      const crash = chickenCrash(next, level);
      lines.push(`Dificultad: ${CHICKEN_LEVELS[level].name} (${CHICKEN_LEVELS[level].lanes} carriles)`);
      lines.push(crash === null ? 'Ningún auto: podía cruzar la calle entera.' : `El auto pasa por el carril ${crash + 1}: podía cruzar ${crash} sin problema.`);
      break;
    }
    case 'baccarat': {
      const o = baccaratDeal(next);
      lines.push(`Punto: ${o.player.join(' ')} = ${o.playerTotal}`);
      lines.push(`Banca: ${o.banker.join(' ')} = ${o.bankerTotal}`);
      lines.push(`Resultado: ${{ player: 'gana Punto', banker: 'gana Banca', tie: 'empate' }[o.winner]}`);
      break;
    }
    case 'minas': {
      const mines = Number(v.params?.mines ?? 3);
      const pos = minePositions(floatList(f.slice(0, 24)), mines);
      lines.push(`Minas (${mines}) en las casillas: ${pos.map((p) => p + 1).join(', ')}`);
      break;
    }
    case 'poker': {
      const deck = pokerDeck(floatList(f.slice(0, 51)));
      lines.push(`Mano inicial: ${deck.slice(0, 5).join(' ')}`);
      lines.push(`Cartas de reemplazo, en orden: ${deck.slice(5, 10).join(' ')}`);
      break;
    }
    case 'blackjack': {
      lines.push(`Primeras cartas del mazo: ${f.slice(0, 12).map(drawInfinite).join(' ')}`);
      lines.push('Orden: jugador, crupier, jugador, crupier; después las cartas pedidas.');
      break;
    }
    case 'crash': {
      if (!v.rtpBps) { lines.push('Falta el RTP de la apuesta para calcular el punto de explosión.'); break; }
      lines.push(`Punto de explosión: ${mult(crashPoint(floatList([f[0]]), v.rtpBps))}`);
      break;
    }
  }
  return { hash, lines };
}
