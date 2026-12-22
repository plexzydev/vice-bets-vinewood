import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, login, fund, type Client } from './helpers.js';
import type { SqliteDriver } from '../server/db/driver.js';
import { discordCreatedAt, LINK_BONUS } from '../server/discord.js';

const SECRET = 'clave-del-bot-de-prueba-'.padEnd(40, 'z');
const OLD_DISCORD = '175928847299117063'; // cuenta de 2016
const OLD_DISCORD_2 = '208460737180467200';
const newDiscord = () => ((BigInt(Date.now() - 1420070400000 - 86_400_000) << 22n) + 7n).toString(); // creada ayer

let app: FastifyInstance;
let db: SqliteDriver;

/** Pedido del bot: desde la misma máquina (inject llega como 127.0.0.1) y con la clave. */
async function bot(method: 'GET' | 'POST', url: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await app.inject({ method, url, headers: { 'x-bot-key': SECRET, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { payload: JSON.stringify(body) } : {}) });
  return { status: r.statusCode, json: r.body ? JSON.parse(r.body) : null };
}

async function codeFor(c: Client): Promise<string> {
  const r = await c.post('/api/discord/link-code', {});
  expect(r.status).toBe(200);
  return r.json.code;
}

beforeEach(async () => {
  const m = await makeApp({ botApiSecret: SECRET });
  app = m.app;
  db = m.db as SqliteDriver;
});
afterEach(async () => {
  await app.close();
});

describe('acceso a la API del bot', () => {
  it('sin clave, con clave falsa o llegando por el proxy, no entra', async () => {
    expect((await bot('GET', '/api/bot/vip', undefined, { 'x-bot-key': 'otra' })).status).toBe(401);
    const noKey = await app.inject({ method: 'GET', url: '/api/bot/vip' });
    expect(noKey.statusCode).toBe(401);
    // Con la clave correcta pero pasando por Caddy/Vercel (trae X-Forwarded-For): como si no existiera.
    expect((await bot('GET', '/api/bot/vip', undefined, { 'x-forwarded-for': '1.2.3.4' })).status).toBe(404);
    expect((await bot('GET', '/api/bot/vip')).status).toBe(200);
  });

  it('sin BOT_API_SECRET la API del bot no existe y no se pueden generar códigos', async () => {
    await app.close();
    const m = await makeApp();
    app = m.app;
    expect((await bot('GET', '/api/bot/vip')).status).toBe(404);
    const demo = await login(app, 'demo');
    expect((await demo.post('/api/discord/link-code', {})).status).toBe(409);
  });
});

