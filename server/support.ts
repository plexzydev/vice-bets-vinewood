import type { FastifyInstance } from 'fastify';
import type { AppCtx } from './context.js';
import type { SqlDriver } from './db/driver.js';
import { AppError, Errors } from './errors.js';
import { clock } from './clock.js';
import { audit } from './settings.js';
import { emitBot } from './botEvents.js';
import {
  SUPPORT_BODY_MAX, SUPPORT_CATEGORY_IDS, SUPPORT_MESSAGES_MAX, SUPPORT_OPEN_MAX, SUPPORT_SUBJECT_MAX,
  cleanSubject, cleanSupportBody, type StaffTicket, type StaffTicketSummary, type SupportCategory, type SupportMessage,
  type SupportStatus, type SupportTicket, type SupportTicketSummary,
} from '../shared/support.js';

interface TicketRow {
  id: number; user_id: number; category: SupportCategory; subject: string; bet_id: number | null; status: SupportStatus;
  created_at: number; updated_at: number; last_user_at: number; last_staff_at: number; user_seen_at: number; staff_seen_at: number;
  discord_thread_id: string | null;
}
interface MessageRow { id: number; system: number; author_id: number; from_staff: number; internal: number; body: string; created_at: number; display_name: string }

const STAFF_NAME = 'Equipo de Vices Bets';
/** Firma de los mensajes que escribe el casino solo (por ejemplo, un retiro en revisión). */
export const SYSTEM_NAME = 'Aviso automático';
const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
const bodyProp = { type: 'string', maxLength: SUPPORT_BODY_MAX * 2 } as const;

const summaryFor = (r: TicketRow, viewer: 'user' | 'staff'): SupportTicketSummary => ({
  id: r.id, category: r.category, subject: r.subject, status: r.status, betId: r.bet_id, createdAt: r.created_at, updatedAt: r.updated_at,
  unread: viewer === 'user' ? r.last_staff_at > r.user_seen_at : r.last_user_at > r.staff_seen_at,
});

async function messagesOf(db: SqlDriver, ticketId: number, viewer: 'user' | 'staff'): Promise<SupportMessage[]> {
  const rows = await db.all<MessageRow>(
    `SELECT m.id, m.system, m.author_id, m.from_staff, m.internal, m.body, m.created_at, u.display_name
       FROM support_messages m JOIN users u ON u.id = m.author_id
      WHERE m.ticket_id = ? ${viewer === 'user' ? 'AND m.internal = 0' : ''} ORDER BY m.id`,
    [ticketId],
  );
  return rows.map((m) => ({
    id: m.id, fromStaff: m.from_staff === 1, internal: m.internal === 1, body: m.body, createdAt: m.created_at,
    // El jugador no ve qué miembro del staff le contestó.
    author: m.system === 1 ? SYSTEM_NAME : m.from_staff === 1 ? (viewer === 'staff' ? m.display_name : STAFF_NAME) : m.display_name,
  }));
}

/** La consulta de este jugador; si es de otro, como si no existiera. */
async function ownTicket(db: SqlDriver, id: number, userId: number): Promise<TicketRow> {
  const r = await db.get<TicketRow>('SELECT * FROM support_tickets WHERE id = ? AND user_id = ?', [id, userId]);
  if (!r) throw Errors.notFound();
  return r;
}
async function anyTicket(db: SqlDriver, id: number): Promise<TicketRow> {
  const r = await db.get<TicketRow>('SELECT * FROM support_tickets WHERE id = ?', [id]);
  if (!r) throw Errors.notFound();
  return r;
}

function body(raw: unknown): string {
  const r = cleanSupportBody(raw);
  if (!r.ok) throw Errors.badRequest('mensaje_invalido', r.error);
  return r.value;
}

async function checkRoom(db: SqlDriver, ticketId: number) {
  const n = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM support_messages WHERE ticket_id = ?', [ticketId]))!.n;
  if (n >= SUPPORT_MESSAGES_MAX) throw Errors.conflict('consulta_llena', 'Esta consulta ya tiene demasiados mensajes. Abrí una nueva si necesitás algo más.');
}

