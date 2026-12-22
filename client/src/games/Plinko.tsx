import { useEffect, useRef, useState } from 'react';
import { post } from '../lib/api';
import { mult, parseAmount } from '../lib/format';
import { PlinkoScene } from '../three/scenes/plinko';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, useScene, type BetSummary, type FairRef, type Outcome } from './shell';
import { session } from '../lib/store';

type Risk = 'low' | 'medium' | 'high';
const RISKS: { id: Risk; label: string }[] = [{ id: 'low', label: 'Bajo' }, { id: 'medium', label: 'Medio' }, { id: 'high', label: 'Alto' }];

export default function PlinkoGame() {
  const entry = useEntry('plinko');
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState<Risk>('medium');
  const [inFlight, setInFlight] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const { ref, scene, failed } = useScene((el) => PlinkoScene.create(el));
  const pending = useRef(0);
  const table: number[] | undefined = entry?.paytable?.[`${rows}:${risk}`];

  useEffect(() => {
    if (scene && table) scene.setup(rows, table);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, rows, risk, entry?.rtpBps]);

  // Se pueden tirar varias bolas seguidas; cada premio se suma cuando su bola llega.
  async function drop() {
    if (!needUser() || !scene) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setInFlight((x) => x + 1);
    try {
      const r = await post<{ bet: BetSummary; result: { path: number[]; bucket: number; m100: number }; balance: number; fair: FairRef }>('/api/games/plinko/drop', { amount: n, rows, risk });
      // Saldo mostrado = saldo del servidor menos los premios de bolas que todavía están cayendo
      pending.current += r.bet.payout;
      session.set({ balance: r.balance - pending.current });
      setFair(r.fair);
      await scene.drop(r.result.path);
      pending.current -= r.bet.payout;
      session.set((s) => ({ balance: s.balance + r.bet.payout }));
      setOutcome(outcomeOf(r.bet));
      setRecent((x) => [{ label: mult(r.result.m100), win: r.result.m100 >= 100 }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      setInFlight((x) => x - 1);
    }
  }

  const locked = inFlight > 0;
  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={locked} />
          <div className="field">
            <span className="label">Riesgo</span>
            <div className="segmented">
              {RISKS.map((r) => <button key={r.id} type="button" aria-pressed={risk === r.id} disabled={locked} onClick={() => setRisk(r.id)}>{r.label}</button>)}
            </div>
          </div>
          <div className="field">
            <div className="between"><span className="label">Filas</span><b className="num">{rows}</b></div>
            <input type="range" min={8} max={16} value={rows} disabled={locked} onChange={(e) => setRows(Number(e.target.value))} aria-label="Filas" />
          </div>
          <div className="grow" />
          {table && <div className="kv"><span>Premio máximo</span><b>{mult(Math.max(...table))}</b></div>}
          <PlayButton disabled={!scene || !entry?.enabled || inFlight >= 5} onClick={drop}>Tirar bola</PlayButton>
        </>
      }
      stage={<StageBox sceneRef={ref} ready={!!scene} failed={failed}><ResultBanner outcome={outcome} /></StageBox>}
      foot={<><Recent items={recent} /></>}
    />
  );
}

