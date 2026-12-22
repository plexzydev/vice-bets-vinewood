import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, login, fund, type Client } from './helpers.js';

let app: FastifyInstance;
let admin: Client;
let demo: Client;
let otro: Client;
let betId = 0;
let ticketId = 0;

beforeAll(async () => {
  ({ app } = await makeApp());
  admin = await login(app, 'admin');
  demo = await login(app, 'demo');
  otro = await login(app, 'otro');
  await fund(demo, 10_000);
  const bet = await demo.post('/api/games/dados/roll', { amount: 100, bet: { type: 'seven' } });
  expect(bet.status).toBe(200);
  betId = bet.json.bet.id;
});
afterAll(() => app.close());

const nueva = (c: Client, extra: Record<string, unknown> = {}) =>
  c.post('/api/support/tickets', { category: 'apuesta', subject: 'No me pagó la apuesta', body: 'Hice una apuesta a los dados y no se acreditó el premio.', ...extra });

describe('soporte: el jugador', () => {
  it('valida lo que manda: tema, asunto, mensaje y que la apuesta sea suya', async () => {
    expect((await nueva(demo, { category: 'cualquiera' })).status).toBe(400);
    expect((await nueva(demo, { subject: 'no' })).status).toBe(400);
    expect((await nueva(demo, { body: 'corto' })).status).toBe(400);
    expect((await nueva(demo, { body: 'Mirá esto <script>alert(1)</script> por favor' })).status).toBe(400);
    expect((await nueva(demo, { betId: 999_999 })).status).toBe(400);
    const ajena = await nueva(otro, { betId });
    expect(ajena.status).toBe(400);
    expect(ajena.json.error.code).toBe('apuesta_invalida');
    expect((await app.inject({ method: 'GET', url: '/api/support/tickets' })).statusCode).toBe(401);
  });

  it('abre una consulta con su apuesta y la ve en su lista', async () => {
    const r = await nueva(demo, { betId });
    expect(r.status).toBe(200);
    ticketId = r.json.ticket.id;
    expect(r.json.ticket.status).toBe('abierto');
    expect(r.json.ticket.betId).toBe(betId);
    expect(r.json.ticket.messages).toHaveLength(1);
    const list = await demo.get('/api/support/tickets');
    expect(list.json.tickets.map((t: { id: number }) => t.id)).toEqual([ticketId]);
  });

  it('otro jugador no la puede ver, contestar ni cerrar', async () => {
    expect((await otro.get(`/api/support/tickets/${ticketId}`)).status).toBe(404);
    expect((await otro.post(`/api/support/tickets/${ticketId}/messages`, { body: 'Me meto en una consulta ajena.' })).status).toBe(404);
    expect((await otro.post(`/api/support/tickets/${ticketId}/close`)).status).toBe(404);
    expect((await otro.get('/api/support/tickets')).json.tickets).toEqual([]);
  });

  it('un jugador no entra a la parte del staff', async () => {
    expect((await demo.get('/api/admin/support')).status).toBe(403);
    expect((await demo.get(`/api/admin/support/${ticketId}`)).status).toBe(403);
    expect((await demo.post(`/api/admin/support/${ticketId}/messages`, { body: 'Me respondo solo como staff.' })).status).toBe(403);
    expect((await demo.get('/api/support/unread')).json.staff).toBeNull();
  });
});

describe('soporte: el staff', () => {
  it('ve la consulta pendiente con el jugador, su saldo y la apuesta', async () => {
    expect((await admin.get('/api/support/unread')).json.staff).toBe(1);
    const list = await admin.get('/api/admin/support');
    expect(list.json.tickets[0].id).toBe(ticketId);
    expect(list.json.tickets[0].unread).toBe(true);
    const t = (await admin.get(`/api/admin/support/${ticketId}`)).json.ticket;
    expect(t.user.username).toBe('demo');
    expect(t.bet.id).toBe(betId);
    expect(typeof t.balance).toBe('number');
    expect((await admin.get(`/api/admin/support?q=%23${ticketId}&status=todos`)).json.tickets).toHaveLength(1);
    expect((await admin.get('/api/admin/support?q=nadie-se-llama-asi&status=todos')).json.tickets).toHaveLength(0);
  });

  it('una nota interna no le llega al jugador; la respuesta sí, firmada por el equipo', async () => {
    const note = await admin.post(`/api/admin/support/${ticketId}/messages`, { body: 'Revisar el registro del servidor.', internal: true });
    expect(note.status).toBe(200);
    expect(note.json.ticket.status).toBe('abierto');
    expect((await demo.get('/api/support/unread')).json.mine).toBe(0);
    const rep = await admin.post(`/api/admin/support/${ticketId}/messages`, { body: 'Ya lo revisamos: la apuesta salió perdedora.' });
    expect(rep.json.ticket.status).toBe('respondido');
    expect((await demo.get('/api/support/unread')).json.mine).toBe(1);
    expect((await admin.get('/api/support/unread')).json.staff).toBe(0);

    const seen = (await demo.get(`/api/support/tickets/${ticketId}`)).json.ticket;
    expect(seen.messages).toHaveLength(2);
    expect(JSON.stringify(seen)).not.toContain('Revisar el registro');
    expect(seen.messages[1].author).toBe('Equipo de Vices Bets');
    expect(seen.messages[1].internal).toBe(false);
    expect((await demo.get('/api/support/unread')).json.mine).toBe(0);
  });

  it('si el jugador contesta, vuelve a quedar pendiente', async () => {
    const r = await demo.post(`/api/support/tickets/${ticketId}/messages`, { body: '¿Me podrían mostrar el resultado?' });
    expect(r.json.ticket.status).toBe('abierto');
    expect((await admin.get('/api/admin/support')).json.tickets[0].unread).toBe(true);
  });

  it('cerrada no se contesta; el staff la reabre y queda en la auditoría', async () => {
    expect((await demo.post(`/api/support/tickets/${ticketId}/close`)).json.ticket.status).toBe('cerrado');
    expect((await demo.post(`/api/support/tickets/${ticketId}/messages`, { body: 'Una cosa más sobre esto.' })).status).toBe(409);
    expect((await admin.post(`/api/admin/support/${ticketId}/messages`, { body: 'Respuesta a una cerrada.' })).status).toBe(409);
    const re = await admin.post(`/api/admin/support/${ticketId}/status`, { status: 'abierto' });
    expect(re.json.ticket.status).toBe('abierto');
    const close = await admin.post(`/api/admin/support/${ticketId}/status`, { status: 'cerrado' });
    expect(close.json.ticket.status).toBe('cerrado');
    const actions = (await admin.get('/api/admin/audit')).json.entries.map((e: { action: string }) => e.action);
    expect(actions).toContain('soporte.reabrir');
    expect(actions).toContain('soporte.cerrar');
  });

  it('un jugador no puede tener más de 3 consultas abiertas', async () => {
    for (let i = 0; i < 3; i++) expect((await nueva(otro, { category: 'otro' })).status).toBe(200);
    const extra = await nueva(otro, { category: 'otro' });
    expect(extra.status).toBe(409);
    expect(extra.json.error.code).toBe('demasiadas_consultas');
  });
});
