/**
 * Provably fair (mismo esquema que Stake):
 *   bytes(ronda) = HMAC_SHA256(clave = semillaServidor, mensaje = `${semillaCliente}:${nonce}:${ronda}`)
 *   Cada 4 bytes forman un número en [0, 1): b0/256 + b1/256² + b2/256³ + b3/256⁴.
 *   Una ronda da 8 números; si un juego necesita más, se pasa a la ronda siguiente.
 * Este archivo no depende de Node ni del navegador: el HMAC lo pone quien lo usa.
 */
export type FloatSource = () => number;

export function floatsFromBytes(bytes: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + 4 <= bytes.length; i += 4) {
    out.push(bytes[i] / 256 + bytes[i + 1] / 256 ** 2 + bytes[i + 2] / 256 ** 3 + bytes[i + 3] / 256 ** 4);
  }
  return out;
}

/** Fuente de números a partir de una función que da los 32 bytes de cada ronda. */
export function floatStream(roundBytes: (round: number) => Uint8Array): FloatSource {
  let round = 0;
  let buf: number[] = [];
  return () => {
    if (buf.length === 0) buf = floatsFromBytes(roundBytes(round++));
    return buf.shift()!;
  };
}

/** Fuente a partir de una lista ya calculada (para verificar en el navegador). */
export function floatList(list: number[]): FloatSource {
  let i = 0;
  return () => {
    if (i >= list.length) throw new Error('Faltan números para verificar esta apuesta');
    return list[i++];
  };
}

export function hmacMessage(clientSeed: string, nonce: number, round: number): string {
  return `${clientSeed}:${nonce}:${round}`;
}

/** Mezcla de Fisher–Yates con la fuente de números. */
export function shuffle<T>(items: readonly T[], next: FloatSource): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
