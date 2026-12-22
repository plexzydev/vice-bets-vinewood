import { useEffect, useRef, useState } from 'react';
import { post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { payoutFor } from '../../../shared/money';
import { LINE_LABELS, LINE_STRIPS, LINE_STRIP_LEN, LINE_SYMBOLS, PAYLINES, type LineSymbol, type LineWin } from '../../../shared/games/lines';
import { LineSymbolArt } from './linesArt';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, type BetSummary, type FairRef, type Outcome } from './shell';

interface Result { stops: number[]; window: LineSymbol[][]; wins: LineWin[]; m100: number }
interface Paytable { table: Record<LineSymbol, number[]>; labels: Record<LineSymbol, string>; lines: number; cap: number }
interface Reel { track: LineSymbol[]; offset: number; dur: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const windowAt = (stops: number[]) => stops.map((st, r) => [0, 1, 2].map((k) => LINE_STRIPS[r][(st + k) % LINE_STRIP_LEN]));
const lineColor = (i: number) => `hsl(${(i * 47) % 360} 85% 62%)`;

export default function LinesGame() {
  const entry = useEntry('rodillos');
  const [amount, setAmount] = useDefaultAmount(entry);
  const pay = (entry?.paytable ?? null) as Paytable | null;
  const [reels, setReels] = useState<Reel[]>(() => windowAt([3, 10, 0, 21, 7]).map((w) => ({ track: w, offset: 0, dur: 0 })));
  const [busy, setBusy] = useState(false);
  const [fast, setFast] = useState(false);
  const [result, setResult] = useState<{ r: Result; amount: number } | null>(null);
  const [focus, setFocus] = useState(-1);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Con premio: primero todas las líneas juntas y después de a una
  useEffect(() => {
    if (busy || !result || result.r.wins.length === 0) return;
    setFocus(-1);
    let i = -1;
    const id = window.setInterval(() => { i = (i + 1) % result.r.wins.length; setFocus(i); }, 1300);
    return () => window.clearInterval(id);
  }, [busy, result]);

  async function spin() {
    if (busy || !needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    setResult(null);
    setFocus(-1);
    try {
      const res = await post<{ bet: BetSummary; result: Result; balance: number; fair: FairRef }>('/api/games/rodillos/spin', { amount: n });
      const done = balanceAfterBet(res.balance, res.bet.payout);
      const k = fast ? 0.5 : 1;
      const target = res.result.window;
      // Pista de cada rodillo: arriba el resultado, abajo lo que se ve ahora; gira hacia abajo
      const next: Reel[] = reels.map((cur, r) => {
        const filler = Array.from({ length: 12 + r * 4 }, (_, i) => LINE_STRIPS[r][(res.result.stops[r] + 3 + i) % LINE_STRIP_LEN]);
        const track = [...target[r], ...filler, ...cur.track.slice(cur.offset, cur.offset + 3)];
        return { track, offset: track.length - 3, dur: 0 };
      });
      setReels(next);
      await frame();
      setReels(next.map((x, r) => ({ ...x, offset: 0, dur: (900 + r * 260) * k })));
      await sleep((900 + 4 * 260) * k + 120);
      if (!alive.current) return;
      setReels(target.map((w) => ({ track: w, offset: 0, dur: 0 })));
      done();
      setResult({ r: res.result, amount: n });
      const nw = res.result.wins.length;
      setOutcome(outcomeOf(res.bet, nw ? `${nw} ${nw === 1 ? 'línea' : 'líneas'}` : undefined));
      setRecent((x) => [{ label: res.result.m100 ? mult(res.result.m100) : '0x', win: res.bet.payout > res.bet.amount }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const wins = result && !busy ? result.r.wins : [];
  const shown = focus >= 0 && wins[focus] ? [wins[focus]] : wins;
  const lit = new Set<string>();
  for (const w of shown) for (let r = 0; r < w.count; r++) lit.add(`${r}:${PAYLINES[w.line][r]}`);
  const cur = focus >= 0 ? wins[focus] : null;

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy} />
          <PlayButton busy={busy} disabled={!entry?.enabled} onClick={spin}>Girar</PlayButton>
          <label className="check-row"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Giro rápido</label>
          <p className="faint" style={{ fontSize: 12 }}>La apuesta se reparte entre las 20 líneas ({money(Math.floor((parseAmount(amount) ?? 0) / 20))} cada una, aprox.).</p>
          <div className="grow" />
          {pay && (
            <div className="cas-pay" style={{ ["--cols" as string]: 3 }} aria-label="Tabla de pagos">
              <div className="cas-pay-head"><span>Símbolo</span><b>×3</b><b>×4</b><b>×5</b></div>
              {LINE_SYMBOLS.map((s) => (
                <div key={s} className={`cas-pay-row ${shown.some((w) => w.sym === s) ? 'hit' : ''}`}>
                  <span className="cas-pay-sym"><svg viewBox="0 0 100 100" width="22" height="22"><LineSymbolArt sym={s} /></svg>{LINE_LABELS[s]}</span>
                  {pay.table[s].map((v, i) => <b key={i}>{mult(Math.floor(v / 20))}</b>)}
                </div>
              ))}
              <p className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>Por línea, sobre la apuesta total. El comodín reemplaza a cualquier símbolo. Tope por tirada: {mult(pay.cap)}.</p>
            </div>
          )}
        </>
      }
      stage={
        <StageBox>
          <div className="lin-wrap">
            <div className="lin-machine">
              <div className={`lin-reels ${wins.length ? 'has-win' : ''}`}>
                {reels.map((reel, r) => (
                  <div key={r} className="lin-reel">
                    <div className={`lin-track ${reel.dur ? 'spinning' : ''}`}
                      style={{ height: `${(reel.track.length / 3) * 100}%`, transform: `translateY(-${(reel.offset / reel.track.length) * 100}%)`, transition: reel.dur ? `transform ${reel.dur}ms cubic-bezier(.2,.75,.25,1.04)` : 'none' }}>
                      {reel.track.map((s, i) => (
                        <div key={i} className={`lin-cell ${reel.dur === 0 && lit.has(`${r}:${i}`) ? 'lit' : ''}`}>
                          <svg viewBox="0 0 100 100"><LineSymbolArt sym={s} /></svg>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                <svg className="lin-lines" viewBox="0 0 500 300" preserveAspectRatio="none" aria-hidden="true">
                  {shown.map((w) => (
                    <polyline key={w.line} points={PAYLINES[w.line].map((row, r) => `${r * 100 + 50},${row * 100 + 50}`).join(' ')}
                      fill="none" stroke={lineColor(w.line)} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  ))}
                </svg>
              </div>
              <div className="lin-info">
                {busy ? <span className="faint">Girando…</span>
                  : cur ? <span><i style={{ background: lineColor(cur.line) }} />Línea {cur.line + 1}: {cur.count} × {LINE_LABELS[cur.sym]} · <b>{money(payoutFor(result!.amount, Math.floor(cur.pay / 20)))}</b></span>
                  : wins.length ? <span>{wins.length} {wins.length === 1 ? 'línea ganadora' : 'líneas ganadoras'} · <b>{money(payoutFor(result!.amount, result!.r.m100))}</b></span>
                  : <span className="faint">{result ? 'Sin líneas ganadoras' : '20 líneas · pagan 3 o más iguales desde la izquierda'}</span>}
              </div>
            </div>
          </div>
          <ResultBanner outcome={outcome} />
        </StageBox>
      }
      foot={<Recent items={recent} />}
    />
  );
}