/** Respuesta (o nota interna) del staff, desde la web o desde el hilo de Discord. */
export async function staffReply(tx: SqlDriver, ticketId: number, actor: { id: number; name: string }, raw: string, internal: boolean, via: 'web' | 'discord') {
  const text = body(raw);
  const r = await anyTicket(tx, ticketId);
  if (r.status === 'cerrado' && !internal) throw Errors.conflict('consulta_cerrada', 'La consulta está cerrada: reabrila para contestar.');
  await checkRoom(tx, r.id);
  const now = clock.now();
  await tx.run('INSERT INTO support_messages (ticket_id, author_id, from_staff, internal, body, created_at) VALUES (?, ?, 1, ?, ?, ?)', [r.id, actor.id, internal ? 1 : 0, text, now]);
  if (internal) await tx.run('UPDATE support_tickets SET staff_seen_at = ? WHERE id = ?', [now, r.id]);
  else {
    await tx.run("UPDATE support_tickets SET status = 'respondido', updated_at = ?, last_staff_at = ?, staff_seen_at = ? WHERE id = ?", [now, now, now, r.id]);
    await emitBot(tx, 'support_reply', r.user_id, { ticketId: r.id, subject: r.subject, body: text });
  }
  await emitBot(tx, 'support_msg', r.user_id, { ticketId: r.id, body: text, fromStaff: true, internal, author: actor.name, via });
}

/**
 * Consulta que abre el casino solo, a nombre del jugador, para hablar con el staff (retiros en revisión).
 * No cuenta el máximo de consultas abiertas: siempre se crea. Queda esperando al staff y sin leer para los dos.
 */
export async function createSystemTicket(tx: SqlDriver, userId: number, subject: string, text: string): Promise<number> {
  const now = clock.now();
  const ins = await tx.run(
    `INSERT INTO support_tickets (user_id, category, subject, status, created_at, updated_at, last_user_at, last_staff_at, user_seen_at, staff_seen_at)
     VALUES (?, 'billetera', ?, 'abierto', ?, ?, ?, ?, 0, 0)`,
    [userId, subject.slice(0, SUPPORT_SUBJECT_MAX), now, now, now, now],
  );
  await tx.run('INSERT INTO support_messages (ticket_id, author_id, from_staff, internal, system, body, created_at) VALUES (?, ?, 1, 0, 1, ?, ?)', [ins.lastId, userId, text, now]);
  await emitBot(tx, 'support_new', userId, { ticketId: ins.lastId });
  return ins.lastId;
}

/** Nota interna automática. Si no se puede agregar (consulta llena, texto no permitido) se omite: nunca frena lo que la origina. */
export async function ticketNote(tx: SqlDriver, ticketId: number, actor: { id: number; name: string }, text: string, via: 'web' | 'discord') {
  try {
    // Los controles de staffReply van antes de escribir: si rechaza, no quedó nada a medias.
    await staffReply(tx, ticketId, actor, text, true, via);
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
  }
}

/** Cerrar o reabrir una consulta (staff). Devuelve el estado nuevo, o null si ya estaba así. */
export async function setTicketStatus(tx: SqlDriver, ticketId: number, actor: { id: number; name: string }, status: 'cerrado' | 'abierto', via: 'web' | 'discord', ip: string | null = null): Promise<SupportStatus | null> {
  const r = await anyTicket(tx, ticketId);
  if ((status === 'cerrado') === (r.status === 'cerrado')) return null;
  // Reabrir deja la consulta como "respondida" si lo último fue del staff, así no aparece como pendiente.
  const next: SupportStatus = status === 'cerrado' ? 'cerrado' : r.last_staff_at > r.last_user_at ? 'respondido' : 'abierto';
  await tx.run('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?', [next, clock.now(), ticketId]);
  await audit(tx, actor.id, status === 'cerrado' ? 'soporte.cerrar' : 'soporte.reabrir', `ticket:${ticketId}`, { status: r.status }, { status: next, via }, ip);
  await emitBot(tx, 'support_status', r.user_id, { ticketId, status: next, by: actor.name, via });
  return next;
}

