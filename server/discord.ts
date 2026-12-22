import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomInt } from 'node:crypto';
import type { AppCtx } from './context.js';
import type { SqlDriver } from './db/driver.js';
import { Errors, AppError } from './errors.js';
import { clock } from './clock.js';
import { safeEqual, sha256hex } from './security/tokens.js';
import { audit } from './settings.js';
import { creditBonus, getBalance, getBonus } from './wallet.js';
import { vipLevelOf } from './profile.js';
import { pendingForStaff, resolveWithdraw, staffItem, type WithdrawAction } from './withdrawals.js';
import { emitBot, pruneBotEvents } from './botEvents.js';
import { setTicketStatus, staffReply, SYSTEM_NAME } from './support.js';
import { SUPPORT_BODY_MAX, SUPPORT_CATEGORIES, type SupportCategory } from '../shared/support.js';

/** Bono por vincular Discord: crédito para apostar, no se puede retirar. Lo cobrado con él va al saldo normal. */
export const LINK_BONUS = 500;
/** La cuenta de Discord tiene que tener al menos esta antigüedad para cobrar el bono. */
export const LINK_BONUS_MIN_AGE_MS = 30 * 86_400_000;
const CODE_TTL_MS = 10 * 60_000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I
const DISCORD_EPOCH = 1420070400000;

/** Fecha de creación de una cuenta de Discord, sacada de su ID (los ID de Discord la llevan adentro). */
export function discordCreatedAt(id: string): number {
  return Number(BigInt(id) >> 22n) + DISCORD_EPOCH;
}

export const isSnowflake = (s: unknown): s is string => typeof s === 'string' && /^\d{17,20}$/.test(s);

const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const newCode = () => Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const showCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

interface LinkRow { discord_id: string; user_id: number; discord_name: string | null; notify: number; linked_at: number }

async function linkOfUser(db: SqlDriver, userId: number) {
  return db.get<LinkRow>('SELECT * FROM discord_links WHERE user_id = ?', [userId]);
}

/** Estado del bono para una cuenta de VW-RP. */
async function bonusClaimed(db: SqlDriver, accountId: string) {
  return db.get<{ amount: number; claimed_at: number; user_id: number }>('SELECT amount, claimed_at, user_id FROM link_bonus_claims WHERE account_id = ?', [accountId]);
}

