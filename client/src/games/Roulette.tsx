import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '../lib/api';
import { money, mult } from '../lib/format';
import { session, toast, useStore } from '../lib/store';
import { rouletteColor, rouletteMultiplier, ROULETTE_INSIDE } from '../../../shared/games/roulette';
import { RouletteScene } from '../three/scenes/roulette';
import { CHIP_VALUES } from '../three/textures';
import { addChips, breakInto, chipsCount, chipsValue, clampChips, useChipBank, type Chips } from './chipBank';
import { Cashier, ChipHud } from './ChipRack';
import { GameFrame, PlayButton, ResultBanner, StageBox, balanceAfterBet, needUser, outcomeOf, showError, useEntry, useScene, type BetSummary, type Outcome } from './shell';

const KEY_NAMES: Record<string, string> = {
  col1: 'Columna 1', col2: 'Columna 2', col3: 'Columna 3', dozen1: '1.ª docena', dozen2: '2.ª docena', dozen3: '3.ª docena',
  low: '1 a 18', high: '19 a 36', even: 'Par', odd: 'Impar', red: 'Rojo', black: 'Negro',
};
const INSIDE_NAMES: Record<string, string> = { s: 'Caballo', t: 'Transversal', q: 'Cuadro', l: 'Seisena' };
function keyName(k: string): string {
  if (k.startsWith('n')) return `Pleno ${k.slice(1)}`;
  const nums = ROULETTE_INSIDE[k];
  if (!nums) return KEY_NAMES[k] ?? k;
  if (k === 'q0') return 'Primeros cuatro (0-1-2-3)';
  if (k.startsWith('t0')) return `Trío ${nums.join('-')}`;
  return `${INSIDE_NAMES[k[0]]} ${nums.join('-')}`;
}

type Placed = { key: string; v: number };
type Bets = Record<string, number>;
const toBets = (p: Placed[]): Bets => p.reduce<Bets>((a, x) => ((a[x.key] = (a[x.key] ?? 0) + x.v), a), {});
const toChips = (p: Placed[]): Chips => p.reduce<Chips>((a, x) => ((a[x.v] = (a[x.v] ?? 0) + 1), a), {});

