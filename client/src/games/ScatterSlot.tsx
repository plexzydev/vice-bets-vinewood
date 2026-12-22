import { useEffect, useRef, useState } from 'react';
import { post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { payoutFor } from '../../../shared/money';
import { SC_COLS, SC_ROWS, multValue, type ScResult, type ScSpin, type ScatterGame } from '../../../shared/games/scatter';
import { ScatterSymbol, SCATTER_NAME } from './scatterArt';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, type BetSummary, type FairRef, type Outcome } from './shell';

interface Tile { k: number; code: string; r: number; c: number; win?: boolean; pop?: boolean; enter?: boolean; glow?: boolean; delay?: number }
interface Paytable { table: Record<string, number[]>; symbols: { code: string; name: string }[]; cap: number; freeSpins: number; retrigger: { min: number; spins: number }; multValues: number[]; accumulate: boolean }

const C = SC_COLS, R = SC_ROWS;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
let keySeq = 1;
const tilesOf = (grid: readonly string[], extra?: (r: number, c: number) => Partial<Tile>): Tile[] =>
  grid.map((code, i) => ({ k: keySeq++, code, r: Math.floor(i / C), c: i % C, ...extra?.(Math.floor(i / C), i % C) }));

const START: Record<ScatterGame, string[]> = {
  huerta: ['L', 'U', 'M', 'B', 'C', 'S', 'N', 'B', 'F', 'L', 'U', 'M', 'C', 'A', 'U', 'N', 'Z', 'L', 'B', 'S', 'L', 'C', 'M', 'U', 'M', 'L', 'B', 'N', 'F', 'C'],
  boveda: ['R', 'V', 'I', 'A', 'N', 'L', 'W', 'A', 'D', 'R', 'V', 'I', 'N', 'M', 'V', 'W', 'Z', 'R', 'A', 'L', 'R', 'N', 'x5', 'V', 'I', 'R', 'A', 'W', 'D', 'N'],
};
const TIERS = ['8–9', '10–11', '12+'];

