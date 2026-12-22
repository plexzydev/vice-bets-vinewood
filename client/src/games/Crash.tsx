import { useEffect, useRef, useState } from 'react';
import { api, post, ApiError } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { session, setBalance, toast, useStore } from '../lib/store';
import { CRASH_K, CRASH_MAX_M100, CRASH_MIN_TARGET_M100, crashMultiplierAt, crashTimeFor } from '../../../shared/games/crash';
import { AmountInput, GameFrame, PlayButton, Recent, StageBox, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, type BetSummary, type FairRef, type Outcome } from './shell';

interface Round { status: 'running'; betId: number; amount: number; startedAt: number; serverNow: number; k: number; userAutoM100: number | null }
interface Finished { result: { crashM100: number; cashedM100: number | null; startedAt: number }; bet: BetSummary; balance: number }

type View =
  | { kind: 'idle' }
  | { kind: 'running'; round: Round; offset: number }
  | { kind: 'ending'; round: Round; offset: number; fin: Finished } // el jugador ya cobró; la curva sigue hasta explotar
  | { kind: 'over'; fin: Finished };

function parseMult(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const v = Number(t);
  if (!Number.isFinite(v)) return NaN;
  return Math.round(v * 100);
}

export default function CrashGame() {
  const entry = useEntry('crash');
  const { user } = useStore(session);
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [auto, setAuto] = useState('');
  const [view, setView] = useState<View>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  // Tiempo transcurrido de la ronda (en la hora del servidor)
  const elapsed = (v: View) => (v.kind === 'running' || v.kind === 'ending' ? Date.now() + v.offset - v.round.startedAt : 0);

  function settle(fin: Finished) {
    const v = viewRef.current;
    if (v.kind === 'over' || v.kind === 'ending') return;
    setRecent((x) => [{ label: mult(fin.result.crashM100), win: fin.result.cashedM100 !== null }, ...x]);
    if (fin.result.cashedM100 !== null) {
      setBalance(fin.balance);
      setOutcome(outcomeOf(fin.bet));
      if (v.kind === 'running') { setView({ kind: 'ending', round: v.round, offset: v.offset, fin }); return; }
    } else {
      setBalance(fin.balance);
      setOutcome({ won: false, text: `Explotó en ${mult(fin.result.crashM100)}` });
    }
    setView({ kind: 'over', fin });
  }

  // Espera larga al servidor mientras la ronda corre
  useEffect(() => {
    if (view.kind !== 'running') return;
    const ctrl = new AbortController();
    const id = view.round.betId;
    (async () => {
      while (!ctrl.signal.aborted) {
        try {
          const r = await api<{ status: string } & Partial<Finished>>(`/api/games/crash/wait/${id}`, { signal: ctrl.signal });
          if (r.status === 'settled') { settle(r as Finished); return; }
          // Si el servidor contestó "sigue en curso", se vuelve a preguntar con una pausa corta (nunca en ráfaga).
          await new Promise((res) => setTimeout(res, 250));
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
          if (e instanceof ApiError && e.status === 404) return;
          await new Promise((res) => setTimeout(res, 1500));
        }
      }
    })();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.kind === 'running' ? view.round.betId : 0]);

  // Retomar una ronda abierta
  useEffect(() => {
    if (!user) return;
    api<{ active: { round: Round; fair: FairRef } | null; finished?: Finished }>('/api/games/crash/active').then((r) => {
      if (r.active) { setFair(r.active.fair); setView({ kind: 'running', round: r.active.round, offset: r.active.round.serverNow - Date.now() }); }
    }).catch(() => null);
  }, [user]);

  // Bucle de dibujo
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const v = viewRef.current;
      const t = elapsed(v);
      if (v.kind === 'ending' && t >= crashTimeFor(v.fin.result.crashM100)) setView({ kind: 'over', fin: v.fin });
      setNow(t);
      draw(canvas.current, v, t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  async function start() {
    if (!needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    const a = parseMult(auto);
    if (a !== null && (!Number.isFinite(a) || a < CRASH_MIN_TARGET_M100 || a > CRASH_MAX_M100)) { toast('El retiro automático va de 1,01x a 1000x.', 'error'); return; }
    setBusy(true);
    setOutcome(null);
    try {
      const r = await post<{ round: Round; balance: number; fair: FairRef }>('/api/games/crash/start', a ? { amount: n, autoCashout: a } : { amount: n });
      setBalance(r.balance);
      setFair(r.fair);
      setView({ kind: 'running', round: r.round, offset: r.round.serverNow - Date.now() });
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function cashout() {
    setBusy(true);
    try {
      settle(await post<Finished>('/api/games/crash/cashout', {}));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  const running = view.kind === 'running';
  const m = view.kind === 'over' ? view.fin.result.crashM100 : Math.min(crashMultiplierAt(now), CRASH_MAX_M100);
  const cashed = view.kind === 'ending' || (view.kind === 'over' && view.fin.result.cashedM100 !== null);
  const fin = view.kind === 'over' || view.kind === 'ending' ? view.fin : null;
  const startsIn = running && now < 0 ? Math.ceil(-now / 100) / 10 : 0;

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy || running || view.kind === 'ending'} />
          <div className="field">
            <label htmlFor="auto">Retiro automático (opcional)</label>
            <div className="input-group">
              <input id="auto" inputMode="decimal" placeholder="Ej.: 2,00" value={auto} disabled={running} onChange={(e) => setAuto(e.target.value.replace(/[^\d.,]/g, '').slice(0, 7))} />
              <span className="prefix" style={{ padding: '0 12px 0 0' }}>x</span>
            </div>
          </div>
          {running ? (
            <button className="btn btn-gold btn-lg btn-block" disabled={busy || now < 0} onClick={cashout}>
              {now < 0 ? 'Arranca…' : `Retirar ${money(Math.min(Math.floor((view.round.amount * crashMultiplierAt(now)) / 100), view.round.amount + (entry?.maxPayout ?? Infinity)))}`}
            </button>
          ) : (
            <PlayButton busy={busy} disabled={!entry?.enabled || view.kind === 'ending'} onClick={start}>Apostar</PlayButton>
          )}
          <div className="grow" />
        </>
      }
      stage={
        <StageBox>
          <div className="crash-wrap">
            <canvas ref={canvas} />
            <div className={`crash-mult ${view.kind === 'over' && !cashed ? 'crashed' : cashed ? 'cashed' : ''}`}>
              {view.kind === 'idle' ? '1,00x' : startsIn ? `${startsIn.toFixed(1).replace('.', ',')} s` : mult(view.kind === 'ending' ? Math.min(m, view.fin.result.crashM100) : m)}
            </div>
            <div className="crash-sub">
              {view.kind === 'idle' && 'Apostá y retirate antes de que explote'}
              {running && (view.round.userAutoM100 ? `Retiro automático en ${mult(view.round.userAutoM100)}` : 'Retirate cuando quieras · tope 1000x, ahí cobrás solo')}
              {fin && (fin.result.cashedM100 !== null ? (fin.result.cashedM100 >= CRASH_MAX_M100 ? `Llegó al tope de 1000x y se cobró solo · ${money(fin.bet.payout)}` : `Retiraste en ${mult(fin.result.cashedM100)} · ${money(fin.bet.payout)}`) : 'Explotó')}
              {view.kind === 'over' && fin?.result.cashedM100 != null && fin.result.cashedM100 < CRASH_MAX_M100 && ` · explotó en ${mult(fin!.result.crashM100)}`}
            </div>
          </div>
          {outcome && view.kind === 'over' && <div className={`result-banner ${outcome.won ? 'win' : 'loss'}`}>{outcome.text}</div>}
        </StageBox>
      }
      foot={<><Recent items={recent} /></>}
    />
  );
}

function draw(c: HTMLCanvasElement | null, v: View, t: number) {
  if (!c) return;
  const dpr = Math.min(window.devicePixelRatio, 2);
  const w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const pad = { l: 52, r: 24, t: 28, b: 34 };
  let tEnd = Math.max(0, t);
  if (v.kind === 'over') tEnd = crashTimeFor(v.fin.result.crashM100);
  if (v.kind === 'ending') tEnd = Math.min(tEnd, crashTimeFor(v.fin.result.crashM100));
  tEnd = Math.min(tEnd, crashTimeFor(CRASH_MAX_M100));
  const mEnd = Math.exp(CRASH_K * tEnd);
  const xMax = Math.max(8000, tEnd * 1.2);
  const yMax = Math.max(2, 1 + (mEnd - 1) * 1.25);
  const X = (ms: number) => pad.l + (ms / xMax) * (w - pad.l - pad.r);
  const Y = (m: number) => h - pad.b - ((m - 1) / (yMax - 1)) * (h - pad.t - pad.b);
  // Grilla
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.font = '11px Inter Variable, Inter, sans-serif';
  g.lineWidth = 1;
  const yStep = niceStep((yMax - 1) / 4);
  for (let m = 1; m <= yMax + 1e-9; m += yStep) {
    g.beginPath(); g.moveTo(pad.l, Y(m)); g.lineTo(w - pad.r, Y(m)); g.stroke();
    g.textAlign = 'right'; g.fillText(m.toFixed(m < 10 ? 1 : 0).replace('.', ',') + 'x', pad.l - 8, Y(m) + 4);
  }
  const xStep = niceStep(xMax / 1000 / 5);
  for (let s = 0; s <= xMax / 1000; s += xStep) {
    g.textAlign = 'center'; g.fillText(`${Math.round(s)} s`, X(s * 1000), h - pad.b + 18);
  }
  if (v.kind === 'idle' || tEnd <= 0) return;
  // Curva
  const crashed = v.kind === 'over' && v.fin.result.cashedM100 === null;
  const color = crashed ? '#ee7a6a' : '#d9b45a';
  g.beginPath();
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const ms = (tEnd * i) / steps;
    const px = X(ms), py = Y(Math.exp(CRASH_K * ms));
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.stroke();
  g.lineTo(X(tEnd), Y(1)); g.lineTo(X(0), Y(1)); g.closePath();
  const grad = g.createLinearGradient(0, pad.t, 0, h - pad.b);
  grad.addColorStop(0, crashed ? 'rgba(238,122,106,0.18)' : 'rgba(217,180,90,0.16)');
  grad.addColorStop(1, 'rgba(217,180,90,0)');
  g.fillStyle = grad;
  g.fill();
  // Marca de retiro
  const fin = v.kind === 'over' || v.kind === 'ending' ? v.fin : null;
  if (fin?.result.cashedM100) {
    const ms = crashTimeFor(fin.result.cashedM100);
    g.fillStyle = '#6fd3a8';
    g.beginPath(); g.arc(X(ms), Y(fin.result.cashedM100 / 100), 5, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = color;
  g.beginPath(); g.arc(X(tEnd), Y(mEnd), 4.5, 0, Math.PI * 2); g.fill();
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-6)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}