describe('vincular Discord y bono', () => {
  it('vincula con el código, da $500 de bono una sola vez y el código no se reutiliza', async () => {
    const demo = await login(app, 'demo');
    const code = await codeFor(demo);
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const r = await bot('POST', '/api/bot/link', { code: code.toLowerCase(), discordId: OLD_DISCORD, discordName: 'tomas' });
    expect(r.status).toBe(200);
    expect(r.json.bonus).toMatchObject({ granted: LINK_BONUS, reason: 'ok' });
    expect(r.json.bonusBalance).toBe(LINK_BONUS);
    expect((await bot('POST', '/api/bot/link', { code, discordId: OLD_DISCORD })).status).toBe(400);
    const me = await bot('GET', `/api/bot/me?discordId=${OLD_DISCORD}`);
    expect(me.json).toMatchObject({ linked: true, bonus: LINK_BONUS, user: { name: 'Tomás Ríos' } });
    expect((await demo.get('/api/me')).json.bonus).toBe(LINK_BONUS);
    const st = (await demo.get('/api/discord/link')).json;
    expect(st.linked.name).toBe('tomas');
    expect(st.bonus.claimed).toBe(true);
    // Desvincular y volver a vincular no da otro bono
    expect((await demo.post('/api/discord/unlink', {})).status).toBe(200);
    const again = await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    expect(again.json.bonus).toMatchObject({ granted: 0, reason: 'ya_cobrado' });
    expect(again.json.bonusBalance).toBe(LINK_BONUS);
  });

  it('una cuenta de Discord nueva (menos de 30 días) vincula pero no cobra el bono', async () => {
    const demo = await login(app, 'demo');
    const id = newDiscord();
    const r = await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: id });
    expect(r.status).toBe(200);
    expect(r.json.bonus.reason).toBe('cuenta_nueva');
    expect(r.json.bonus.availableAt).toBe(discordCreatedAt(id) + 30 * 86_400_000);
    expect(r.json.bonusBalance).toBe(0);
  });

  it('el bono es uno por cuenta de VW-RP (otro personaje no cobra) y uno por cuenta de Discord', async () => {
    const demo = await login(app, 'demo');
    expect((await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD })).json.bonus.granted).toBe(LINK_BONUS);
    // Otro personaje de la misma cuenta de VW-RP, con otra cuenta de Discord: sin bono
    const demoUser = await db.get<{ account_id: string }>("SELECT account_id FROM users WHERE username = 'demo'");
    await db.run("INSERT INTO users (external_id, account_id, character_id, username, display_name, created_at) VALUES ('x-2', ?, 'c2', 'demo', 'Otro Personaje', 0)", [demoUser!.account_id]);
    const other = (await db.get<{ id: number }>("SELECT id FROM users WHERE external_id = 'x-2'"))!.id;
    await db.run('INSERT INTO wallets (user_id, balance, updated_at) VALUES (?, 0, 0)', [other]);
    await db.run("INSERT INTO discord_link_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)", [(await import('../server/security/tokens.js')).sha256hex('AAAABBBB'), other, Date.now() + 60_000]);
    expect((await bot('POST', '/api/bot/link', { code: 'AAAA-BBBB', discordId: OLD_DISCORD_2 })).json.bonus.reason).toBe('ya_cobrado');
    // La misma cuenta de Discord con otra cuenta de VW-RP: sin bono
    const otro = await login(app, 'otro');
    expect((await bot('POST', '/api/bot/link', { code: await codeFor(otro), discordId: OLD_DISCORD })).json.bonus.reason).toBe('ya_cobrado');
  });

  it('si VW-RP informa otra cuenta de Discord, no deja vincular', async () => {
    const demo = await login(app, 'demo');
    await db.run("UPDATE users SET discord_id = ? WHERE username = 'demo'", [OLD_DISCORD_2]);
    const r = await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    expect(r.status).toBe(403);
    expect((await bot('GET', `/api/bot/me?discordId=${OLD_DISCORD}`)).json.linked).toBe(false);
  });

  it('un código vencido no sirve', async () => {
    const demo = await login(app, 'demo');
    const code = await codeFor(demo);
    await db.run('UPDATE discord_link_codes SET expires_at = 1');
    expect((await bot('POST', '/api/bot/link', { code, discordId: OLD_DISCORD })).json.error.code).toBe('codigo_invalido');
  });
});

describe('saldo de bono', () => {
  it('se apuesta primero con el bono y todo lo cobrado va al saldo normal', async () => {
    const demo = await login(app, 'demo');
    await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    await fund(demo, 1_000);
    const r = await demo.post('/api/games/dados/roll', { amount: 300, bet: { type: 'seven' } });
    expect(r.status).toBe(200);
    // 300 salieron del bono; el saldo normal solo cambia por lo cobrado
    expect(r.json.bonus).toBe(LINK_BONUS - 300);
    expect(r.json.balance).toBe(1_000 + r.json.bet.payout);
    // La siguiente usa los 200 de bono que quedan y 100 del saldo normal
    const r2 = await demo.post('/api/games/dados/roll', { amount: 300, bet: { type: 'seven' } });
    expect(r2.json.bonus).toBe(0);
    expect(r2.json.balance).toBe(r.json.balance - 100 + r2.json.bet.payout);
    const used = await db.all<{ amount: number }>("SELECT amount FROM bonus_ledger WHERE kind = 'bet' ORDER BY id");
    expect(used.map((x) => x.amount)).toEqual([-300, -200]);
  });

  it('el bono no se puede retirar ni gastar en la tienda', async () => {
    const demo = await login(app, 'demo');
    await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    const w = await demo.post('/api/wallet/withdraw', { amount: 100 });
    expect(w.json.error.code).toBe('saldo_insuficiente');
    expect((await demo.get('/api/wallet')).json).toMatchObject({ balance: 0, bonus: LINK_BONUS });
    expect((await demo.post('/api/shop/vip', { level: 1 })).status).not.toBe(200);
    expect((await demo.get('/api/me')).json.bonus).toBe(LINK_BONUS);
  });

  it('dos apuestas a la vez no gastan el bono dos veces', async () => {
    const demo = await login(app, 'demo');
    await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    const rs = await Promise.all([1, 2, 3].map(() => demo.post('/api/games/dados/roll', { amount: 300, bet: { type: 'seven' } })));
    // Con $500 de bono y sin saldo, entra una sola; la segunda solo si la primera cobró algo
    const ok = rs.filter((r) => r.status === 200);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const w = await db.get<{ balance: number; bonus: number }>("SELECT balance, bonus FROM wallets WHERE user_id = (SELECT id FROM users WHERE username = 'demo')");
    expect(w!.bonus).toBeGreaterThanOrEqual(0);
    expect(w!.balance).toBeGreaterThanOrEqual(0);
  });
});

