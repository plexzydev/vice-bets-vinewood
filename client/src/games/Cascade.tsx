import { useEffect, useRef, useState } from 'react';
import { post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { payoutFor } from '../../../shared/money';
import { CASCADE_LABELS, CASCADE_SYMBOLS, type CascadeStep, type CascadeSymbol } from '../../../shared/games/cascade';
import { CascadeGem } from './cascadeArt';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, type BetSummary, type FairRef, type Outcome } from './shell';

interface Tile { k: number; sym: CascadeSymbol; r: number; c: number; win?: boolean; pop?: boolean; enter?: boolean; delay?: number }
interface Result { steps: CascadeStep[]; final: CascadeSymbol[]; m100: number; capped: boolean }
interface Paytable { table: Record<CascadeSymbol, number[]>; sizes: number[]; labels: Record<CascadeSymbol, string>; cap: number }

const N = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Columnas de la tabla que se muestra (tamaño de grupo → índice en la tabla). */
const SHOW = [{ label: '5', i: 0 }, { label: '8', i: 3 }, { label: '15+', i: 10 }];
const START: CascadeSymbol[] = ['RUBY', 'TOPAZ', 'EMERALD', 'SAPPHIRE', 'AMETHYST', 'SAPPHIRE', 'DIAMOND', 'TOPAZ', 'CROWN', 'EMERALD', 'AMETHYST', 'EMERALD', 'RUBY', 'TOPAZ', 'SAPPHIRE', 'TOPAZ', 'CROWN', 'SAPPHIRE', 'AMETHYST', 'RUBY', 'EMERALD', 'AMETHYST', 'TOPAZ', 'DIAMOND', 'TOPAZ'];

let keySeq = 1;
const tilesOf = (grid: readonly CascadeSymbol[], extra?: (r: number, c: number) => Partial<Tile>): Tile[] =>
  grid.map((sym, i) => ({ k: keySeq++, sym, r: Math.floor(i / N), c: i % N, ...extra?.(Math.floor(i / N), i % N) }));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

