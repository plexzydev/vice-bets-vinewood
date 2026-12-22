import { useEffect, useState } from 'react';
import { CHIP_VALUES } from '../three/textures';

/**
 * Fichas del jugador para la ruleta. Son solo una forma de ver parte del saldo: el servidor
 * sigue validando cada apuesta contra el saldo real. Se guardan por usuario en el navegador.
 */
export type Chips = Record<number, number>;

export const chipsValue = (c: Chips) => Object.entries(c).reduce((a, [v, n]) => a + Number(v) * n, 0);
export const chipsCount = (c: Chips) => Object.values(c).reduce((a, n) => a + n, 0);

/** Descompone un monto en fichas de las denominaciones permitidas (de mayor a menor). */
export function breakInto(amount: number, values: readonly number[]): Chips {
  const out: Chips = {};
  let left = amount;
  for (const v of [...values].sort((a, b) => b - a)) {
    const n = Math.floor(left / v);
    if (n > 0) { out[v] = n; left -= n * v; }
  }
  return out;
}

export function addChips(a: Chips, b: Chips): Chips {
  const out: Chips = { ...a };
  for (const [v, n] of Object.entries(b)) out[Number(v)] = (out[Number(v)] ?? 0) + n;
  return out;
}

/** Saca fichas (de las más chicas a las más grandes) hasta que el valor no supere el tope. */
export function clampChips(c: Chips, max: number): Chips {
  const out: Chips = { ...c };
  for (const v of [...CHIP_VALUES]) {
    while ((out[v] ?? 0) > 0 && chipsValue(out) > max) out[v]--;
  }
  return out;
}

function sanitize(x: unknown): Chips {
  const out: Chips = {};
  if (x && typeof x === 'object') {
    for (const v of CHIP_VALUES) {
      const n = (x as Record<string, unknown>)[String(v)];
      if (typeof n === 'number' && Number.isInteger(n) && n > 0 && n < 1e6) out[v] = n;
    }
  }
  return out;
}

export function useChipBank(userId: number | null) {
  const key = userId ? `vb_chips_${userId}` : null;
  const [chips, setChipsState] = useState<Chips>({});
  useEffect(() => {
    if (!key) { setChipsState({}); return; }
    try { setChipsState(sanitize(JSON.parse(localStorage.getItem(key) ?? '{}'))); } catch { setChipsState({}); }
  }, [key]);
  const setChips = (next: Chips | ((c: Chips) => Chips)) => {
    setChipsState((prev) => {
      const v = typeof next === 'function' ? next(prev) : next;
      const clean: Chips = {};
      for (const [d, n] of Object.entries(v)) if (n > 0) clean[Number(d)] = n;
      if (key) try { localStorage.setItem(key, JSON.stringify(clean)); } catch { /* sin almacenamiento */ }
      return clean;
    });
  };
  return [chips, setChips] as const;
}