describe('avisos y retiros desde Discord', () => {
  const manual = async (userId: number, amount: number) => {
    await db.run("UPDATE wallets SET balance = balance - ? WHERE user_id = ?", [amount, userId]);
    return (await db.run("INSERT INTO transfers (user_id, kind, amount, status, idempotency_key, provider_ref, created_at, updated_at) VALUES (?, 'withdraw', ?, 'pending', ?, 'manual', 0, 0)", [userId, amount, 'k' + Math.random()])).lastId;
  };

  it('solo un admin (por su Discord de VW-RP) aprueba, paga o rechaza, y queda el aviso para el jugador', async () => {
    const demo = await login(app, 'demo');
    const admin = await login(app, 'admin');
    await fund(demo, 50_000);
    await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    const demoId = (await demo.get('/api/me')).json.user.id;
    const adminId = (await admin.get('/api/me')).json.user.id;
    await db.run('UPDATE users SET discord_id = ? WHERE id = ?', [OLD_DISCORD_2, adminId]);
    const t1 = await manual(demoId, 10_000);
    const t2 = await manual(demoId, 5_000);
    // Un jugador cualquiera no puede, aunque esté vinculado
    expect((await bot('POST', `/api/bot/withdrawals/${t1}/approve`, { actorDiscordId: OLD_DISCORD })).status).toBe(403);
    expect((await bot('POST', `/api/bot/withdrawals/${t1}/paid`, { actorDiscordId: OLD_DISCORD_2 })).status).toBe(409); // falta aprobar
    expect((await bot('POST', `/api/bot/withdrawals/${t1}/approve`, { actorDiscordId: OLD_DISCORD_2 })).json).toMatchObject({ state: 'completed', item: { approved: true } }); // el proveedor de prueba paga solo
    expect((await bot('POST', `/api/bot/withdrawals/${t1}/paid`, { actorDiscordId: OLD_DISCORD_2 })).status).toBe(409);
    expect((await bot('POST', `/api/bot/withdrawals/${t2}/reject`, { actorDiscordId: OLD_DISCORD_2, note: 'datos mal' })).status).toBe(200);
    expect((await demo.get('/api/wallet')).json.balance).toBe(50_000 - 10_000);
    const ev = (await bot('GET', '/api/bot/events')).json.events as { id: number; kind: string; discordId: string | null; payload: any }[];
    const kinds = ev.map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['deposit_done', 'withdraw_done', 'transfer_failed', 'withdraw_closed']));
    expect(ev.find((e) => e.kind === 'withdraw_done')!.discordId).toBe(OLD_DISCORD);
    // Con avisos apagados, el aviso llega sin destinatario
    await bot('POST', '/api/bot/notify', { discordId: OLD_DISCORD, notify: false });
    await bot('POST', '/api/bot/events/ack', { upTo: ev.at(-1)!.id });
    expect((await bot('GET', '/api/bot/events')).json.events).toEqual([]);
    const audit = (await admin.get('/api/admin/audit')).json.entries.map((e: { action: string }) => e.action);
    expect(audit).toEqual(expect.arrayContaining(['retiro.aprobado', 'retiro.rechazado', 'discord.vincular']));
  });

  it('un admin sin Discord informado por VW-RP puede resolver con la cuenta que vinculó; un jugador vinculado, no', async () => {
    const demo = await login(app, 'demo');
    const admin = await login(app, 'admin');
    await fund(demo, 50_000);
    const demoId = (await demo.get('/api/me')).json.user.id;
    const adminId = (await admin.get('/api/me')).json.user.id;
    const t = await manual(demoId, 10_000);
    const reject = (who: string) => bot('POST', `/api/bot/withdrawals/${t}/reject`, { actorDiscordId: who });
    await bot('POST', '/api/bot/link', { code: await codeFor(demo), discordId: OLD_DISCORD });
    expect((await reject(OLD_DISCORD)).status).toBe(403);
    expect((await reject(OLD_DISCORD_2)).status).toBe(403); // sin vincular
    await bot('POST', '/api/bot/link', { code: await codeFor(admin), discordId: OLD_DISCORD_2 });
    await db.run("UPDATE users SET discord_id = '100000000000000001' WHERE id = ?", [adminId]);
    expect((await reject(OLD_DISCORD_2)).status).toBe(403); // VW-RP dice que su Discord es otro
    await db.run('UPDATE users SET discord_id = NULL WHERE id = ?', [adminId]);
    expect((await reject(OLD_DISCORD_2)).status).toBe(200);
  });

  it('el cursor de avisos no retrocede', async () => {
    await bot('POST', '/api/bot/events/ack', { upTo: 50 });
    await bot('POST', '/api/bot/events/ack', { upTo: 10 });
    expect((await db.get<{ value: string }>("SELECT value FROM bot_state WHERE key = 'cursor'"))!.value).toBe('50');
  });

  it('premio grande: aviso con nombre corto, o "Un jugador" si lo ocultó', async () => {
    const { maybeBigWin } = await import('../server/botEvents.js');
    const demo = await login(app, 'demo');
    const id = (await demo.get('/api/me')).json.user.id;
    await maybeBigWin(db, id, 'crash', 1_000, 9_000); // no llega a 10x
    await maybeBigWin(db, id, 'crash', 2_000, 30_000);
    await db.run('INSERT INTO profiles (user_id, hide_name, updated_at) VALUES (?, 1, 0) ON CONFLICT (user_id) DO UPDATE SET hide_name = 1', [id]);
    await maybeBigWin(db, id, 'crash', 2_000, 30_000);
    const names = ((await bot('GET', '/api/bot/events')).json.events as { kind: string; payload: { name: string } }[]).filter((e) => e.kind === 'big_win').map((e) => e.payload.name);
    expect(names).toEqual(['Tomás R.', 'Un jugador']);
  });
});

