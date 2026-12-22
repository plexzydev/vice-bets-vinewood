import { createHmac, randomBytes } from 'node:crypto';
import type { SqlDriver } from './db/driver.js';
import { floatStream, hmacMessage, type FloatSource } from '../shared/fair.js';
import { sha256hex } from './security/tokens.js';
import { Errors } from './errors.js';
import { clock } from './clock.js';

export interface SeedRow {
  id: number;
  server_seed: string;
  server_seed_hash: string;
  client_seed: string;
  nonce: number;
}

export const CLIENT_SEED_RE = /^[A-Za-z0-9_.-]{1,64}$/;

export function roundBytes(serverSeed: string, clientSeed: string, nonce: number, round: number): Uint8Array {
  return createHmac('sha256', serverSeed).update(hmacMessage(clientSeed, nonce, round)).digest();
}

export function floatsFor(serverSeed: string, clientSeed: string, nonce: number): FloatSource {
  return floatStream((round) => roundBytes(serverSeed, clientSeed, nonce, round));
}

/** El número k-ésimo de una apuesta (para juegos de varios pasos, sin recalcular todo). */
export function floatAt(serverSeed: string, clientSeed: string, nonce: number, k: number): number {
  const b = roundBytes(serverSeed, clientSeed, nonce, Math.floor(k / 8));
  const i = (k % 8) * 4;
  return b[i] / 256 + b[i + 1] / 256 ** 2 + b[i + 2] / 256 ** 3 + b[i + 3] / 256 ** 4;
}

async function createSeed(tx: SqlDriver, userId: number, clientSeed?: string): Promise<void> {
  const serverSeed = randomBytes(32).toString('hex');
  await tx.run('INSERT INTO fair_seeds (user_id, server_seed, server_seed_hash, client_seed, nonce, active, created_at) VALUES (?, ?, ?, ?, 0, 1, ?)', [
    userId, serverSeed, sha256hex(serverSeed), clientSeed ?? randomBytes(10).toString('hex'), clock.now(),
  ]);
}

export async function activeSeed(tx: SqlDriver, userId: number): Promise<SeedRow> {
  let s = await tx.get<SeedRow>('SELECT id, server_seed, server_seed_hash, client_seed, nonce FROM fair_seeds WHERE user_id = ? AND active = 1', [userId]);
  if (!s) {
    await createSeed(tx, userId);
    s = await tx.get<SeedRow>('SELECT id, server_seed, server_seed_hash, client_seed, nonce FROM fair_seeds WHERE user_id = ? AND active = 1', [userId]);
  }
  return s!;
}

/** Toma el nonce actual y lo incrementa en el mismo paso (cada apuesta usa un nonce distinto). */
export async function consumeNonce(tx: SqlDriver, userId: number): Promise<SeedRow> {
  await activeSeed(tx, userId);
  const s = await tx.get<SeedRow>(
    'UPDATE fair_seeds SET nonce = nonce + 1 WHERE user_id = ? AND active = 1 RETURNING id, server_seed, server_seed_hash, client_seed, nonce - 1 AS nonce',
    [userId],
  );
  return s!;
}

/**
 * Cambia el par de semillas: revela la semilla del servidor anterior y publica el hash de una nueva.
 * No se permite con juegos abiertos: revelar la semilla dejaría ver, por ejemplo, dónde están las minas.
 */
export async function rotateSeed(tx: SqlDriver, userId: number, clientSeed: string): Promise<void> {
  if (!CLIENT_SEED_RE.test(clientSeed)) throw Errors.badRequest('semilla_invalida', 'La semilla del cliente tiene que tener entre 1 y 64 caracteres (letras, números, punto, guion o guion bajo).');
  const open = await tx.get('SELECT 1 FROM bets WHERE user_id = ? AND status = ? LIMIT 1', [userId, 'open']);
  if (open) throw Errors.conflict('juego_abierto', 'Terminá los juegos en curso antes de cambiar las semillas.');
  await tx.run('UPDATE fair_seeds SET active = 0, revealed_at = ? WHERE user_id = ? AND active = 1', [clock.now(), userId]);
  await createSeed(tx, userId, clientSeed);
}

export async function fairInfo(db: SqlDriver, userId: number) {
  const cur = await db.get<SeedRow>('SELECT id, server_seed_hash, client_seed, nonce FROM fair_seeds WHERE user_id = ? AND active = 1', [userId]);
  const prev = await db.get<SeedRow & { revealed_at: number }>(
    'SELECT server_seed, server_seed_hash, client_seed, nonce, revealed_at FROM fair_seeds WHERE user_id = ? AND active = 0 ORDER BY id DESC LIMIT 1',
    [userId],
  );
  return {
    current: cur ? { serverSeedHash: cur.server_seed_hash, clientSeed: cur.client_seed, nonce: cur.nonce } : null,
    previous: prev ? { serverSeed: prev.server_seed, serverSeedHash: prev.server_seed_hash, clientSeed: prev.client_seed, nonces: prev.nonce, revealedAt: prev.revealed_at } : null,
  };
}
