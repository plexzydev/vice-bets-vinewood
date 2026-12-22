import { describe, expect, it } from 'vitest';
import { makeApp, login } from './helpers.js';
import { createSession } from '../server/security/session.js';
import { parseTrustProxy } from '../server/config.js';
import { SqliteDriver } from '../server/db/driver.js';

/** Arreglos de la auditoría de seguridad: cada uno con su prueba. */
describe('blindaje', () => {
  it('un admin no puede ajustarse saldo ni aprobarse (ni rechazarse) un retiro propio', async () => {
    const { app, db } = await makeApp();
    try {
      const admin = await login(app, 'admin');
      const me = (await admin.get('/api/me')).json.user;
      // El banco simulado paga solo; acá se arma un retiro manual como los de la API real.
      const manual = async (userId: number, amount: number) => (await db.run("INSERT INTO transfers (user_id, kind, amount, status, idempotency_key, provider_ref, created_at, updated_at) VALUES (?, 'withdraw', ?, 'pending', ?, 'manual', 0, 0)", [userId, amount, 'k' + Math.random()])).lastId;
      expect((await admin.post(`/api/admin/players/${me.id}/adjust`, { amount: 1_000_000, note: 'para mí' })).status).toBe(403);
      const mine = { id: await manual(me.id, 50_000) };
      expect((await admin.post(`/api/admin/withdrawals/${mine.id}/paid`, {})).status).toBe(403);
      expect((await admin.post(`/api/admin/withdrawals/${mine.id}/reject`, {})).status).toBe(403);
      // Sobre otro jugador sí puede, y el rechazo devuelve la plata una sola vez
      const demo = await login(app, 'demo');
      const before = (await demo.get('/api/wallet')).json.balance;
      const theirs = { id: await manual((await demo.get('/api/me')).json.user.id, 40_000) };
      const [r1, r2] = await Promise.all([admin.post(`/api/admin/withdrawals/${theirs.id}/reject`, {}), admin.post(`/api/admin/withdrawals/${theirs.id}/reject`, {})]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      expect((await demo.get('/api/wallet')).json.balance).toBe(before + 40_000);
    } finally {
      await app.close();
    }
  });

  it('la suspensión es de toda la cuenta: con otro personaje tampoco entra', async () => {
    const { app, db } = await makeApp();
    try {
      const admin = await login(app, 'admin');
      const demo = await login(app, 'demo');
      const me = (await demo.get('/api/me')).json.user;
      const acc = await db.get<{ account_id: string; username: string }>('SELECT account_id, username FROM users WHERE id = ?', [me.id]);
      // Segundo personaje de la misma cuenta, con su sesión abierta
      const ins = await db.run("INSERT INTO users (external_id, username, display_name, role, account_id, character_id, created_at) VALUES (?, ?, 'Otro Personaje', 'player', ?, 'pj-2', 0)", [acc!.account_id + ':pj-2', acc!.username, acc!.account_id]);
      await db.run('INSERT INTO wallets (user_id, balance, updated_at) VALUES (?, 0, 0)', [ins.lastId]);
      const token = await createSession(db, ins.lastId, null, 'test');
      const other = (await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: `vb_sid=${token}` } })).json();
      expect(other.user?.displayName ?? other.user?.name).toBeTruthy();
      expect((await admin.post(`/api/admin/players/${me.id}/disabled`, { disabled: true, note: 'trampa' })).status).toBe(200);
      const after = (await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: `vb_sid=${token}` } })).json();
      expect(after.user).toBeNull();
      await expect(login(app, 'demo')).rejects.toThrow(/403/);
      // Reactivar devuelve el acceso a toda la cuenta
      expect((await admin.post(`/api/admin/players/${me.id}/disabled`, { disabled: false })).status).toBe(200);
      await login(app, 'demo');
    } finally {
      await app.close();
    }
  });

  it('como mucho 3 sesiones abiertas por personaje', async () => {
    const { app, db } = await makeApp();
    try {
      for (let i = 0; i < 6; i++) await login(app, 'demo');
      const me = (await (await login(app, 'demo')).get('/api/me')).json.user;
      const n = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [me.id]);
      expect(n!.n).toBeLessThanOrEqual(3);
    } finally {
      await app.close();
    }
  });

  it('detrás de un proxy nunca se confía en cualquier X-Forwarded-For', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('true')).toBe(1);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy('99')).toBe(5);
    expect(parseTrustProxy('10.0.0.1')).toBe('10.0.0.1');
  });

  it('con X-Forwarded-For inventado no se esquiva el límite de ingresos', async () => {
    const { app } = await makeApp({ trustProxy: 1 });
    try {
      let blocked = 0;
      for (let i = 0; i < 30; i++) {
        const r = await app.inject({
          method: 'POST', url: '/api/auth/login', remoteAddress: '203.0.113.9',
          headers: { origin: 'http://localhost:5174', 'x-requested-with': 'vices-bets', 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${i}, 10.0.0.2` },
          payload: { username: 'nadie', password: 'x' },
        });
        if (r.statusCode === 429) blocked++;
      }
      expect(blocked).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });

  it('una escritura de afuera no queda atrapada en una transacción abierta que después se deshace', async () => {
    const db = new SqliteDriver(':memory:');
    await db.exec('CREATE TABLE t (v TEXT)');
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const tx = db.transaction(async (t) => {
      await t.run("INSERT INTO t VALUES ('adentro')");
      await gate;
      throw new Error('falla');
    }).catch(() => 'deshecha');
    const outside = db.run("INSERT INTO t VALUES ('afuera')");
    open();
    expect(await tx).toBe('deshecha');
    await outside;
    expect(await db.all('SELECT v FROM t')).toEqual([{ v: 'afuera' }]);
    await db.close();
  });
});

describe('rol Dueño', () => {
  it('el dueño es admin y puede darse cosas a sí mismo; un admin común no puede tocar al dueño', async () => {
    // demo (mock-1) es dueño; admin (mock-2) es admin común
    const { app } = await makeApp({ ownerAccountIds: ['mock-1'] });
    try {
      const owner = await login(app, 'demo');
      const admin = await login(app, 'admin');
      const me = (await owner.get('/api/me')).json.user;
      expect(me.role).toBe('admin');
      expect(me.owner).toBe(true);
      expect((await admin.get('/api/me')).json.user.owner).toBe(false);
      // El dueño se da Diamante y se ajusta saldo a sí mismo
      expect((await owner.post(`/api/admin/players/${me.id}/vip`, { level: 5, days: 365, note: 'dueño' })).status).toBe(200);
      expect((await owner.get('/api/me')).json.user.profile.vip).toBe(5);
      expect((await owner.post(`/api/admin/players/${me.id}/adjust`, { amount: 1000, note: 'prueba dueño' })).status).toBe(200);
      // Un admin común no puede tocar al dueño (ni saldo, ni membresía, ni suspender, ni moderar)
      expect((await admin.post(`/api/admin/players/${me.id}/adjust`, { amount: -1000, note: 'prueba' })).status).toBe(403);
      expect((await admin.post(`/api/admin/players/${me.id}/vip`, { level: 0, note: 'quitar' })).status).toBe(403);
      expect((await admin.post(`/api/admin/players/${me.id}/disabled`, { disabled: true, note: 'prueba' })).status).toBe(403);
      expect((await admin.post(`/api/admin/players/${me.id}/profile/clear`, { note: 'prueba' })).status).toBe(403);
      // El admin común sigue sin poder darse cosas a sí mismo
      const adm = (await admin.get('/api/me')).json.user;
      expect((await admin.post(`/api/admin/players/${adm.id}/vip`, { level: 5, days: 30, note: 'para mí' })).status).toBe(403);
      // El dueño sí puede actuar sobre el admin
      expect((await owner.post(`/api/admin/players/${adm.id}/vip`, { level: 2, days: 30, note: 'premio' })).status).toBe(200);
      const list = (await owner.get('/api/admin/players')).json.players;
      expect(list.find((p: any) => p.id === me.id).owner).toBe(true);
    } finally {
      await app.close();
    }
  });
});