export default function CascadeGame() {
  const entry = useEntry('cascada');
  const [amount, setAmount] = useDefaultAmount(entry);
  const pay = (entry?.paytable ?? null) as Paytable | null;
  const [tiles, setTilesState] = useState<Tile[]>(() => tilesOf(START));
  const tilesRef = useRef(tiles);
  // Siempre se calcula sobre el último tablero (sin efectos dentro del setState)
  const setTiles = (v: Tile[] | ((t: Tile[]) => Tile[])) => {
    tilesRef.current = typeof v === 'function' ? v(tilesRef.current) : v;
    setTilesState(tilesRef.current);
  };
  const [busy, setBusy] = useState(false);
  const [fast, setFast] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const [running, setRunning] = useState<{ m100: number; step: number } | null>(null);
  const [labels, setLabels] = useState<{ k: string; x: number; y: number; text: string }[]>([]);
  const [hitSyms, setHitSyms] = useState<Set<CascadeSymbol>>(new Set());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const speed = fast ? 0.45 : 1;
  const wait = (ms: number) => sleep(ms * speed);

  /**
   * El tablero en pantalla tiene que ser exactamente el del servidor. Si alguna ficha no coincide
   * (por ejemplo, una animación cortada), se corrige antes de mostrar premios.
   */
  function sync(grid: readonly CascadeSymbol[]) {
    const t = tilesRef.current;
    const byPos = new Map(t.filter((x) => x.r >= 0 && x.r < N && !x.pop).map((x) => [x.r * N + x.c, x]));
    const ok = byPos.size === N * N && grid.every((sym, i) => byPos.get(i)?.sym === sym);
    if (ok) return;
    setTiles(grid.map((sym, i) => {
      const old = byPos.get(i);
      return old ? { ...old, sym, win: false, pop: false, enter: false } : { k: keySeq++, sym, r: Math.floor(i / N), c: i % N };
    }));
  }

  async function dropIn(grid: readonly CascadeSymbol[]) {
    setTiles((t) => t.map((x) => ({ ...x, r: x.r + N + 1, delay: (N - 1 - x.r) * 25 + x.c * 15, enter: false, win: false, pop: false })));
    await wait(330);
    setTiles(tilesOf(grid, (r, c) => ({ r: r - N - 1, enter: true, delay: 0 })));
    await frame();
    setTiles((t) => t.map((x) => ({ ...x, r: x.r + N + 1, delay: x.c * 55 + (N - 1 - (x.r + N + 1)) * 30 })));
    await wait(560);
  }

  async function playSteps(r: Result, n: number) {
    let total = 0;
    for (let k = 0; k < r.steps.length; k++) {
      if (!alive.current) return;
      const st = r.steps[k];
      sync(st.grid);
      const cells = new Set(st.groups.flatMap((g) => g.cells));
      setTiles((t) => t.map((x) => ({ ...x, win: cells.has(x.r * N + x.c), delay: 0 })));
      setHitSyms(new Set(st.groups.map((g) => g.sym)));
      total += st.groups.reduce((s, g) => s + g.m100, 0);
      setRunning({ m100: total, step: k + 1 });
      setLabels(st.groups.map((g, i) => {
        const cx = g.cells.reduce((s, c) => s + (c % N), 0) / g.cells.length;
        const cy = g.cells.reduce((s, c) => s + Math.floor(c / N), 0) / g.cells.length;
        return { k: `${k}-${i}`, x: ((cx + 0.5) / N) * 100, y: ((cy + 0.5) / N) * 100, text: money(payoutFor(n, g.m100)) };
      }));
      await wait(950);
      setTiles((t) => t.map((x) => (x.win ? { ...x, pop: true } : x)));
      await wait(260);
      setLabels([]);
      // Caída: lo que queda baja, y entra lo nuevo desde arriba
      const nextGrid = r.steps[k + 1]?.grid ?? r.final;
      const out: Tile[] = [];
      const freshPerCol: number[] = [];
      for (let c = 0; c < N; c++) {
        const keep = tilesRef.current.filter((x) => x.c === c && !x.pop).sort((a, b) => a.r - b.r);
        const nNew = N - keep.length;
        freshPerCol[c] = nNew;
        keep.forEach((x, i) => out.push({ ...x, r: nNew + i, win: false, delay: c * 30 }));
        for (let i = 0; i < nNew; i++) out.push({ k: keySeq++, sym: nextGrid[i * N + c], r: i - nNew, c, enter: true, delay: 0 });
      }
      setTiles(out);
      await frame();
      setTiles((t) => t.map((x) => (x.enter && x.r < 0 ? { ...x, r: x.r + freshPerCol[x.c], delay: x.c * 30 + 60 } : x)));
      await wait(480);
      setTiles((t) => t.map((x) => ({ ...x, enter: false })));
    }
    sync(r.final);
    setHitSyms(new Set());
  }

  async function spin() {
    if (busy || !needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    setRunning(null);
    setLabels([]);
    try {
      const r = await post<{ bet: BetSummary; result: Result; balance: number; fair: FairRef }>('/api/games/cascada/spin', { amount: n });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      setFair(r.fair);
      await dropIn(r.result.steps[0]?.grid ?? r.result.final);
      sync(r.result.steps[0]?.grid ?? r.result.final);
      await playSteps(r.result, n);
      done();
      const falls = r.result.steps.length;
      setOutcome(outcomeOf(r.bet, falls > 1 ? `${falls} caídas` : undefined));
      setRecent((x) => [{ label: r.result.m100 ? mult(r.result.m100) : '0x', win: r.bet.payout > r.bet.amount }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy} />
          <PlayButton busy={busy} disabled={!entry?.enabled} onClick={spin}>Girar</PlayButton>
          <label className="check-row"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Animación rápida</label>
          <div className="stack-sm">
            <div className="kv"><span>Esta tirada</span><b className={running && running.m100 > 0 ? 'win' : ''}>{running ? money(payoutFor(parseAmount(amount) ?? 0, running.m100)) : '—'}</b></div>
            <div className="kv"><span>Caídas</span><b>{running ? running.step : '—'}</b></div>
          </div>
          <div className="grow" />
          {pay && (
            <div className="cas-pay" style={{ ['--cols' as string]: 3 }} aria-label="Tabla de pagos">
              <div className="cas-pay-head"><span>Grupo de</span>{SHOW.map((s) => <b key={s.label}>{s.label}</b>)}</div>
              {[...CASCADE_SYMBOLS].reverse().map((s) => (
                <div key={s} className={`cas-pay-row ${hitSyms.has(s) ? 'hit' : ''}`}>
                  <span className="cas-pay-sym"><svg viewBox="0 0 100 100" width="22" height="22"><CascadeGem sym={s} /></svg>{CASCADE_LABELS[s]}</span>
                  {SHOW.map((c) => <b key={c.label}>{mult(Math.min(pay.table[s][c.i], pay.cap))}</b>)}
                </div>
              ))}
              <p className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>Multiplicadores sobre la apuesta. Tope por tirada: {mult(pay.cap)}.</p>
            </div>
          )}
        </>
      }
      stage={
        <StageBox>
          <div className="cas-wrap">
            <div className={`cas-board ${fast ? 'fast' : ''} ${labels.length ? 'showing' : ''}`} role="img" aria-label="Tablero de 5 por 5">
              <div className="cas-cells" aria-hidden="true">{Array.from({ length: 25 }, (_, i) => <i key={i} />)}</div>
              {tiles.map((t) => (
                <div key={t.k} className={`cas-tile ${t.win ? 'win' : ''} ${t.pop ? 'pop' : ''} ${t.enter ? 'enter' : ''}`}
                  style={{ transform: `translate(${t.c * 100}%, ${t.r * 100}%)`, transitionDelay: `${(t.delay ?? 0) * speed}ms` }}>
                  <div className="cas-gem"><svg viewBox="0 0 100 100"><CascadeGem sym={t.sym} /></svg></div>
                </div>
              ))}
              {labels.map((l) => <span key={l.k} className="cas-label" style={{ left: `${l.x}%`, top: `${l.y}%` }}>{l.text}</span>)}
            </div>
          </div>
          <ResultBanner outcome={outcome} />
        </StageBox>
      }
      foot={<Recent items={recent} />}
    />
  );
}
