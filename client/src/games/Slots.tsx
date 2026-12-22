import { useEffect, useRef, useState } from 'react';
import { post } from '../lib/api';
import { mult, parseAmount } from '../lib/format';
import { SlotScene } from '../three/scenes/slots';
import { AmountInput, GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, checkAmount, needUser, outcomeOf, showError, useDefaultAmount, useEntry, useScene, type BetSummary, type FairRef, type Outcome } from './shell';

const ORDER = ['SPADE-3', 'SEVEN-3', 'DIAMOND-3', 'BAR-3', 'BELL-3', 'CHERRY-3', 'CHERRY-2'];

export default function SlotsGame() {
  const entry = useEntry('tragamonedas');
  const [amount, setAmount] = useDefaultAmount(entry);
  // pagos para el monto que estás apostando (las apuestas grandes pagan menos)
  const [busy, setBusy] = useState(false);
  const [prize, setPrize] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const { ref, scene, failed } = useScene((el) => SlotScene.create(el));
  const pay: { prizes: Record<string, number>; labels: Record<string, string> } | null = entry?.paytable ?? null;

  const spinRef = useRef<(fromLever: boolean) => void>(() => undefined);
  const busyRef = useRef(false);
  busyRef.current = busy;

  async function spin(fromLever: boolean) {
    if (busyRef.current || !scene) return;
    if (!needUser()) return;
    const n = checkAmount(amount, entry);
    if (n === null) return;
    setBusy(true);
    busyRef.current = true;
    setOutcome(null);
    setPrize(null);
    try {
      if (!fromLever) await scene.pullAnimation();
      scene.start();
      const r = await post<{ bet: BetSummary; result: { stops: [number, number, number]; prize: string | null; m100: number }; balance: number; fair: FairRef }>('/api/games/tragamonedas/spin', { amount: n });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      setFair(r.fair);
      await scene.stop(r.result.stops);
      done();
      setPrize(r.result.prize);
      setOutcome(outcomeOf(r.bet, r.result.prize && pay ? pay.labels[r.result.prize] : undefined));
      setRecent((x) => [{ label: r.result.m100 ? mult(r.result.m100) : '0x', win: r.result.m100 > 0 }, ...x]);
    } catch (e) {
      // Si el servidor rechazó la jugada, los rodillos frenan donde estaban
      await scene.stop([0, 4, 8]);
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  spinRef.current = spin;

  useEffect(() => {
    if (!scene) return;
    scene.onPull = () => spinRef.current(true);
    scene.canPull = () => !busyRef.current;
  }, [scene]);

  return (
    <GameFrame
      entry={entry}
      controls={
        <>
          <AmountInput value={amount} onChange={setAmount} entry={entry} disabled={busy} />
          <PlayButton busy={busy} disabled={!scene || !entry?.enabled} onClick={() => spin(false)}>Girar</PlayButton>
          <p className="faint" style={{ fontSize: 12 }}>También podés bajar la palanca con el mouse o el dedo.</p>
          <div className="grow" />
          {pay && (
            <div className="paytable" aria-label="Tabla de pagos">
              {ORDER.filter((k) => pay.prizes[k]).map((k) => (
                <div key={k} className={prize === k ? 'hit' : ''}><span>{pay.labels[k]}</span><b>{mult(pay.prizes[k])}</b></div>
              ))}
            </div>
          )}
        </>
      }
      stage={<StageBox sceneRef={ref} ready={!!scene} failed={failed}><ResultBanner outcome={outcome} />{scene && !busy && <div className="hint">Arrastrá la palanca hacia abajo para jugar</div>}</StageBox>}
      foot={<><Recent items={recent} /></>}
    />
  );
}
