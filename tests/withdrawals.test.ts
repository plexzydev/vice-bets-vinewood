import { describe, expect, it } from 'vitest';
import { fund, login, makeApp, type Client } from './helpers.js';
import type { PayoutResult } from '../server/vwrp/types.js';

/** App con dos admins posibles y un proveedor cuyo pago se controla desde la prueba. */
async function setup(payout?: () => Promise<PayoutResult>, needsFleeca = false) {
  const { MockVwrp } = await import('../server/vwrp/mock.js');
  const { PASSWORDS } = await import('./helpers.js');
  let mock: InstanceType<typeof MockVwrp> | undefined;
  const calls: string[] = [];
  const { app, db } = await makeApp({}, {
    loginMode: 'password' as const,
    needsFleeca,
    loginWithPassword: (u: string, p: string) => mock!.loginWithPassword(u, p),
    characterBalance: (a: string, c: string) => mock!.characterBalance(a, c),
    charge: (...a: Parameters<InstanceType<typeof MockVwrp>['charge']>) => mock!.charge(...a),
    chargeStatus: (r: string) => mock!.chargeStatus(r),
    payout: async (_a: string, _c: string, _n: number, key: string) => { calls.push(key); return payout ? payout() : { status: 'manual' as const, providerRef: 'manual' }; },
  });
  mock = new MockVwrp(db);
  await MockVwrp.seed(db, `demo|${PASSWORDS.demo}|Tomás Ríos|5000000;admin|${PASSWORDS.admin}|Valentina Sosa|5000000`);
  const demo = await login(app, 'demo');
  const admin = await login(app, 'admin');
  await fund(demo, 1_000_000);
  return { app, db, demo, admin, calls };
}
const ask = (c: Client, amount: number, extra = {}) => c.post('/api/wallet/withdraw', { amount, ...extra });
const balance = async (c: Client) => (await c.get('/api/wallet')).json.balance as number;

describe('límite de retiros sin aprobación', () => {
  it('exactamente el límite pasa; un retiro de más se congela, abre la consulta y bloquea otros', async () => {
    const { app, demo, admin, calls } = await setup(async () => ({ status: 'completed', providerRef: 'x' }));
    try {
      expect((await ask(demo, 200_000)).json.transfer).toMatchObject({ status: 'completed', review: false });
      const r = await ask(demo, 1);
      expect(r.status).toBe(400); // mínimo
      const big = (await ask(demo, 300_000)).json.transfer;
      expect(big).toMatchObject({ status: 'pending', review: true, approved: false });
      expect(calls).toHaveLength(1); // no se le pidió a VW-RP
      expect((await demo.post(`/api/wallet/transfers/${big.id}/refresh`, {})).json.transfer.status).toBe('pending');
      expect(calls).toHaveLength(1); // "revisar" no saltea la aprobación
      expect(await balance(demo)).toBe(500_000);
      expect((await demo.get('/api/wallet')).json.frozen).toEqual({ ticketId: big.ticketId, amount: 300_000 });
      expect((await ask(demo, 100)).json.error.code).toBe('retiros_congelados');
      // La consulta: a nombre del jugador, firmada por el sistema y sin leer
      const t = (await demo.get(`/api/support/tickets/${big.ticketId}`)).json.ticket;
      expect(t).toMatchObject({ category: 'billetera', status: 'abierto' });
      expect(t.messages[0]).toMatchObject({ fromStaff: true, author: 'Aviso automático' });
      // No le ocupa lugar: puede abrir sus 3 consultas igual
      for (let i = 0; i < 3; i++) expect((await demo.post("/api/support/tickets", { category: "otro", subject: "Consulta " + i, body: "Una consulta cualquiera del jugador." })).status).toBe(200);
      // Aprobado: se paga solo si VW-RP puede, y la cuenta vuelve a empezar
      expect((await admin.post(`/api/admin/withdrawals/${big.id}/approve`, {})).json.state).toBe('completed');
      expect(calls).toHaveLength(2);
      expect((await ask(demo, 150_000)).json.transfer.review).toBe(false);
      // El jugador no ve las notas internas de la consulta
      expect((await demo.get(`/api/support/tickets/${big.ticketId}`)).json.ticket.messages).toHaveLength(1);
      expect((await admin.get(`/api/admin/support/${big.ticketId}`)).json.ticket.messages).toHaveLength(2);
    } finally { await app.close(); }
  });

  it('en partes: al pasar el límite se congelan también los pendientes; rechazar devuelve el saldo una sola vez', async () => {
    const { app, demo, admin } = await setup();
    try {
      const a = (await ask(demo, 90_000)).json.transfer;
      const b = (await ask(demo, 90_000)).json.transfer;
      expect([a.review, b.review]).toEqual([false, false]);
      const c = (await ask(demo, 90_000)).json.transfer;
      const list = (await admin.get('/api/admin/withdrawals')).json.withdrawals;
      expect(list.map((x: any) => [x.id, x.review, x.ticketId])).toEqual([a, b, c].map((x) => [x.id, true, c.ticketId]));
      const rs = await Promise.all([1, 2].map(() => admin.post(`/api/admin/withdrawals/${c.id}/reject`, { note: '<b>no</b>' })));
      expect(rs.map((r) => r.status).sort()).toEqual([200, 409]); // la nota con etiquetas no frena el rechazo
      expect(await balance(demo)).toBe(820_000);
      expect((await ask(demo, 100)).status).toBe(409); // siguen a y b congelados
      const ap = await Promise.all([1, 2].map(() => admin.post(`/api/admin/withdrawals/${a.id}/approve`, {})));
      expect(ap.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await admin.post(`/api/admin/withdrawals/${b.id}/reject`, {})).status).toBe(200);
      expect((await ask(demo, 100)).json.transfer.review).toBe(false);
    } finally { await app.close(); }
  });

  it('pedidos a la vez no esquivan el límite, y los retiros viejos no suman', async () => {
    const { app, db, demo } = await setup();
    try {
      const rs = await Promise.all(Array.from({ length: 5 }, () => ask(demo, 90_000)));
      expect(rs.filter((r) => r.status === 200)).toHaveLength(3);
      expect(await balance(demo)).toBe(1_000_000 - 270_000);
      await db.run("UPDATE transfers SET status = 'completed', review = 0, created_at = created_at - ? WHERE kind = 'withdraw'", [8 * 86_400_000]);
      expect((await ask(demo, 190_000)).json.transfer.review).toBe(false);
    } finally { await app.close(); }
  });

  it('si VW-RP no contesta al aprobar, no se puede rechazar ni pagar a mano: se reintenta con la misma clave', async () => {
    let up = false;
    const { app, demo, admin, calls } = await setup(async () => { if (!up) throw new Error('caído'); return { status: 'completed', providerRef: 'x' }; });
    try {
      const t = (await ask(demo, 250_000)).json.transfer;
      const url = `/api/admin/withdrawals/${t.id}`;
      expect((await admin.post(`${url}/approve`, {})).json.state).toBe('paying');
      expect((await admin.post(`${url}/reject`, {})).status).toBe(409);
      expect((await admin.post(`${url}/paid`, {})).status).toBe(409);
      up = true;
      expect((await admin.post(`${url}/approve`, {})).json.state).toBe('completed');
      expect(new Set(calls).size).toBe(1);
    } finally { await app.close(); }
  });

  it('pide la cuenta Fleeca cuando transfiere el staff y la recuerda', async () => {
    const { app, demo, admin } = await setup(undefined, true);
    try {
      expect((await ask(demo, 1_000)).json.error.code).toBe('falta_cuenta');
      expect((await ask(demo, 1_000, { fleeca: '12345' })).status).toBe(400);
      expect((await ask(demo, 1_000, { fleeca: '1234567890' })).status).toBe(200);
      expect(await balance(demo)).toBe(999_000);
      expect((await demo.get('/api/wallet')).json).toMatchObject({ needsFleeca: true, fleeca: '1234567890' });
      expect((await admin.get('/api/admin/withdrawals')).json.withdrawals[0].fleeca).toBe('1234567890');
    } finally { await app.close(); }
  });
});

