import { useState } from 'react';
import { post } from '../lib/api';
import { mult, parseAmount } from '../lib/format';
import { diceMultiplier, type DiceBet } from '../../../shared/games/dice';
import { DiceScene } from '../three/scenes/dice';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, useScene, type BetSummary, type FairRef, type Outcome } from './shell';

const TYPES: { type: DiceBet['type']; label: string; desc: string }[] = [
  { type: 'under7', label: 'Menos de 7', desc: 'Suma 2 a 6' },
  { type: 'seven', label: 'Siete', desc: 'Suma exacta 7' },
  { type: 'over7', label: 'Más de 7', desc: 'Suma 8 a 12' },
  { type: 'doubles', label: 'Dobles', desc: 'Los dos iguales' },
  { type: 'sum', label: 'Suma exacta', desc: 'Elegí un número' },
];

export default function DiceGame() {
  const entry = useEntry('dados');
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [type, setType] = useState<DiceBet['type']>('over7');
  const [sum, setSum] = useState(8);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const { ref, scene, failed } = useScene((el) => DiceScene.create(el));

  const bet: DiceBet = type === 'sum' ? { type, value: sum } : { type };
  const m100 = entry ? diceMultiplier(bet, entry.rtpBps) : 0;

  async function roll() {
    if (!needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    setOutcome(null);
    try {
      const r = await post<{ bet: BetSummary; result: { dice: [number, number]; sum: number; win: boolean }; balance: number; fair: FairRef }>('/api/games/dados/roll', { amount: n, bet });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      setFair(r.fair);
      await scene?.roll(r.result.dice);
      done();
      setOutcome(outcomeOf(r.bet, `Salió ${r.result.sum}`));
      setRecent((x) => [{ label: String(r.result.sum), win: r.result.win }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy} />
          <div className="field">
            <span className="label">Apuesta</span>
            <div className="stack-sm">
              {TYPES.map((t) => (
                <button key={t.type} type="button" className="btn btn-block" aria-pressed={type === t.type} disabled={busy}
                  style={{ justifyContent: 'space-between', borderColor: type === t.type ? 'var(--gold)' : undefined }}
                  onClick={() => setType(t.type)}>
                  <span>{t.label}</span>
                  <span className="faint" style={{ fontSize: 12 }}>{entry ? mult(diceMultiplier(t.type === 'sum' ? { type: 'sum', value: sum } : ({ type: t.type } as DiceBet), entry.rtpBps)) : t.desc}</span>
                </button>
              ))}
            </div>
          </div>
          {type === 'sum' && (
            <div className="field">
              <div className="between"><span className="label">Suma</span><b className="num">{sum}</b></div>
              <input type="range" min={2} max={12} value={sum} disabled={busy} onChange={(e) => setSum(Number(e.target.value))} aria-label="Suma exacta" />
            </div>
          )}
          <div className="grow" />
          <div className="kv"><span>Pago si ganás</span><b>{mult(m100)}</b></div>
          <PlayButton busy={busy} disabled={!scene || !entry?.enabled} onClick={roll}>Tirar los dados</PlayButton>
        </>
      }
      stage={<StageBox sceneRef={ref} ready={!!scene} failed={failed}><ResultBanner outcome={outcome} /></StageBox>}
      foot={<><Recent items={recent} /></>}
    />
  );
}
