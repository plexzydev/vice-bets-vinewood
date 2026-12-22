import { useState } from 'react';
import { post } from '../lib/api';
import { money, mult, parseAmount } from '../lib/format';
import { session, toast } from '../lib/store';
import { CardTable } from '../three/scenes/cards';
import { GameFrame, PlayButton, Recent, ResultBanner, StageBox, balanceAfterBet, needUser, outcomeOf, showError, useEntry, useScene, type BetSummary, type FairRef, type Outcome } from './shell';

type Side = 'player' | 'banker' | 'tie';
const SIDES: { id: Side; label: string }[] = [{ id: 'player', label: 'Punto' }, { id: 'banker', label: 'Banca' }, { id: 'tie', label: 'Empate' }];
const NAMES: Record<Side, string> = { player: 'Gana Punto', banker: 'Gana Banca', tie: 'Empate' };

interface BacResult { player: string[]; banker: string[]; playerTotal: number; bankerTotal: number; winner: Side; order: { side: 'player' | 'banker'; card: string }[] }

export default function BaccaratGame() {
  const entry = useEntry('baccarat');
  const [bets, setBets] = useState<Record<Side, string>>({ player: '1000', banker: '', tie: '' });
  // pagos para el total apostado en esta mano (las apuestas grandes pagan menos)
  const betTotal = Object.values(bets).reduce((a, v) => a + (parseAmount(v) || 0), 0);
  const pay = entry;
  const [busy, setBusy] = useState(false);
  const [totals, setTotals] = useState<{ p: number; b: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [recent, setRecent] = useState<{ label: string; win: boolean }[]>([]);
  const { ref, scene, failed } = useScene((el) => CardTable.create(el, 'baccarat'));
  const m: Record<Side, number> | null = pay?.paytable ?? null;

  async function deal() {
    if (!needUser() || !scene) return;
    const body: Partial<Record<Side, number>> = {};
    for (const s of SIDES) {
      if (bets[s.id].trim() === '') continue;
      const n = parseAmount(bets[s.id]);
      if (!Number.isSafeInteger(n) || n <= 0) { toast(`Revisá el monto de ${s.label}.`, 'error'); return; }
      if (entry && (n < entry.minBet || n > entry.maxBet)) { toast(`Cada apuesta va de ${money(entry.minBet)} a ${money(entry.maxBet)}.`, 'error'); return; }
      body[s.id] = n;
    }
    const total = Object.values(body).reduce((a, b) => a + (b ?? 0), 0);
    if (!total) { toast('Apostá al menos a un lado.', 'error'); return; }
    if (total > session.get().balance + session.get().bonus) { toast('No te alcanza el saldo. Depositá desde la billetera.', 'error'); return; }
    setBusy(true);
    setOutcome(null);
    setTotals(null);
    try {
      await scene.clear();
      const r = await post<{ bet: BetSummary; result: BacResult; balance: number; fair: FairRef }>('/api/games/baccarat/deal', { bets: body });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      setFair(r.fair);
      const count = { player: 0, banker: 0 };
      for (const o of r.result.order) {
        const i = count[o.side]++;
        const x0 = o.side === 'player' ? -0.26 : 0.26;
        await scene.deal(scene.row(x0, -0.02, i, 3, 0.01), o.card, true);
      }
      done();
      setTotals({ p: r.result.playerTotal, b: r.result.bankerTotal });
      setOutcome(outcomeOf(r.bet, `${NAMES[r.result.winner]} ${r.result.playerTotal} a ${r.result.bankerTotal}`));
      setRecent((x) => [{ label: r.result.winner === 'player' ? 'P' : r.result.winner === 'banker' ? 'B' : 'E', win: r.bet.payout > 0 }, ...x]);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <GameFrame
      entry={pay}
      controls={
        <>
          {SIDES.map((s) => (
            <div key={s.id} className="field">
              <div className="between">
                <label htmlFor={`bac-${s.id}`}>{s.label}</label>
                {m && <span className="faint" style={{ fontSize: 12 }}>paga {mult(m[s.id])}</span>}
              </div>
              <div className="input-group">
                <span className="prefix">$</span>
                <input id={`bac-${s.id}`} inputMode="numeric" autoComplete="off" placeholder="Sin apuesta" value={bets[s.id]} disabled={busy}
                  onChange={(e) => setBets({ ...bets, [s.id]: e.target.value.replace(/[^\d.]/g, '').slice(0, 13) })} />
                <button type="button" disabled={busy || !bets[s.id]} onClick={() => setBets({ ...bets, [s.id]: '' })}>Quitar</button>
              </div>
            </div>
          ))}
          <div className="stack-sm">
            <div className="kv"><span>Punto</span><b>{totals ? totals.p : '—'}</b></div>
            <div className="kv"><span>Banca</span><b>{totals ? totals.b : '—'}</b></div>
          </div>
          <div className="grow" />
          <PlayButton busy={busy} disabled={!scene || !entry?.enabled} onClick={deal}>Repartir</PlayButton>
        </>
      }
      stage={<StageBox sceneRef={ref} ready={!!scene} failed={failed}><ResultBanner outcome={outcome} /></StageBox>}
      foot={<><Recent items={recent} /></>}
    />
  );
}