/** Soporte: los jugadores abren consultas y el staff las contesta desde Administración. No se guarda la IP de nadie. */
export function registerSupport(app: FastifyInstance, ctx: AppCtx) {
  const { db } = ctx;
  const limited = (max: number, timeWindow: string) => ({ rateLimit: { max, timeWindow, keyGenerator: ctx.betLimit.keyGenerator } });

  // ---------- Jugador ----------
  app.get('/api/support/unread', { preValidation: ctx.authRead }, async (req) => {
    const u = req.user!;
    const mine = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM support_tickets WHERE user_id = ? AND last_staff_at > user_seen_at', [u.id]))!.n;
    const staff = u.role === 'admin'
      ? (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'abierto'"))!.n
      : null;
    return { mine, staff };
  });

  app.get('/api/support/tickets', { preValidation: ctx.authRead }, async (req) => {
    const rows = await db.all<TicketRow>('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100', [req.user!.id]);
    return { tickets: rows.map((r) => summaryFor(r, 'user')) };
  });

  app.post('/api/support/tickets', {
    preValidation: ctx.auth,
    config: limited(10, '1 hour'),
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['category', 'subject', 'body'],
        properties: {
          category: { type: 'string', enum: SUPPORT_CATEGORY_IDS },
          subject: { type: 'string', maxLength: SUPPORT_SUBJECT_MAX * 2 },
          body: bodyProp,
          betId: { type: ['integer', 'null'], minimum: 1 },
        },
      },
    },
  }, async (req) => {
    const u = req.user!;
    const b = req.body as { category: SupportCategory; subject: string; body: string; betId?: number | null };
    const subject = cleanSubject(b.subject);
    if (!subject.ok) throw Errors.badRequest('asunto_invalido', subject.error);
    const text = body(b.body);
    return db.transaction(async (tx) => {
      // Las que abre el casino solo (retiros en revisión) no ocupan lugar.
      const open = (await tx.get<{ n: number }>("SELECT COUNT(*) AS n FROM support_tickets t WHERE t.user_id = ? AND t.status <> 'cerrado' AND NOT EXISTS (SELECT 1 FROM support_messages m WHERE m.ticket_id = t.id AND m.system = 1)", [u.id]))!.n;
      if (open >= SUPPORT_OPEN_MAX) throw Errors.conflict('demasiadas_consultas', `Ya tenés ${SUPPORT_OPEN_MAX} consultas abiertas. Esperá que te respondamos o cerrá alguna.`);
      const betId = b.betId ?? null;
      if (betId !== null && !(await tx.get('SELECT 1 FROM bets WHERE id = ? AND user_id = ?', [betId, u.id]))) {
        throw Errors.badRequest('apuesta_invalida', 'No encontramos esa apuesta entre las tuyas. Fijate el número en Mi cuenta → Historial.');
      }
      const now = clock.now();
      const ins = await tx.run(
        `INSERT INTO support_tickets (user_id, category, subject, bet_id, status, created_at, updated_at, last_user_at, last_staff_at, user_seen_at, staff_seen_at)
         VALUES (?, ?, ?, ?, 'abierto', ?, ?, ?, 0, ?, 0)`,
        [u.id, b.category, subject.value, betId, now, now, now, now],
      );
      await tx.run('INSERT INTO support_messages (ticket_id, author_id, from_staff, internal, body, created_at) VALUES (?, ?, 0, 0, ?, ?)', [ins.lastId, u.id, text, now]);
      await emitBot(tx, 'support_new', u.id, { ticketId: ins.lastId });
      const r = await ownTicket(tx, ins.lastId, u.id);
      return { ticket: { ...summaryFor(r, 'user'), messages: await messagesOf(tx, r.id, 'user') } satisfies SupportTicket };
    });
  });

  app.get('/api/support/tickets/:id', { preValidation: ctx.authRead, schema: { params: idParam } }, async (req) => {
    const u = req.user!;
    const r = await ownTicket(db, (req.params as { id: number }).id, u.id);
    await db.run('UPDATE support_tickets SET user_seen_at = ? WHERE id = ?', [clock.now(), r.id]);
    return { ticket: { ...summaryFor(r, 'user'), unread: false, messages: await messagesOf(db, r.id, 'user') } satisfies SupportTicket };
  });

  app.post('/api/support/tickets/:id/messages', {
    preValidation: ctx.auth,
    config: limited(20, '10 minutes'),
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['body'], properties: { body: bodyProp } } },
  }, async (req) => {
    const u = req.user!;
    const text = body((req.body as { body: string }).body);
    return db.transaction(async (tx) => {
      const r = await ownTicket(tx, (req.params as { id: number }).id, u.id);
      if (r.status === 'cerrado') throw Errors.conflict('consulta_cerrada', 'Esta consulta está cerrada. Si necesitás algo más, abrí una nueva.');
      await checkRoom(tx, r.id);
      const now = clock.now();
      await tx.run('INSERT INTO support_messages (ticket_id, author_id, from_staff, internal, body, created_at) VALUES (?, ?, 0, 0, ?, ?)', [r.id, u.id, text, now]);
      await tx.run("UPDATE support_tickets SET status = 'abierto', updated_at = ?, last_user_at = ?, user_seen_at = ? WHERE id = ?", [now, now, now, r.id]);
      await emitBot(tx, 'support_msg', u.id, { ticketId: r.id, body: text, fromStaff: false, internal: false, author: u.displayName, reopened: r.status !== 'abierto' });
      const next = await ownTicket(tx, r.id, u.id);
      return { ticket: { ...summaryFor(next, 'user'), messages: await messagesOf(tx, r.id, 'user') } satisfies SupportTicket };
    });
  });

  app.post('/api/support/tickets/:id/close', { preValidation: ctx.auth, schema: { params: idParam } }, async (req) => {
    const u = req.user!;
    const r = await ownTicket(db, (req.params as { id: number }).id, u.id);
    if (r.status !== 'cerrado') {
      await db.transaction(async (tx) => {
        await tx.run("UPDATE support_tickets SET status = 'cerrado', updated_at = ? WHERE id = ?", [clock.now(), r.id]);
        await emitBot(tx, 'support_status', u.id, { ticketId: r.id, status: 'cerrado', by: 'el jugador', via: 'web' });
      });
    }
    const next = await ownTicket(db, r.id, u.id);
    return { ticket: { ...summaryFor(next, 'user'), messages: await messagesOf(db, r.id, 'user') } satisfies SupportTicket };
  });

  // ---------- Staff ----------
  const admin = { preValidation: ctx.admin };
  interface StaffRow extends TicketRow { username: string; display_name: string }
  const staffSummary = (r: StaffRow): StaffTicketSummary => ({ ...summaryFor(r, 'staff'), user: { id: r.user_id, username: r.username, displayName: r.display_name } });

  async function staffView(id: number): Promise<StaffTicket> {
    const r = await db.get<StaffRow>('SELECT t.*, u.username, u.display_name FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.id = ?', [id]);
    if (!r) throw Errors.notFound();
    const bet = r.bet_id
      ? await db.get<{ id: number; game: string; amount: number; payout: number; status: string; created_at: number }>('SELECT id, game, amount, payout, status, created_at FROM bets WHERE id = ?', [r.bet_id])
      : null;
    const bal = await db.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = ?', [r.user_id]);
    return {
      ...staffSummary(r),
      messages: await messagesOf(db, r.id, 'staff'),
      bet: bet ? { id: bet.id, game: bet.game, amount: bet.amount, payout: bet.payout, status: bet.status, createdAt: bet.created_at } : null,
      balance: bal?.balance ?? 0,
    };
  }

  app.get('/api/admin/support', {
    ...admin,
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { status: { type: 'string', enum: ['abierto', 'respondido', 'cerrado', 'todos'] }, q: { type: 'string', maxLength: 40 } } } },
  }, async (req) => {
    const { status = 'abierto', q } = req.query as { status?: SupportStatus | 'todos'; q?: string };
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (status !== 'todos') { where.push('t.status = ?'); args.push(status); }
    const term = q?.trim();
    if (term) {
      const id = /^#?\d{1,9}$/.test(term) ? Number(term.replace('#', '')) : 0;
      const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(t.id = ? OR u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR t.subject LIKE ? ESCAPE '\\')");
      args.push(id, like, like, like);
    }
    const rows = await db.all<StaffRow>(
      `SELECT t.*, u.username, u.display_name FROM support_tickets t JOIN users u ON u.id = t.user_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY CASE t.status WHEN 'abierto' THEN 0 WHEN 'respondido' THEN 1 ELSE 2 END, ${status === 'abierto' ? 't.updated_at ASC' : 't.updated_at DESC'} LIMIT 200`,
      args,
    );
    const counts = await db.all<{ status: SupportStatus; n: number }>('SELECT status, COUNT(*) AS n FROM support_tickets GROUP BY status');
    return { tickets: rows.map(staffSummary), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) };
  });

  app.get('/api/admin/support/:id', { ...admin, schema: { params: idParam } }, async (req) => {
    const id = (req.params as { id: number }).id;
    await anyTicket(db, id);
    await db.run('UPDATE support_tickets SET staff_seen_at = ? WHERE id = ?', [clock.now(), id]);
    return { ticket: { ...(await staffView(id)), unread: false } };
  });

  app.post('/api/admin/support/:id/messages', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['body'], properties: { body: bodyProp, internal: { type: 'boolean' } } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const b = req.body as { body: string; internal?: boolean };
    const text = body(b.body);
    const internal = b.internal === true;
    await db.transaction((tx) => staffReply(tx, id, { id: req.user!.id, name: req.user!.displayName }, text, internal, 'web'));
    return { ticket: { ...(await staffView(id)), unread: false } };
  });

  app.post('/api/admin/support/:id/status', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['status'], properties: { status: { type: 'string', enum: ['cerrado', 'abierto'] } } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const status = (req.body as { status: 'cerrado' | 'abierto' }).status;
    await db.transaction((tx) => setTicketStatus(tx, id, { id: req.user!.id, name: req.user!.displayName }, status, 'web', req.ip));
    return { ticket: { ...(await staffView(id)), unread: false } };
  });
}
