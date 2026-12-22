/** Montos: enteros (dólares del personaje). Multiplicadores: enteros en centésimas (m100 = 250 → 2,50x). */
export function payoutFor(amount: number, m100: number): number {
  return Number((BigInt(amount) * BigInt(m100)) / 100n);
}

export function formatMult(m100: number): string {
  return (m100 / 100).toFixed(2).replace('.', ',') + 'x';
}

export function formatMoney(n: number): string {
  return '$' + Math.trunc(n).toLocaleString('es-AR');
}

/**
 * Ganancia máxima por jugada: el jugador cobra como mucho su apuesta más el tope.
 * (En la base se llama max_payout; desde 20/12/2026 significa ganancia máxima, no pago total.)
 */
export function capWin(amount: number, payout: number, maxWin: number): number {
  return Math.min(payout, amount + maxWin);
}