export function registerDiscord(app: FastifyInstance, ctx: AppCtx) {
  const { db, cfg } = ctx;

  // ================= Para el jugador (en la web) =================

  app.get('/api/discord/link', { preValidation: ctx.authRead }, async (req) => {
    const u = req.user!;
    const link = await linkOfUser(db, u.id);
    const claim = await bonusClaimed(db, u.accountId);
    return {
      enabled: cfg.botApiSecret.length > 0,
      invite: cfg.discordInvite || null,
      linked: link ? { name: link.discord_name, at: link.linked_at, notify: link.notify === 1 } : null,
      bonus: { amount: LINK_BONUS, claimed: !!claim, claimedAt: claim?.claimed_at ?? null, minAgeDays: LINK_BONUS_MIN_AGE_MS / 86_400_000 },
    };
  });

  app.post('/api/discord/link-code', {
    preValidation: ctx.auth,
    config: { rateLimit: { max: 10, timeWindow: '10 minutes', keyGenerator: ctx.betLimit.keyGenerator } },
    schema: { body: { type: 'object', additionalProperties: false, properties: {} } },
  }, async (req) => {
    const u = req.user!;
    if (!cfg.botApiSecret) throw Errors.conflict('bot_apagado', 'El bot de Discord todavía no está disponible.');
    const code = newCode();
    const expiresAt = clock.now() + CODE_TTL_MS;
    await db.transaction(async (tx) => {
      // Un solo código vivo por personaje; los vencidos de todos se limpian acá.
      await tx.run('DELETE FROM discord_link_codes WHERE user_id = ? OR expires_at < ?', [u.id, clock.now()]);
      await tx.run('INSERT INTO discord_link_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)', [sha256hex(code), u.id, expiresAt]);
    });
    return { code: showCode(code), expiresAt };
  });

  app.post('/api/discord/unlink', { preValidation: ctx.auth, schema: { body: { type: 'object', additionalProperties: false, properties: {} } } }, async (req) => {
    const u = req.user!;
    await db.transaction(async (tx) => {
      const link = await linkOfUser(tx, u.id);
      if (!link) return;
      await tx.run('DELETE FROM discord_links WHERE user_id = ?', [u.id]);
      await audit(tx, u.id, 'discord.desvincular', `user:${u.id}`, { discordId: link.discord_id }, null);
      // El bot le saca el rol VIP a esa cuenta de Discord.
      await emitBot(tx, 'vip_changed', u.id, { discordId: link.discord_id, unlinked: true });
    });
    return { ok: true };
  });

  // ================= Para el bot (solo desde la misma máquina, con clave) =================

  /**
   * El bot corre en la misma VPS y le habla a la web por 127.0.0.1. Un pedido que llega por el proxy
   * (Caddy o Vercel) siempre trae X-Forwarded-For, así que se rechaza aunque tenga la clave.
   */
  const botOnly = async (req: FastifyRequest) => {
    if (!cfg.botApiSecret) throw Errors.notFound();
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
    if (!local || req.headers['x-forwarded-for'] !== undefined || req.headers.forwarded !== undefined) throw Errors.notFound();
    const key = req.headers['x-bot-key'];
    if (typeof key !== 'string' || !safeEqual(sha256hex(key), sha256hex(cfg.botApiSecret))) throw new AppError(401, 'clave_invalida', 'Clave inválida.');
  };
  const bot = { preValidation: botOnly };
  const discordIdQuery = { type: 'object', additionalProperties: false, required: ['discordId'], properties: { discordId: { type: 'string', pattern: '^\\d{17,20}$' } } };

  /** Jugador vinculado a una cuenta de Discord (o null). */
  async function linkedUser(discordId: string) {
    return db.get<{ id: number; display_name: string; account_id: string; disabled: number; notify: number; discord_name: string | null }>(
      'SELECT u.id, u.display_name, u.account_id, u.disabled, l.notify, l.discord_name FROM discord_links l JOIN users u ON u.id = l.user_id WHERE l.discord_id = ?',
      [discordId],
    );
  }

  app.post('/api/bot/link', {
    ...bot,
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['code', 'discordId'],
        properties: { code: { type: 'string', minLength: 4, maxLength: 20 }, discordId: { type: 'string', pattern: '^\\d{17,20}$' }, discordName: { type: 'string', maxLength: 40 } },
      },
    },
  }, async (req) => {
    const { code, discordId, discordName } = req.body as { code: string; discordId: string; discordName?: string };
    const now = clock.now();
    return db.transaction(async (tx) => {
      const c = await tx.get<{ user_id: number; expires_at: number }>('SELECT user_id, expires_at FROM discord_link_codes WHERE code_hash = ?', [sha256hex(normCode(code))]);
      if (!c || c.expires_at < now) throw Errors.badRequest('codigo_invalido', 'El código no existe o venció. Generá uno nuevo en tu perfil de Vices Bets.');
      // El código se usa una sola vez, salga bien o mal.
      await tx.run('DELETE FROM discord_link_codes WHERE code_hash = ?', [sha256hex(normCode(code))]);
      const u = await tx.get<{ id: number; display_name: string; account_id: string; disabled: number; discord_id: string | null }>(
        'SELECT id, display_name, account_id, disabled, discord_id FROM users WHERE id = ?', [c.user_id],
      );
      if (!u) throw Errors.notFound();
      if (u.disabled) throw Errors.forbidden('Esta cuenta está suspendida.');
      // VW-RP ya nos dice qué Discord tiene la cuenta: tiene que ser ese mismo.
      if (u.discord_id && u.discord_id !== discordId) {
        throw Errors.forbidden('Esta cuenta de Discord no es la que tenés vinculada en VW-RP. Usá esa misma cuenta.');
      }
      const before = await tx.get<{ user_id: number }>('SELECT user_id FROM discord_links WHERE discord_id = ?', [discordId]);
      await tx.run('DELETE FROM discord_links WHERE discord_id = ? OR user_id = ?', [discordId, u.id]);
      await tx.run('INSERT INTO discord_links (discord_id, user_id, discord_name, notify, linked_at) VALUES (?, ?, ?, 1, ?)', [discordId, u.id, discordName?.slice(0, 40) ?? null, now]);

      // Bono: uno por cuenta de VW-RP y uno por cuenta de Discord, con una cuenta de Discord de 30 días o más.
      let bonus: { granted: number; reason: 'ok' | 'ya_cobrado' | 'cuenta_nueva'; availableAt?: number } = { granted: 0, reason: 'ya_cobrado' };
      const byAccount = await tx.get('SELECT 1 AS x FROM link_bonus_claims WHERE account_id = ?', [u.account_id]);
      const byDiscord = await tx.get('SELECT 1 AS x FROM link_bonus_claims WHERE discord_id = ?', [discordId]);
      if (!byAccount && !byDiscord) {
        const availableAt = discordCreatedAt(discordId) + LINK_BONUS_MIN_AGE_MS;
        if (availableAt > now) bonus = { granted: 0, reason: 'cuenta_nueva', availableAt };
        else {
          await tx.run('INSERT INTO link_bonus_claims (account_id, discord_id, user_id, amount, claimed_at) VALUES (?, ?, ?, ?, ?)', [u.account_id, discordId, u.id, LINK_BONUS, now]);
          await creditBonus(tx, u.id, LINK_BONUS, 'link_bonus', `discord:${discordId}`);
          bonus = { granted: LINK_BONUS, reason: 'ok' };
        }
      }
      await audit(tx, u.id, 'discord.vincular', `user:${u.id}`, before ? { previousUser: before.user_id } : null, { discordId, bonus: bonus.granted });
      return { user: { name: u.display_name }, bonus, balance: await getBalance(tx, u.id), bonusBalance: await getBonus(tx, u.id), vip: await vipLevelOf(tx, u.id) };
    });
  });

  app.post('/api/bot/unlink', {
    ...bot,
    schema: { body: { type: 'object', additionalProperties: false, required: ['discordId'], properties: { discordId: { type: 'string', pattern: '^\\d{17,20}$' } } } },
  }, async (req) => {
    const { discordId } = req.body as { discordId: string };
    const link = await linkedUser(discordId);
    if (!link) return { ok: true, wasLinked: false };
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM discord_links WHERE discord_id = ?', [discordId]);
      await audit(tx, link.id, 'discord.desvincular', `user:${link.id}`, { discordId }, { via: 'discord' });
    });
    return { ok: true, wasLinked: true };
  });

  app.post('/api/bot/notify', {
    ...bot,
    schema: { body: { type: 'object', additionalProperties: false, required: ['discordId', 'notify'], properties: { discordId: { type: 'string', pattern: '^\\d{17,20}$' }, notify: { type: 'boolean' } } } },
  }, async (req) => {
    const { discordId, notify } = req.body as { discordId: string; notify: boolean };
    const r = await db.run('UPDATE discord_links SET notify = ? WHERE discord_id = ?', [notify ? 1 : 0, discordId]);
    if (r.changes !== 1) throw Errors.notFound();
    return { ok: true };
  });

  /** Saldo, bono, VIP y retiros en curso del jugador vinculado. */
  app.get('/api/bot/me', { ...bot, schema: { querystring: discordIdQuery } }, async (req) => {
    const { discordId } = req.query as { discordId: string };
    const u = await linkedUser(discordId);
    if (!u) return { linked: false };
    const withdrawals = await db.all<{ id: number; amount: number; status: string; review: number; approved_by: number | null; created_at: number; updated_at: number }>(
      "SELECT id, amount, status, review, approved_by, created_at, updated_at FROM transfers WHERE user_id = ? AND kind = 'withdraw' AND test = 0 ORDER BY id DESC LIMIT 5", [u.id],
    );
    return {
      linked: true,
      user: { name: u.display_name, disabled: u.disabled === 1, notify: u.notify === 1 },
      balance: await getBalance(db, u.id),
      bonus: await getBonus(db, u.id),
      vip: await vipLevelOf(db, u.id),
      withdrawals: withdrawals.map((w) => ({ id: w.id, amount: w.amount, status: w.status, review: w.review === 1, approved: w.approved_by !== null, createdAt: w.created_at, updatedAt: w.updated_at })),
    };
  });

  app.get('/api/bot/history', { ...bot, schema: { querystring: discordIdQuery } }, async (req) => {
    const { discordId } = req.query as { discordId: string };
    const u = await linkedUser(discordId);
    if (!u) return { linked: false };
    const bets = await db.all<{ id: number; game: string; amount: number; payout: number; status: string; created_at: number }>(
      'SELECT id, game, amount, payout, status, created_at FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 10', [u.id],
    );
    return { linked: true, bets: bets.map((b) => ({ id: b.id, game: b.game, amount: b.amount, payout: b.payout, status: b.status, createdAt: b.created_at })) };
  });

  /** Nivel VIP de todos los vinculados (el bot sincroniza los roles cada tanto). */
  app.get('/api/bot/vip', bot, async () => {
    const rows = await db.all<{ discord_id: string; user_id: number }>('SELECT l.discord_id, l.user_id FROM discord_links l JOIN users u ON u.id = l.user_id WHERE u.disabled = 0');
    const out: { discordId: string; level: number }[] = [];
    for (const r of rows) out.push({ discordId: r.discord_id, level: await vipLevelOf(db, r.user_id) });
    return { members: out };
  });

  /** Retiros manuales pendientes (para que el staff los vea todos con /retiros-pendientes). */
  app.get('/api/bot/withdrawals/pending', bot, async () => {
    const rows = await pendingForStaff(db, 25);
    return { withdrawals: rows.map((r) => ({ ...staffItem(r), at: r.created_at })) };
  });

  // ---------- Soporte: cada consulta tiene su hilo en el canal de soporte de Discord ----------
  const ticketParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;
  const actorProp = { type: 'string', pattern: '^\\d{17,20}$' } as const;
  /**
   * Quien actúa desde Discord tiene que ser un admin del casino. Se lo reconoce por el Discord que informa VW-RP o,
   * si VW-RP no lo informa, por la cuenta que vinculó con el código de la web (hay que tener la sesión del admin abierta
   * para sacarlo). Si VW-RP informa otro Discord, la vinculación no alcanza.
   */
  async function staffActor(discordId: string) {
    const a = await db.get<{ id: number; account_id: string; display_name: string }>(
      `SELECT u.id, u.account_id, u.display_name FROM users u LEFT JOIN discord_links l ON l.user_id = u.id
        WHERE u.role = 'admin' AND u.disabled = 0 AND (u.discord_id = ? OR (u.discord_id IS NULL AND l.discord_id = ?)) ORDER BY u.id LIMIT 1`, [discordId, discordId],
    );
    if (!a) throw Errors.forbidden('Solo un administrador del casino puede hacer esto. Entrá a la web con tu cuenta de admin y vinculá este Discord desde tu perfil.');
    return { id: a.id, accountId: a.account_id, name: a.display_name };
  }

  /** Todo lo que necesita el hilo: jugador, consulta, apuesta, saldo y mensajes (con las notas internas). */
  app.get('/api/bot/support/:id', { ...bot, schema: { params: ticketParam } }, async (req) => {
    const id = (req.params as { id: number }).id;
    const t = await db.get<{ id: number; user_id: number; category: SupportCategory; subject: string; bet_id: number | null; status: string; created_at: number; discord_thread_id: string | null; username: string; display_name: string; character_id: string; discord_id: string | null }>(
      `SELECT t.id, t.user_id, t.category, t.subject, t.bet_id, t.status, t.created_at, t.discord_thread_id, u.username, u.display_name, u.character_id, l.discord_id
         FROM support_tickets t JOIN users u ON u.id = t.user_id LEFT JOIN discord_links l ON l.user_id = t.user_id WHERE t.id = ?`, [id],
    );
    if (!t) throw Errors.notFound();
    const bet = t.bet_id ? await db.get<{ id: number; game: string; amount: number; payout: number; status: string }>('SELECT id, game, amount, payout, status FROM bets WHERE id = ?', [t.bet_id]) : null;
    const messages = await db.all<{ id: number; system: number; from_staff: number; internal: number; body: string; created_at: number; display_name: string }>(
      'SELECT m.id, m.system, m.from_staff, m.internal, m.body, m.created_at, u.display_name FROM support_messages m JOIN users u ON u.id = m.author_id WHERE m.ticket_id = ? ORDER BY m.id', [id],
    );
    return {
      ticket: {
        id: t.id, category: t.category, categoryName: SUPPORT_CATEGORIES[t.category] ?? t.category, subject: t.subject, status: t.status, createdAt: t.created_at, threadId: t.discord_thread_id,
        player: { userId: t.user_id, name: t.display_name, username: t.username, characterId: t.character_id, discordId: t.discord_id },
        bet, balance: await getBalance(db, t.user_id), bonus: await getBonus(db, t.user_id),
        messages: messages.map((m) => ({ id: m.id, fromStaff: m.from_staff === 1, internal: m.internal === 1, body: m.body, at: m.created_at, author: m.system === 1 ? SYSTEM_NAME : m.display_name, system: m.system === 1 })),
      },
    };
  });

  /** Consultas sin cerrar que todavía no tienen hilo (las de antes del bot, o si el bot estuvo caído más de 7 días). */
  app.get('/api/bot/support/sin-hilo', bot, async () => {
    const rows = await db.all<{ id: number }>("SELECT id FROM support_tickets WHERE status <> 'cerrado' AND discord_thread_id IS NULL ORDER BY id LIMIT 25");
    return { ids: rows.map((r) => r.id) };
  });

  app.post('/api/bot/support/:id/thread', {
    ...bot,
    schema: { params: ticketParam, body: { type: 'object', additionalProperties: false, required: ['threadId'], properties: { threadId: actorProp } } },
  }, async (req) => {
    const r = await db.run('UPDATE support_tickets SET discord_thread_id = ? WHERE id = ?', [(req.body as { threadId: string }).threadId, (req.params as { id: number }).id]);
    if (!r.changes) throw Errors.notFound();
    return { ok: true };
  });

  app.post('/api/bot/support/:id/reply', {
    ...bot,
    schema: {
      params: ticketParam,
      body: { type: 'object', additionalProperties: false, required: ['actorDiscordId', 'body'], properties: { actorDiscordId: actorProp, body: { type: 'string', maxLength: SUPPORT_BODY_MAX * 2 }, internal: { type: 'boolean' } } },
    },
  }, async (req) => {
    const b = req.body as { actorDiscordId: string; body: string; internal?: boolean };
    const actor = await staffActor(b.actorDiscordId);
    await db.transaction((tx) => staffReply(tx, (req.params as { id: number }).id, actor, b.body, b.internal === true, 'discord'));
    return { ok: true, author: actor.name };
  });

  app.post('/api/bot/support/:id/status', {
    ...bot,
    schema: {
      params: ticketParam,
      body: { type: 'object', additionalProperties: false, required: ['actorDiscordId', 'status'], properties: { actorDiscordId: actorProp, status: { type: 'string', enum: ['cerrado', 'abierto'] } } },
    },
  }, async (req) => {
    const b = req.body as { actorDiscordId: string; status: 'cerrado' | 'abierto' };
    const actor = await staffActor(b.actorDiscordId);
    const next = await db.transaction((tx) => setTicketStatus(tx, (req.params as { id: number }).id, actor, b.status, 'discord'));
    return { ok: true, status: next, author: actor.name };
  });

  /**
   * El staff aprueba, rechaza o confirma la transferencia de un retiro en Discord. Solo admins del casino (ver staffActor).
   */
  app.post('/api/bot/withdrawals/:id/:action', {
    ...bot,
    schema: {
      params: { type: 'object', required: ['id', 'action'], properties: { id: { type: 'integer', minimum: 1 }, action: { type: 'string', enum: ['approve', 'paid', 'reject'] } } },
      body: { type: 'object', additionalProperties: false, required: ['actorDiscordId'], properties: { actorDiscordId: { type: 'string', pattern: '^\\d{17,20}$' }, note: { type: 'string', maxLength: 200 } } },
    },
  }, async (req) => {
    const { id, action } = req.params as { id: number; action: WithdrawAction };
    const { actorDiscordId, note } = req.body as { actorDiscordId: string; note?: string };
    const actor = await staffActor(actorDiscordId);
    return resolveWithdraw(db, cfg, ctx.provider, actor, id, action, note?.trim() || null, 'discord');
  });

  /**
   * Avisos pendientes. Cada aviso de un jugador trae su cuenta de Discord si está vinculada y con avisos activados.
   * El bot confirma hasta dónde procesó con POST /api/bot/events/ack (así, si se reinicia, sigue donde quedó).
   */
  app.get('/api/bot/events', bot, async () => {
    const cursor = Number((await db.get<{ value: string }>("SELECT value FROM bot_state WHERE key = 'cursor'"))?.value ?? 0);
    const rows = await db.all<{ id: number; kind: string; user_id: number | null; payload: string; created_at: number; discord_id: string | null; notify: number | null }>(
      `SELECT e.id, e.kind, e.user_id, e.payload, e.created_at, l.discord_id, l.notify FROM bot_events e
       LEFT JOIN discord_links l ON l.user_id = e.user_id WHERE e.id > ? ORDER BY e.id LIMIT 50`,
      [cursor],
    );
    return {
      events: rows.map((r) => ({
        id: r.id, kind: r.kind, at: r.created_at, payload: JSON.parse(r.payload),
        discordId: r.discord_id && r.notify === 1 ? r.discord_id : null,
        linkedDiscordId: r.discord_id,
      })),
    };
  });

  app.post('/api/bot/events/ack', {
    ...bot,
    schema: { body: { type: 'object', additionalProperties: false, required: ['upTo'], properties: { upTo: { type: 'integer', minimum: 0 } } } },
  }, async (req) => {
    const { upTo } = req.body as { upTo: number };
    await db.run("INSERT INTO bot_state (key, value) VALUES ('cursor', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE CAST(bot_state.value AS INTEGER) < CAST(excluded.value AS INTEGER)", [String(upTo)]);
    await pruneBotEvents(db);
    return { ok: true };
  });
}
