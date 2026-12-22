import { useEffect, useState } from 'react';
import { money } from '../lib/format';
import { chipIcons } from '../three/chipIcons';
import { chipLabel } from '../three/textures';
import { addChips, chipsValue, type Chips } from './chipBank';
import { toast } from '../lib/store';

function useIcons() {
  const [icons, setIcons] = useState<Record<number, string> | null>(null);
  useEffect(() => {
    let alive = true;
    chipIcons().then((r) => alive && setIcons(r)).catch(() => null);
    return () => { alive = false; };
  }, []);
  return icons;
}

/** Fichas flotando sobre la mesa: se elige una y se toca el paño para ponerla. */
export function ChipHud({ values, chips, selected, onSelect, onCashier, disabled }: {
  values: number[]; chips: Chips; selected: number; onSelect: (v: number) => void; onCashier: () => void; disabled?: boolean;
}) {
  const icons = useIcons();
  const owned = values.filter((v) => (chips[v] ?? 0) > 0);
  return (
    <div className="chip-hud" role="radiogroup" aria-label="Tus fichas">
      {owned.length === 0 && <div className="chip-hud-empty">No tenés fichas</div>}
      {owned.map((v, i) => (
        <button key={v} type="button" role="radio" aria-checked={selected === v} aria-label={`Ficha de ${money(v)}, tenés ${chips[v]}`}
          className="hud-chip" style={{ animationDelay: `${-i * 0.45}s` }} disabled={disabled} onClick={() => onSelect(v)}>
          <span className="hud-chip-in">
            {icons ? <img src={icons[v]} alt="" draggable={false} /> : <span className="hud-chip-ph">{chipLabel(v)}</span>}
          </span>
          <span className="hud-count">{chipLabel(v)} <span className="faint">×{chips[v]}</span></span>
        </button>
      ))}
      <button type="button" className="hud-cash" onClick={onCashier} disabled={disabled}>Caja</button>
    </div>
  );
}

/** Caja: comprar fichas con el saldo, o venderlas y recibir lo que valen. */
export function Cashier({ values, chips, available, onChange, onClose }: {
  values: number[]; chips: Chips; available: number; onChange: (c: Chips) => void; onClose: () => void;
}) {
  const icons = useIcons();
  const [mode, setMode] = useState<'buy' | 'sell'>(chipsValue(chips) > 0 && available < Math.min(...values) ? 'sell' : 'buy');
  const [draft, setDraft] = useState<Chips>({});
  const amount = chipsValue(draft);
  const left = available - amount; // efectivo que queda si compra
  const set = (v: number, n: number) => setDraft({ ...draft, [v]: Math.max(0, n) });
  const switchTo = (m: 'buy' | 'sell') => { setMode(m); setDraft({}); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  function confirm() {
    if (!amount) return;
    if (mode === 'buy') onChange(addChips(chips, draft));
    else {
      const next: Chips = { ...chips };
      for (const [v, n] of Object.entries(draft)) next[Number(v)] = (next[Number(v)] ?? 0) - n;
      onChange(next);
    }
    toast(mode === 'buy' ? `Compraste ${money(amount)} en fichas.` : `Vendiste fichas: recibiste ${money(amount)} en efectivo.`, 'win');
    onClose();
  }
  const rows = mode === 'buy' ? values : values.filter((v) => (chips[v] ?? 0) > 0);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal cashier" role="dialog" aria-modal="true" aria-label="Caja de fichas" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Caja</h2>
          <button className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'buy'} onClick={() => switchTo('buy')}>Comprar fichas</button>
          <button role="tab" aria-selected={mode === 'sell'} onClick={() => switchTo('sell')}>Vender fichas</button>
        </div>
        <div className="stack-sm">
          <div className="kv"><span>Efectivo</span><b className="num">{money(available)}</b></div>
          <div className="kv"><span>En fichas</span><b className="num">{money(chipsValue(chips))}</b></div>
        </div>
        {rows.length === 0 ? <div className="empty">{mode === 'sell' ? 'No tenés fichas para vender.' : 'No hay fichas disponibles.'}</div> : (
          <div className="cashier-rows">
            {rows.map((v) => {
              const n = draft[v] ?? 0;
              const max = mode === 'buy' ? n + Math.floor(left / v) : chips[v] ?? 0;
              return (
                <div key={v} className="cashier-row">
                  <span className="cashier-chip">{icons ? <img src={icons[v]} alt="" /> : null}</span>
                  <div><b className="num">{money(v)}</b>{mode === 'sell' && <div className="faint" style={{ fontSize: 12 }}>Tenés {chips[v]}</div>}</div>
                  <div className="stepper">
                    <button className="btn btn-sm" onClick={() => set(v, n - 1)} disabled={n === 0} aria-label={`Una ficha de ${money(v)} menos`}>−</button>
                    <span className="num">{n}</span>
                    <button className="btn btn-sm" onClick={() => set(v, n + 1)} disabled={n >= max} aria-label={`Una ficha de ${money(v)} más`}>+</button>
                  </div>
                  <button className="btn btn-sm btn-ghost" disabled={n >= max} onClick={() => set(v, max)}>{mode === 'buy' ? 'Máx.' : 'Todas'}</button>
                </div>
              );
            })}
          </div>
        )}
        <div className="kv cashier-total"><span>{mode === 'buy' ? 'Pagás' : 'Recibís en efectivo'}</span><b className="num">{money(amount)}</b></div>
        <div className="row" style={{ gap: 8 }}>
          {mode === 'sell'
            ? <button className="btn" style={{ flex: 1 }} disabled={!chipsValue(chips)} onClick={() => setDraft({ ...chips })}>Vender todas</button>
            : <button className="btn" style={{ flex: 1 }} onClick={onClose}>Cancelar</button>}
          <button className="btn btn-primary" style={{ flex: 1 }} disabled={!amount} onClick={confirm}>{mode === 'buy' ? `Comprar ${amount ? money(amount) : ''}` : `Vender ${amount ? money(amount) : ''}`}</button>
        </div>
      </div>
    </div>
  );
}
