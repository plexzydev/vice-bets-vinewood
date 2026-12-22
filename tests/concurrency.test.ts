/**
 * Concurrencia del saldo: apuestas, retiros y retiros de ganancias en paralelo.
 * Invariantes: el saldo nunca es negativo, cada movimiento del libro mayor encadena con el anterior,
 * y el saldo final es exactamente depósitos − apuestas + premios.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { makeApp, login, fund, type Client } from './helpers.js';
import type { SqlDriver } from '../server/db/driver.js';
import { SqliteDriver } from '../server/db/driver.js';
import { migrate } from '../server/db/schema.js';
import { floatsFor } from '../server/fair.js';
import { minePositions } from '../shared/games/mines.js';

let app: FastifyInstance;
let db: SqlDriver;
let demo: Client;

beforeAll(async () => {
  ({ app, db } = await makeApp());
  demo = await login(app, 'demo');
});
afterAll(() => app.close());

async function checkLedger(userId: number) {
  const rows = await db.all<{ amount: number; balance_after: number }>('SELECT amount, balance_after FROM ledger WHERE user_id = ? ORDER BY id', [userId]);
  let bal = 0;
  for (const r of rows) {
    bal += r.amount;
    expect(r.balance_after).toBe(bal);
    expect(r.balance_after).toBeGreaterThanOrEqual(0);
  }
  const w = await db.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = ?', [userId]);
  expect(w!.balance).toBe(bal);
  return bal;
}

describe('apuestas en paralelo', () => {
  it('200 apuestas a la vez con saldo para 20: nunca queda negativo ni se pierde un peso', async () => {
    await fund(demo, 20_000);
    const results = await Promise.all(
      Array.from({ length: 200 }, (_, i) =>
        i % 2 === 0
          ? demo.post('/api/games/dados/roll', { amount: 1000, bet: { type: 'sum', value: 12 } })
          : demo.post('/api/games/ruleta/spin', { bets: [{ key: 'n0', amount: 1000 }] }),
      ),
    );
    const ok = results.filter((r) => r.status === 200);
    const broke = results.filter((r) => r.json?.error?.code === 'saldo_insuficiente');
    expect(ok.length + broke.length).toBe(200);
    expect(ok.length).toBeGreaterThanOrEqual(20);
    const final = await checkLedger(1);
    const bets = await db.get<{ a: number; p: number }>("SELECT SUM(amount) AS a, SUM(payout) AS p FROM bets WHERE user_id = 1 AND status = 'settled'");
    expect(final).toBe(20_000 - bets!.a + bets!.p);
    // Los nonces nunca se repiten
    const n = await db.get<{ c: number; d: number }>('SELECT COUNT(*) AS c, COUNT(DISTINCT seed_id || \':\' || nonce) AS d FROM bets WHERE user_id = 1');
    expect(n!.c).toBe(n!.d);
  });

  it('retiros en paralelo: no se puede retirar dos veces el mismo dinero', async () => {
    const c = await login(app, 'admin');
    await fund(c, 10_000);
    const results = await Promise.all(Array.from({ length: 8 }, () => c.post('/api/wallet/withdraw', { amount: 3000 })));
    expect(results.filter((r) => r.status === 200 && r.json.transfer.status === 'completed')).toHaveLength(3);
    expect((await c.get('/api/wallet')).json.balance).toBe(1000);
    await checkLedger(2);
  });

  it('retirar ganancias de minas 10 veces a la vez paga una sola vez', async () => {
    const before = (await demo.get('/api/me')).json.balance;
    if (before < 1000) await fund(demo, 5000);
    const start = await demo.post('/api/games/minas/start', { amount: 1000, mines: 3 });
    expect(start.status).toBe(200);
    const seed = (await db.get<{ server_seed: string; client_seed: string }>('SELECT server_seed, client_seed FROM fair_seeds WHERE active = 1 AND user_id = 1'))!;
    const mines = minePositions(floatsFor(seed.server_seed, seed.client_seed, start.json.fair.nonce), 3);
    await demo.post('/api/games/minas/reveal', { tile: [...Array(25).keys()].find((t) => !mines.includes(t))! });
    const outs = await Promise.all(Array.from({ length: 10 }, () => demo.post('/api/games/minas/cashout')));
    expect(outs.filter((r) => r.status === 200)).toHaveLength(1);
    const wins = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE kind = 'win' AND ref = ?", [`bet:${start.json.bet.id}`]);
    expect(wins!.n).toBe(1);
    await checkLedger(1);
  });

  it('blackjack: doblar dos veces a la vez solo descuenta una vez', async () => {
    for (let i = 0; i < 20; i++) {
      const s = await demo.post('/api/games/blackjack/start', { amount: 500 });
      if (s.json.state?.actions?.includes('double')) {
        const outs = await Promise.all([demo.post('/api/games/blackjack/action', { action: 'double' }), demo.post('/api/games/blackjack/action', { action: 'double' })]);
        expect(outs.filter((r) => r.status === 200)).toHaveLength(1);
        const bet = await db.get<{ amount: number }>('SELECT amount FROM bets WHERE id = ?', [s.json.bet.id]);
        expect(bet!.amount).toBe(1000);
        break;
      }
      if (s.json.state?.phase === 'player') await demo.post('/api/games/blackjack/action', { action: 'stand' });
    }
    await checkLedger(1);
  });
});

describe('varios procesos sobre el mismo archivo', () => {
  it('4 procesos descuentan a la vez: exactamente los que alcanzan, sin saldo negativo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vices-'));
    const file = join(dir, 'conc.db');
    const d = new SqliteDriver(file);
    await migrate(d);
    await d.run("INSERT INTO users (id, external_id, account_id, character_id, username, display_name, created_at) VALUES (1, 'x:1', 'x', '1', 'u', 'U', 0)");
    await d.run('INSERT INTO wallets (user_id, balance, updated_at) VALUES (1, 50000, 0)');
    await d.close();
    const code = `
      const { workerData, parentPort } = require('node:worker_threads');
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(workerData.file);
      db.exec('PRAGMA busy_timeout = 10000');
      let ok = 0, fail = 0;
      for (let i = 0; i < 250; i++) {
        db.exec('BEGIN IMMEDIATE');
        const r = db.prepare('UPDATE wallets SET balance = balance - 100 WHERE user_id = 1 AND balance >= 100 RETURNING balance').get();
        if (r) { db.prepare("INSERT INTO ledger (user_id, kind, amount, balance_after, ref, created_at) VALUES (1, 'bet', -100, ?, 'w', 0)").run(r.balance); ok++; } else fail++;
        db.exec('COMMIT');
      }
      db.close();
      parentPort.postMessage({ ok, fail });
    `;
    const runs = await Promise.all(
      Array.from({ length: 4 }, () => new Promise<{ ok: number; fail: number }>((res, rej) => {
        const w = new Worker(code, { eval: true, workerData: { file } });
        w.on('message', res);
        w.on('error', rej);
      })),
    );
    const ok = runs.reduce((s, r) => s + r.ok, 0);
    expect(ok).toBe(500); // 50.000 / 100
    const check = new SqliteDriver(file);
    expect((await check.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = 1'))!.balance).toBe(0);
    expect((await check.get<{ n: number }>('SELECT COUNT(*) AS n FROM ledger'))!.n).toBe(500);
    await check.close();
  });
});