describe('alertas de prueba', () => {
  it('crean retiros y consultas sin mover dinero, ni contar para el límite, ni llegar a VW-RP', async () => {
    const { app, db, demo, admin, calls } = await setup();
    try {
      expect((await demo.post('/api/admin/withdrawals/test', {})).status).toBe(403);
      const r = await admin.post('/api/admin/withdrawals/test', {});
      expect(r.json.withdrawals).toHaveLength(5);
      expect(r.json.tickets).toHaveLength(2);
      expect((await admin.post('/api/admin/withdrawals/test', {})).json.error.code).toBe('pruebas_pendientes');
      const w = (await admin.get('/api/wallet')).json;
      expect(w).toMatchObject({ balance: 0, frozen: null, transfers: [] });
      const [a, b, ...rest] = r.json.withdrawals as number[];
      expect((await admin.post(`/api/admin/withdrawals/${a}/approve`, {})).json.state).toBe('transfer');
      expect((await admin.post(`/api/admin/withdrawals/${a}/paid`, {})).json.state).toBe('completed');
      for (const id of [b, ...rest]) expect((await admin.post(`/api/admin/withdrawals/${id}/reject`, {})).status).toBe(200);
      expect(calls).toHaveLength(0);
      expect((await admin.get('/api/wallet')).json.balance).toBe(0);
      expect((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM ledger WHERE user_id = (SELECT user_id FROM transfers WHERE id = ?)", [a]))!.n).toBe(0);
      const ev = await db.all<{ kind: string; payload: string }>('SELECT kind, payload FROM bot_events ORDER BY id');
      expect(ev.filter((e) => e.kind === 'withdraw_manual')).toHaveLength(5);
      expect(ev.filter((e) => e.kind === 'support_new')).toHaveLength(2);
      expect(ev.filter((e) => e.kind === 'withdraw_manual').every((e) => JSON.parse(e.payload).test === true)).toBe(true);
      expect((await admin.post('/api/admin/withdrawals/test', {})).status).toBe(200);
    } finally { await app.close(); }
  });
});