describe('soporte con hilos en Discord', () => {
  async function ticket(c: Client) {
    const r = await c.post('/api/support/tickets', { category: 'billetera', subject: 'No me llegó el retiro', body: 'Pedí un retiro ayer y no lo veo en el banco.' });
    expect(r.status).toBe(200);
    return r.json.ticket.id as number;
  }
  const events = async () => (await bot('GET', '/api/bot/events')).json.events as { id: number; kind: string; payload: any }[];

  it('una consulta nueva avisa al bot, que ve toda la información y guarda el hilo', async () => {
    const demo = await login(app, 'demo');
    const id = await ticket(demo);
    expect((await events()).filter((e) => e.kind === 'support_new').map((e) => e.payload.ticketId)).toEqual([id]);
    expect((await bot('GET', '/api/bot/support/sin-hilo')).json.ids).toEqual([id]);
    const info = (await bot('GET', `/api/bot/support/${id}`)).json.ticket;
    expect(info).toMatchObject({ id, subject: 'No me llegó el retiro', categoryName: 'Depósitos y retiros', status: 'abierto', threadId: null, player: { name: 'Tomás Ríos', username: 'demo' } });
    expect(info.messages).toHaveLength(1);
    expect((await bot('POST', `/api/bot/support/${id}/thread`, { threadId: '500000000000000001' })).status).toBe(200);
    expect((await bot('GET', `/api/bot/support/${id}`)).json.ticket.threadId).toBe('500000000000000001');
    expect((await bot('GET', '/api/bot/support/sin-hilo')).json.ids).toEqual([]);
  });

  it('desde Discord solo responde un admin; la respuesta queda en la web y le avisa al jugador con el texto', async () => {
    const demo = await login(app, 'demo');
    const admin = await login(app, 'admin');
    const id = await ticket(demo);
    const adminId = (await admin.get('/api/me')).json.user.id;
    await db.run('UPDATE users SET discord_id = ? WHERE id = ?', [OLD_DISCORD_2, adminId]);
    expect((await bot('POST', `/api/bot/support/${id}/reply`, { actorDiscordId: OLD_DISCORD, body: 'hola' })).status).toBe(403);
    expect((await bot('POST', `/api/bot/support/${id}/reply`, { actorDiscordId: OLD_DISCORD_2, body: 'Revisamos y ya está pagado.' })).status).toBe(200);
    expect((await bot('POST', `/api/bot/support/${id}/reply`, { actorDiscordId: OLD_DISCORD_2, body: 'Lo pagó Juan', internal: true })).status).toBe(200);
    const seen = (await demo.get(`/api/support/tickets/${id}`)).json.ticket;
    expect(seen.status).toBe('respondido');
    expect(seen.messages.map((m: { body: string }) => m.body)).toEqual(['Pedí un retiro ayer y no lo veo en el banco.', 'Revisamos y ya está pagado.']);
    const ev = await events();
    expect(ev.find((e) => e.kind === 'support_reply')!.payload).toMatchObject({ ticketId: id, body: 'Revisamos y ya está pagado.' });
    expect(ev.filter((e) => e.kind === 'support_reply')).toHaveLength(1); // la nota interna no le avisa
    expect(ev.filter((e) => e.kind === 'support_msg').map((e) => [e.payload.internal, e.payload.via, e.payload.author])).toEqual([[false, 'discord', 'Valentina Sosa'], [true, 'discord', 'Valentina Sosa']]);
  });

  it('cerrar y reabrir desde Discord, y lo que pasa en la web también llega al hilo', async () => {
    const demo = await login(app, 'demo');
    const admin = await login(app, 'admin');
    const id = await ticket(demo);
    await db.run("UPDATE users SET discord_id = ? WHERE username = 'admin'", [OLD_DISCORD_2]);
    await demo.post(`/api/support/tickets/${id}/messages`, { body: 'Ahí te mando captura.' });
    await admin.post(`/api/admin/support/${id}/messages`, { body: 'Gracias, ya lo vemos.' });
    expect((await bot('POST', `/api/bot/support/${id}/status`, { actorDiscordId: OLD_DISCORD_2, status: 'cerrado' })).json.status).toBe('cerrado');
    expect((await bot('POST', `/api/bot/support/${id}/status`, { actorDiscordId: OLD_DISCORD_2, status: 'cerrado' })).json.status).toBe(null);
    expect((await demo.post(`/api/support/tickets/${id}/messages`, { body: 'Sigo esperando la respuesta.' })).status).toBe(409);
    expect((await bot('POST', `/api/bot/support/${id}/status`, { actorDiscordId: OLD_DISCORD_2, status: 'abierto' })).json.status).toBe('respondido');
    await demo.post(`/api/support/tickets/${id}/close`, {});
    const ev = (await events()).filter((e) => e.kind === 'support_msg' || e.kind === 'support_status').map((e) => e.kind === 'support_msg' ? `${e.payload.fromStaff ? 'staff' : 'jugador'}:${e.payload.via ?? 'web'}` : `${e.payload.status}:${e.payload.by}`);
    expect(ev).toEqual(['jugador:web', 'staff:web', 'cerrado:Valentina Sosa', 'respondido:Valentina Sosa', 'cerrado:el jugador']);
    const audit = (await admin.get('/api/admin/audit')).json.entries.map((e: { action: string }) => e.action);
    expect(audit).toEqual(expect.arrayContaining(['soporte.cerrar', 'soporte.reabrir']));
  });
});