export default function RouletteGame() {
  const entry = useEntry('ruleta');
  const { balance, user } = useStore(session);
  const [bank, setBank] = useChipBank(user?.id ?? null);
  const [chip, setChip] = useState(1000);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [lastPlaced, setLastPlaced] = useState<Placed[] | null>(null);
  const [cashier, setCashier] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [recent, setRecent] = useState<number[]>([]);
  const { ref, scene, failed } = useScene((el) => RouletteScene.create(el));
  const settled = useRef(false);

  const bets = useMemo(() => toBets(placed), [placed]);
  const total = placed.reduce((a, x) => a + x.v, 0);
  // pagos para el total de este giro (las apuestas grandes pagan menos)
  const pay = entry;
  const values = CHIP_VALUES.filter((v) => !entry || (v >= entry.minBet && v <= entry.maxBet)) as number[];
  const free = Math.max(0, balance - total - chipsValue(bank)); // saldo sin cambiar

  // Las fichas nunca valen más que el saldo (por ejemplo, después de un retiro o de jugar a otra cosa).
  useEffect(() => {
    if (busy || !user) return;
    if (chipsValue(bank) + total > balance) setBank(clampChips(bank, Math.max(0, balance - total)));
  }, [balance, busy, user, bank, total]);

  // Si se acaba la ficha elegida, se elige otra que tengas.
  useEffect(() => {
    if ((bank[chip] ?? 0) > 0) return;
    const next = values.find((v) => (bank[v] ?? 0) > 0);
    if (next) setChip(next);
  }, [bank, chip, values.join()]);

  // Pilas de fichas en el paño: cada casilla muestra las fichas que pusiste, en orden (no el total).
  const piles = useMemo(() => placed.reduce<Record<string, number[]>>((a, x) => ((a[x.key] ??= []).push(x.v), a), {}), [placed]);
  const shown = useRef<Record<string, number[]>>({});
  useEffect(() => {
    if (!scene) return;
    const keys = new Set([...Object.keys(shown.current), ...Object.keys(piles)]);
    for (const k of keys) if ((shown.current[k] ?? []).join() !== (piles[k] ?? []).join()) scene.setStack(k, piles[k] ?? []);
    shown.current = Object.fromEntries(Object.entries(piles).map(([k, v]) => [k, v.slice()]));
  }, [piles, scene]);

  const latest = useRef({ chip, bets, busy, bank, placed, removing });
  latest.current = { chip, bets, busy, bank, placed, removing };
  useEffect(() => {
    if (!scene) return;
    scene.onHoverCell = setHover;
    scene.onCell = (key, secondary) => {
      const L = latest.current;
      if (L.busy) return;
      if (!needUser()) return;
      // Sacar: clic derecho, o con el modo "Sacar fichas" activo. Devuelve a tu pila la última ficha puesta en esa casilla.
      if (secondary || L.removing) {
        const i = L.placed.map((p) => p.key).lastIndexOf(key);
        if (i < 0) { if (L.placed.length) toast('No hay fichas tuyas en esa casilla.', 'info'); return; }
        const p = L.placed[i];
        setBank(addChips(L.bank, { [p.v]: 1 }));
        setPlaced(L.placed.filter((_, j) => j !== i));
        return;
      }
      if (settled.current) { settled.current = false; scene.clearChips(); setOutcome(null); }
      if ((L.bank[L.chip] ?? 0) < 1) {
        toast(chipsCount(L.bank) ? `No te quedan fichas de ${money(L.chip)}.` : 'Primero comprá fichas en la caja.', 'error');
        if (!chipsCount(L.bank)) setCashier(true);
        return;
      }
      if (entry && (L.bets[key] ?? 0) + L.chip > entry.maxBet) { toast(`El máximo por casilla es ${money(entry.maxBet)}.`, 'error'); return; }
      setBank({ ...L.bank, [L.chip]: L.bank[L.chip] - 1 });
      setPlaced([...L.placed, { key, v: L.chip }]);
    };
  }, [scene, entry]);

  function undo() {
    const last = placed[placed.length - 1];
    if (!last) return;
    setBank(addChips(bank, { [last.v]: 1 }));
    setPlaced(placed.slice(0, -1));
  }
  function clear() {
    setBank(addChips(bank, toChips(placed)));
    setPlaced([]);
  }
  function repeat() {
    if (!lastPlaced) return;
    const need = toChips(lastPlaced);
    const missing = Object.entries(need).filter(([v, n]) => (bank[Number(v)] ?? 0) < n);
    if (missing.length) { toast(`Te faltan fichas para repetir (${missing.map(([v]) => money(Number(v))).join(', ')}).`, 'error'); return; }
    settled.current = false;
    scene?.clearChips();
    setOutcome(null);
    const next = { ...bank };
    for (const [v, n] of Object.entries(need)) next[Number(v)] -= n;
    setBank(next);
    setPlaced(lastPlaced);
  }

  useEffect(() => { if (!placed.length) setRemoving(false); }, [placed.length]);

  async function spin() {
    if (!needUser()) return;
    setRemoving(false);
    if (!total) { toast('Poné al menos una ficha en el paño.', 'error'); return; }
    setBusy(true);
    setOutcome(null);
    scene?.clearWins();
    try {
      const list = Object.entries(bets).map(([key, amount]) => ({ key, amount }));
      const r = await post<{ bet: BetSummary; result: { number: number; winningKeys: string[] }; balance: number }>('/api/games/ruleta/spin', { bets: list });
      const done = balanceAfterBet(r.balance, r.bet.payout);
      setLastPlaced(placed);
      await scene?.spin(r.result.number);
      scene?.showWins([`n${r.result.number}`, ...r.result.winningKeys.filter((k) => !k.startsWith('n'))]);
      await scene?.sweepLosers(r.result.winningKeys);
      // Lo que ganaste vuelve como fichas; lo que no entra en fichas queda como saldo.
      done();
      setBank((b) => addChips(b, breakInto(r.bet.payout, values)));
      const n = r.result.number;
      const color = rouletteColor(n);
      setOutcome(outcomeOf(r.bet, `${n} ${color === 'red' ? 'rojo' : color === 'black' ? 'negro' : 'verde'}`));
      setRecent((x) => [n, ...x]);
      shown.current = {};
      setPlaced([]);
      settled.current = true;
      setTimeout(() => { if (settled.current && !latest.current.placed.length) scene?.clearChips(); }, 3500);
    } catch (e) {
      // Si el servidor rechazó la apuesta, las fichas siguen en el paño (con Limpiar vuelven a tu pila).
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  const hoverPay = hover && pay ? rouletteMultiplier(hover, pay.rtpBps) : null;

  return (
    <GameFrame
      wide
      entry={pay}
      controls={
        <>
          <div className="ctl-col">
          <div className="stack-sm">
            <div className="kv"><span>Tus fichas</span><b className="num">{money(chipsValue(bank))}</b></div>
            <div className="kv"><span>Efectivo</span><b className="num">{money(free)}</b></div>
          </div>
          <button className="btn" onClick={() => needUser() && setCashier(true)} disabled={busy}>Comprar o vender fichas</button>
          </div>
          <div className="ctl-col">
          <div className="stack-sm">
            <div className="kv"><span>Casilla</span><b>{hover ? `${keyName(hover)} · paga ${mult(hoverPay!)}` : '—'}</b></div>
            <div className="kv"><span>Apostado ahí</span><b className="num">{hover ? money(bets[hover] ?? 0) : '—'}</b></div>
            <div className="kv"><span>Total apostado</span><b className="num">{money(total)}</b></div>
          </div>
          <div className="bet-tools">
            <button className="btn btn-sm" style={{ flex: 1 }} aria-pressed={removing} disabled={busy || (!placed.length && !removing)} onClick={() => setRemoving(!removing)}>{removing ? 'Listo' : 'Sacar fichas'}</button>
            <button className="btn btn-sm" style={{ flex: 1 }} disabled={busy || !placed.length} onClick={undo}>Deshacer</button>
            <button className="btn btn-sm" style={{ flex: 1 }} disabled={busy || !total} onClick={clear}>Limpiar</button>
            <button className="btn btn-sm" style={{ flex: 1 }} disabled={busy || !lastPlaced || total > 0} onClick={repeat}>Repetir</button>
          </div>
          <p className="faint" style={{ fontSize: 12, margin: 0 }}>{removing ? 'Tocá una casilla para sacar una ficha.' : 'Para sacar una ficha antes de girar: clic derecho sobre la casilla, o "Sacar fichas".'}</p>
          </div>
          <div className="ctl-col">
          {entry && (
            <div className="paytable">
              <div><span>Pleno</span><b>{mult(rouletteMultiplier('n0', pay!.rtpBps))}</b></div>
              <div><span>Docena o columna</span><b>{mult(rouletteMultiplier('dozen1', pay!.rtpBps))}</b></div>
              <div><span>Rojo/negro, par/impar, mitades</span><b>{mult(rouletteMultiplier('red', pay!.rtpBps))}</b></div>
            </div>
          )}
          <PlayButton busy={busy} disabled={!scene || !total || !entry?.enabled} onClick={spin}>Girar {total ? money(total) : ''}</PlayButton>
          </div>
        </>
      }
      stage={
        <StageBox sceneRef={ref} ready={!!scene} failed={failed}>
          <ResultBanner outcome={outcome} />
          {scene && user && <ChipHud values={values} chips={bank} selected={chip} onSelect={setChip} onCashier={() => setCashier(true)} disabled={busy} />}
          {cashier && user && <Cashier values={values} chips={bank} available={free} onChange={setBank} onClose={() => setCashier(false)} />}
        </StageBox>
      }
      foot={
        <div className="recent">
          {recent.slice(0, 12).map((n, i) => {
            const c = rouletteColor(n);
            return <span key={i} style={{ background: c === 'red' ? '#6e1a23' : c === 'black' ? '#1b201e' : '#1a5c40', color: '#f1ece0' }}>{n}</span>;
          })}
        </div>
      }
    />
  );
}