function ScatterSlot({ game }: { game: ScatterGame }) {
  const entry = useEntry(game);
  const [amount, setAmount] = useDefaultAmount(entry);
  const pay = (entry?.paytable ?? null) as Paytable | null;
  const [tiles, setTilesState] = useState<Tile[]>(() => tilesOf(START[game]));
  const tilesRef = useRef(tiles);
  const setTiles = (v: Tile[] | ((t: Tile[]) => Tile[])) => {
    tilesRef.current = typeof v === 'function' ? v(tilesRef.current) : v;
    setTilesState(tilesRef.current);
  };
  const [busy, setBusy] = useState(false);
  const [fast, setFast] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [labels, setLabels] = useState<{ k: string; x: number; y: number; text: string }[]>([]);
  const [hitSyms, setHitSyms] = useState<Set<string>>(new Set());
  const [free, setFree] = useState<{ n: number; of: number; acc: number } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const alive = useRef(true);
  const skip = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const speed = fast ? 0.45 : 1;
  const wait = (ms: number) => (skip.current ? Promise.resolve() : sleep(ms * speed));

  /** El tablero en pantalla tiene que ser exactamente el del servidor. */
  function sync(grid: readonly string[]) {
    const t = tilesRef.current;
    const byPos = new Map(t.filter((x) => x.r >= 0 && x.r < R && !x.pop).map((x) => [x.r * C + x.c, x]));
    const ok = byPos.size === C * R && grid.every((code, i) => byPos.get(i)?.code === code);
    if (ok) return;
    setTiles(grid.map((code, i) => {
      const old = byPos.get(i);
      return old ? { ...old, code, win: false, pop: false, enter: false, glow: false } : { k: keySeq++, code, r: Math.floor(i / C), c: i % C };
    }));
  }

  async function dropIn(grid: readonly string[]) {
    if (skip.current) { setTiles(tilesOf(grid)); return; }
    setTiles((t) => t.map((x) => ({ ...x, r: x.r + R + 1, delay: (R - 1 - x.r) * 22 + x.c * 12, enter: false, win: false, pop: false, glow: false })));
    await wait(300);
    setTiles(tilesOf(grid, (r) => ({ r: r - R - 1, enter: true, delay: 0 })));
    await frame();
    setTiles((t) => t.map((x) => ({ ...x, r: x.r + R + 1, delay: x.c * 45 + (R - 1 - (x.r + R + 1)) * 25 })));
    await wait(520);
  }

  /** Una tirada: caídas, multiplicador y premio. Devuelve el premio de la tirada en centésimas. */
  async function playSpin(s: ScSpin, n: number, before: number) {
    await dropIn(s.steps[0]?.grid ?? s.final);
    sync(s.steps[0]?.grid ?? s.final);
    let run = 0;
    for (let k = 0; k < s.steps.length; k++) {
      if (!alive.current) return;
      const st = s.steps[k];
      sync(st.grid);
      const syms = new Set(st.wins.map((w) => w.sym));
      setTiles((t) => t.map((x) => ({ ...x, win: syms.has(x.code), delay: 0 })));
      setHitSyms(syms);
      run += st.wins.reduce((a, w) => a + w.m100, 0);
      setTotal(before + run);
      setLabels(st.wins.map((w) => {
        const cells = st.grid.map((c, i) => (c === w.sym ? i : -1)).filter((i) => i >= 0);
        const cx = cells.reduce((a, i) => a + (i % C), 0) / cells.length;
        const cy = cells.reduce((a, i) => a + Math.floor(i / C), 0) / cells.length;
        return { k: `${k}-${w.sym}`, x: ((cx + 0.5) / C) * 100, y: ((cy + 0.5) / R) * 100, text: `${w.count} × ${money(payoutFor(n, w.m100))}` };
      }));
      await wait(1000);
      setTiles((t) => t.map((x) => (x.win ? { ...x, pop: true } : x)));
      await wait(260);
      setLabels([]);
      const nextGrid = s.steps[k + 1]?.grid ?? s.final;
      const out: Tile[] = [];
      const fresh: number[] = [];
      for (let c = 0; c < C; c++) {
        const keep = tilesRef.current.filter((x) => x.c === c && !x.pop).sort((a, b) => a.r - b.r);
        const nNew = R - keep.length;
        fresh[c] = nNew;
        keep.forEach((x, i) => out.push({ ...x, r: nNew + i, win: false, delay: c * 28 }));
        for (let i = 0; i < nNew; i++) out.push({ k: keySeq++, code: nextGrid[i * C + c], r: i - nNew, c, enter: true, delay: 0 });
      }
      setTiles(out);
      await frame();
      setTiles((t) => t.map((x) => (x.enter && x.r < 0 ? { ...x, r: x.r + fresh[x.c], delay: x.c * 28 + 50 } : x)));
      await wait(470);
      setTiles((t) => t.map((x) => ({ ...x, enter: false })));
    }
    sync(s.final);
    setHitSyms(new Set());
    if (s.mult > 0) {
      setTiles((t) => t.map((x) => ({ ...x, glow: multValue(x.code) > 0 })));
      setBanner(`${money(payoutFor(n, s.base))} × ${s.mult}`);
      await wait(1300);
      setBanner(null);
      setTiles((t) => t.map((x) => ({ ...x, glow: false })));
    }
    if (s.scatterPay > 0) {
      setTiles((t) => t.map((x) => ({ ...x, glow: x.code === 'Z' })));
      setBanner(`${s.scatters} × ${SCATTER_NAME[game]}: ${money(payoutFor(n, s.scatterPay))}`);
      await wait(1100);
      setBanner(null);
      setTiles((t) => t.map((x) => ({ ...x, glow: false })));
    }
    setTotal(before + s.win);
    return s.win;
  }

  async function spin() {
    if (busy || !needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    skip.current = false;
    setOutcome(null);
    setTotal(null);
    setFree(null);
    setLabels([]);
    try {
      const r = await post<{ bet: BetSummary; result: ScResult; balance: number; fair: FairRef }>(`/api/games/${game}/spin`, { amount: n });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      setFair(r.fair);
      let sum = await playSpin(r.result.spin, n, 0) ?? 0;
      if (r.result.free.length) {
        if (r.result.spin.scatters >= 4) {
          setTiles((t) => t.map((x) => ({ ...x, glow: x.code === 'Z' })));
          setBanner(`${r.result.spin.scatters} × ${SCATTER_NAME[game]}: ${pay?.freeSpins ?? ''} tiradas gratis`);
          await wait(1600);
          setBanner(null);
        }
        let of = pay?.freeSpins ?? r.result.free.length;
        for (let i = 0; i < r.result.free.length && alive.current; i++) {
          const fs = r.result.free[i];
          setFree({ n: i + 1, of: Math.max(of, i + 1), acc: fs.mult });
          sum += (await playSpin(fs, n, sum)) ?? 0;
          if (pay && fs.scatters >= pay.retrigger.min && i < r.result.free.length - 1) {
            of += pay.retrigger.spins;
            setBanner(`+${pay.retrigger.spins} tiradas gratis`);
            await wait(1100);
            setBanner(null);
          }
        }
      }
      if (skip.current) {
        const last = r.result.free.length ? r.result.free[r.result.free.length - 1] : r.result.spin;
        setTiles(tilesOf(last.final));
      }
      setTotal(r.result.m100);
      done();
      const extra = r.result.free.length ? `${r.result.free.length} tiradas gratis` : undefined;
      setOutcome(outcomeOf(r.bet, extra));
      setRecent((x) => [{ label: r.result.m100 ? mult(r.result.m100) : '0x', win: r.bet.payout > r.bet.amount }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      skip.current = false;
      if (alive.current) { setBusy(false); setBanner(null); setLabels([]); }
    }
  }

  const stake = parseAmount(amount) ?? 0;
  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy} />
          <PlayButton busy={busy} disabled={!entry?.enabled} onClick={spin}>Girar</PlayButton>
          {busy ? (
            <button className="btn btn-ghost btn-block" onClick={() => { skip.current = true; }}>Saltar animación</button>
          ) : (
            <label className="check-row"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Animación rápida</label>
          )}
          <div className="stack-sm">
            <div className="kv"><span>Esta jugada</span><b className={total ? 'win' : ''}>{total !== null ? money(payoutFor(stake, total)) : '—'}</b></div>
            <div className="kv"><span>Tiradas gratis</span><b>{free ? `${free.n} de ${free.of}` : '—'}</b></div>
            {game === 'boveda' && <div className="kv"><span>Multiplicador acumulado</span><b>{free && free.acc ? `${free.acc}x` : '—'}</b></div>}
          </div>
          <div className="grow" />
          {pay && (
            <div className="cas-pay" style={{ ['--cols' as string]: 3 }} aria-label="Tabla de pagos">
              <div className="cas-pay-head"><span>Cantidad</span>{TIERS.map((t) => <b key={t}>{t}</b>)}</div>
              {[...pay.symbols].reverse().map((s) => (
                <div key={s.code} className={`cas-pay-row ${hitSyms.has(s.code) ? 'hit' : ''}`}>
                  <span className="cas-pay-sym"><svg viewBox="0 0 100 100" width="22" height="22"><ScatterSymbol game={game} code={s.code} /></svg>{s.name}</span>
                  {pay.table[s.code].map((v, i) => <b key={i}>{mult(Math.min(v, pay.cap))}</b>)}
                </div>
              ))}
              <div className="cas-pay-row">
                <span className="cas-pay-sym"><svg viewBox="0 0 100 100" width="22" height="22"><ScatterSymbol game={game} code="Z" /></svg>{SCATTER_NAME[game]} 4 · 5 · 6</span>
                {pay.table.Z.map((v, i) => <b key={i}>{mult(v)}</b>)}
              </div>
              <p className="faint" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.45 }}>
                Paga cada símbolo que aparezca 8 o más veces, en cualquier lugar. 4 o más {SCATTER_NAME[game].toLowerCase()}s dan {pay.freeSpins} tiradas gratis.
                {game === 'huerta' ? ' En las tiradas gratis caen semillas multiplicadoras.' : ' Las fichas doradas multiplican siempre; en las tiradas gratis se acumulan.'} Tope: {mult(pay.cap)}.
              </p>
            </div>
          )}
        </>
      }
      stage={
        <StageBox>
          <div className={`sc-wrap sc-${game} ${free ? 'is-free' : ''}`}>
            {free && <div className="sc-free">Tiradas gratis {free.n} / {free.of}{game === 'boveda' && free.acc ? ` · ${free.acc}x` : ''}</div>}
            <div className={`sc-board ${fast ? 'fast' : ''} ${labels.length ? 'showing' : ''}`} role="img" aria-label="Tablero de 6 por 5">
              <div className="sc-cells" aria-hidden="true">{Array.from({ length: C * R }, (_, i) => <i key={i} />)}</div>
              {tiles.map((t) => (
                <div key={t.k} className={`sc-tile ${t.win ? 'win' : ''} ${t.pop ? 'pop' : ''} ${t.glow ? 'glow' : ''}`}
                  style={{ transform: `translate(${t.c * 100}%, ${t.r * 100}%)`, transitionDelay: `${(t.delay ?? 0) * speed}ms`, transitionDuration: skip.current ? '0s' : undefined }}>
                  <div className="sc-sym"><svg viewBox="0 0 100 100"><ScatterSymbol game={game} code={t.code} /></svg></div>
                </div>
              ))}
              {labels.map((l) => <span key={l.k} className="cas-label" style={{ left: `${l.x}%`, top: `${l.y}%` }}>{l.text}</span>)}
              {banner && <div className="sc-banner">{banner}</div>}
            </div>
          </div>
          <ResultBanner outcome={outcome} />
        </StageBox>
      }
      foot={<Recent items={recent} />}
    />
  );
}

export const HuertaGame = () => <ScatterSlot game="huerta" />;
export const BovedaGame = () => <ScatterSlot game="boveda" />;
