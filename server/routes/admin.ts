import type { FastifyInstance } from 'fastify';
import type { AppCtx } from '../context.js';
import { isGameId, isRetired, GAMES } from '../../shared/catalog.js';
import { allSettings, audit, getSettings, HARD_MAX_BET, HARD_MAX_PAYOUT, writeSettings } from '../settings.js';
import { Errors } from '../errors.js';
import { clock } from '../clock.js';
import type { SqlDriver } from '../db/driver.js';
import type { Config } from '../config.js';
import { credit, debit } from '../wallet.js';
import { emitBot } from '../botEvents.js';
import { guardTarget, isOwner, notOwnAccount } from '../guards.js';
import { createTestWithdrawals, pendingForStaff, resolveWithdraw, staffItem, type WithdrawAction } from '../withdrawals.js';
import { VIP_MAX, vipName } from '../../shared/profile.js';
import { vipLevelOf, grantOf, getPrices, removeMedia } from '../profile.js';

/** Panel de administración. Todo cambio queda en el registro de auditoría con el antes y el después. */
export function registerAdmin(app: FastifyInstance, ctx: AppCtx) {
  const { db } = ctx;
  const read = { preValidation: ctx.admin };

  app.get('/api/admin/games', read, async () => {
    const settings = await allSettings(db);
    const since24 = clock.now() - 24 * 3600 * 1000;
    const stats = await db.all<{ game: string; n: number; wagered: number; paid: number; wins: number; n24: number; wagered24: number; paid24: number }>(
      `SELECT game, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS wagered, COALESCE(SUM(payout), 0) AS paid,
              SUM(CASE WHEN payout > amount THEN 1 ELSE 0 END) AS wins,
              SUM(CASE WHEN settled_at >= ? THEN 1 ELSE 0 END) AS n24,
              COALESCE(SUM(CASE WHEN settled_at >= ? THEN amount ELSE 0 END), 0) AS wagered24,
              COALESCE(SUM(CASE WHEN settled_at >= ? THEN payout ELSE 0 END), 0) AS paid24
       FROM bets WHERE status = 'settled' GROUP BY game`,
      [since24, since24, since24],
    );
    const open = await db.all<{ game: string; n: number; amount: number }>("SELECT game, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amount FROM bets WHERE status = 'open' GROUP BY game");
    return {
      games: settings.filter((s) => !isRetired(s.game)).map((s) => {
        const st = stats.find((x) => x.game === s.game);
        const op = open.find((x) => x.game === s.game);
        return {
          ...s,
          name: GAMES.find((g) => g.id === s.game)!.name,
          stats: {
            bets: st?.n ?? 0, wagered: st?.wagered ?? 0, paid: st?.paid ?? 0, profit: (st?.wagered ?? 0) - (st?.paid ?? 0),
            observedRtp: st && st.wagered > 0 ? st.paid / st.wagered : null,
            winRate: st && st.n > 0 ? st.wins / st.n : null,
            bets24h: st?.n24 ?? 0, profit24h: (st?.wagered24 ?? 0) - (st?.paid24 ?? 0),
            openBets: op?.n ?? 0, openAmount: op?.amount ?? 0,
          },
        };
      }),
      limits: { maxBet: HARD_MAX_BET, maxPayout: HARD_MAX_PAYOUT },
    };
  });

  app.patch('/api/admin/games/:game', {
    preValidation: ctx.admin,
    config: { rateLimit: { max: 30, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } },
    schema: {
      params: { type: 'object', required: ['game'], properties: { game: { type: 'string', maxLength: 20 } } },
      body: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: {
          enabled: { type: 'boolean' },
          minVip: { type: 'integer', minimum: 0, maximum: VIP_MAX },
          minBet: { type: 'integer', minimum: 1, maximum: HARD_MAX_BET },
          maxBet: { type: 'integer', minimum: 1, maximum: HARD_MAX_BET },
          maxPayout: { type: 'integer', minimum: 1, maximum: HARD_MAX_PAYOUT },
        },
      },
    },
  }, async (req) => {
    const game = (req.params as { game: string }).game;
    if (!isGameId(game)) throw Errors.notFound();
    const patch = req.body as Partial<{ enabled: boolean; minVip: number; minBet: number; maxBet: number; maxPayout: number }>;
    return db.transaction(async (tx) => {
      const before = await getSettings(tx, game);
      const after = { ...before, ...patch };
      if (after.minBet > after.maxBet) throw Errors.badRequest('limites_invalidos', 'La apuesta mínima no puede ser mayor que la máxima.');
      await writeSettings(tx, after, req.user!.id);
      await audit(tx, req.user!.id, 'juego.configurar', game, before, after, req.ip);
      return { game: after };
    });
  });

  app.get('/api/admin/audit', {
    preValidation: ctx.admin,
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { before: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const before = (req.query as { before?: number }).before ?? Number.MAX_SAFE_INTEGER;
    const rows = await db.all<{ id: number; action: string; target: string; before_json: string | null; after_json: string | null; ip: string | null; created_at: number; actor: string | null }>(
      `SELECT a.id, a.action, a.target, a.before_json, a.after_json, a.ip, a.created_at, u.display_name AS actor
       FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id WHERE a.id < ? ORDER BY a.id DESC LIMIT 50`,
      [before],
    );
    return { entries: rows.map((r) => ({ id: r.id, action: r.action, target: r.target, before: r.before_json ? JSON.parse(r.before_json) : null, after: r.after_json ? JSON.parse(r.after_json) : null, ip: r.ip, at: r.created_at, actor: r.actor ?? 'sistema' })) };
  });

  app.get('/api/admin/overview', read, async () => {
    const t = await db.get<{ users: number; balance: number }>('SELECT COUNT(*) AS users, COALESCE(SUM(balance), 0) AS balance FROM wallets');
    const tr = await db.all<{ kind: string; status: string; n: number; amount: number }>('SELECT kind, status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amount FROM transfers WHERE test = 0 GROUP BY kind, status');
    const recent = await db.all<{ id: number; kind: string; amount: number; status: string; created_at: number; display_name: string }>(
      'SELECT t.id, t.kind, t.amount, t.status, t.created_at, u.display_name FROM transfers t JOIN users u ON u.id = t.user_id WHERE t.test = 0 ORDER BY t.id DESC LIMIT 20',
    );
    return {
      users: t?.users ?? 0, balances: t?.balance ?? 0, transfers: tr,
      recentTransfers: recent.map((r) => ({ id: r.id, kind: r.kind, amount: r.amount, status: r.status, at: r.created_at, player: r.display_name })),
    };
  });

  // ---- Retiros: el staff los aprueba o los rechaza (ver server/withdrawals.ts) ----
  app.get('/api/admin/withdrawals', read, async () => {
    const rows = await pendingForStaff(db);
    return { withdrawals: rows.map((r) => ({ ...staffItem(r), id: r.id, at: r.created_at, username: r.username, accountId: r.account_id, approver: r.approver, paying: r.provider_ref !== 'manual' })) };
  });

  const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } };
  app.post('/api/admin/withdrawals/:id/:action', {
    preValidation: ctx.admin,
    schema: {
      params: { type: 'object', required: ['id', 'action'], properties: { id: { type: 'integer', minimum: 1 }, action: { type: 'string', enum: ['approve', 'paid', 'reject'] } } },
      body: { type: 'object', additionalProperties: false, properties: { note: { type: 'string', maxLength: 200 } } },
    },
  }, async (req) => {
    const { id, action } = req.params as { id: number; action: WithdrawAction };
    const note = (req.body as { note?: string } | undefined)?.note?.trim() || null;
    const u = req.user!;
    return resolveWithdraw(db, ctx.cfg, ctx.provider, { id: u.id, accountId: u.accountId, name: u.displayName }, id, action, note, 'web');
  });

  /** Movimientos de prueba a nombre de quien los pide: disparan las alertas sin mover dinero. */
  app.post('/api/admin/withdrawals/test', {
    preValidation: ctx.admin,
    schema: { body: { type: 'object', additionalProperties: false, properties: {} } },
  }, async (req) => {
    const u = req.user!;
    return createTestWithdrawals(db, { id: u.id, accountId: u.accountId, characterId: u.characterId, displayName: u.displayName });
  });

  // ---- Jugadores: buscar, suspender o reactivar y ajustar saldo (todo auditado) ----
  app.get('/api/admin/players', {
    preValidation: ctx.admin,
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { q: { type: 'string', maxLength: 60 } } } },
  }, async (req) => {
    const q = ((req.query as { q?: string }).q ?? '').trim();
    const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    const rows = await db.all<{ id: number; display_name: string; character_id: string; username: string; account_id: string; role: string; disabled: number; created_at: number; balance: number; bonus: number; bets: number; wagered: number; paid: number }>(
      `SELECT u.id, u.display_name, u.character_id, u.username, u.account_id, u.role, u.disabled, u.created_at, COALESCE(w.balance, 0) AS balance, COALESCE(w.bonus, 0) AS bonus,
              COUNT(b.id) AS bets, COALESCE(SUM(b.amount), 0) AS wagered, COALESCE(SUM(CASE WHEN b.status = 'settled' THEN b.payout ELSE 0 END), 0) AS paid
       FROM users u LEFT JOIN wallets w ON w.user_id = u.id LEFT JOIN bets b ON b.user_id = u.id
       WHERE u.character_id <> 'cuenta' AND (? = '' OR u.display_name LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.account_id = ? OR u.character_id = ?)
       GROUP BY u.id ORDER BY u.id DESC LIMIT 100`,
      [q, like, like, q, q],
    );
    const vip = new Map<number, { level: number; grant: { level: number; expiresAt: number } | null }>();
    for (const r of rows) {
      const g = await grantOf(db, r.id);
      vip.set(r.id, { level: await vipLevelOf(db, r.id), grant: g && g.expiresAt > clock.now() ? { level: g.level, expiresAt: g.expiresAt } : null });
    }
    return { players: rows.map((r) => ({ vip: vip.get(r.id), id: r.id, name: r.display_name, characterId: r.character_id, username: r.username, accountId: r.account_id, role: r.role, owner: isOwner(ctx.cfg, r.account_id), disabled: r.disabled === 1, createdAt: r.created_at, balance: r.balance, bonus: r.bonus, bets: r.bets, wagered: r.wagered, paid: r.paid })) };
  });

  app.post('/api/admin/players/:id/disabled', {
    preValidation: ctx.admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['disabled'], properties: { disabled: { type: 'boolean' }, note: { type: 'string', maxLength: 200 } } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { disabled, note } = req.body as { disabled: boolean; note?: string };
    await db.transaction(async (tx) => {
      const u = await tx.get<{ disabled: number; account_id: string }>('SELECT disabled, account_id FROM users WHERE id = ?', [id]);
      if (!u) throw Errors.notFound();
      if (u.account_id === req.user!.accountId) throw Errors.badRequest('a_vos_mismo', 'No podés suspender tu propia cuenta.');
      guardTarget(ctx.cfg, req.user!.accountId, u.account_id, null);
      if (isOwner(ctx.cfg, u.account_id)) throw Errors.badRequest('es_dueno', 'No se puede suspender a un dueño.');
      const admin = await tx.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE account_id = ? AND role = 'admin'", [u.account_id]);
      // Solo un dueño puede suspender a un administrador.
      if (disabled && (admin?.n ?? 0) > 0 && !isOwner(ctx.cfg, req.user!.accountId)) throw Errors.badRequest('es_admin', 'No se puede suspender a un administrador.');
      // La suspensión es de la cuenta de VW-RP entera: con otro personaje tampoco puede jugar.
      await tx.run('UPDATE users SET disabled = ? WHERE account_id = ?', [disabled ? 1 : 0, u.account_id]);
      if (disabled) await tx.run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE account_id = ?)', [u.account_id]);
      await audit(tx, req.user!.id, disabled ? 'jugador.suspender' : 'jugador.reactivar', `user:${id}`, { disabled: u.disabled === 1 }, { disabled, note: note ?? null }, req.ip);
    });
    return { ok: true };
  });

  app.post('/api/admin/players/:id/adjust', {
    preValidation: ctx.admin,
    schema: {
      params: idParam,
      body: { type: 'object', additionalProperties: false, required: ['amount', 'note'], properties: { amount: { type: 'integer', minimum: -HARD_MAX_PAYOUT, maximum: HARD_MAX_PAYOUT }, note: { type: 'string', minLength: 3, maxLength: 200 } } },
    },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { amount, note } = req.body as { amount: number; note: string };
    if (amount === 0) throw Errors.badRequest('monto_cero', 'El ajuste no puede ser cero.');
    const balance = await db.transaction(async (tx) => {
      const u = await tx.get<{ id: number }>('SELECT id FROM users WHERE id = ?', [id]);
      if (!u) throw Errors.notFound();
      await notOwnAccount(tx, ctx.cfg, req.user!.accountId, 'SELECT account_id FROM users WHERE id = ?', id);
      const before = (await tx.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = ?', [id]))?.balance ?? 0;
      const ref = `admin:${req.user!.id}:${clock.now()}`;
      const after = amount > 0 ? await credit(tx, id, amount, 'adjust', ref) : await debit(tx, id, -amount, 'adjust', ref);
      await audit(tx, req.user!.id, 'jugador.ajustar_saldo', `user:${id}`, { balance: before }, { balance: after, amount, note }, req.ip);
      return after;
    });
    return { balance };
  });
}

/** Membresía VIP dada por el staff (por ejemplo, vendida en el juego o de premio). Nivel 0 la quita. Queda auditada. */
export function registerVipGrants(app: FastifyInstance, ctx: AppCtx) {
  const { db } = ctx;
  app.post('/api/admin/players/:id/vip', {
    preValidation: ctx.admin,
    config: { rateLimit: { max: 30, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } },
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object', additionalProperties: false, required: ['level', 'note'],
        properties: { level: { type: 'integer', minimum: 0, maximum: VIP_MAX }, days: { type: 'integer', minimum: 1, maximum: 365 }, note: { type: 'string', minLength: 3, maxLength: 200 } },
      },
    },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { level, days = 30, note } = req.body as { level: number; days?: number; note: string };
    await db.transaction(async (tx) => {
      const u = await tx.get<{ account_id: string }>('SELECT account_id FROM users WHERE id = ?', [id]);
      if (!u) throw Errors.notFound();
      guardTarget(ctx.cfg, req.user!.accountId, u.account_id, 'No podés darte una membresía a vos mismo. Pedíselo a otro administrador.');
      const before = await grantOf(tx, id);
      if (level === 0) await tx.run('DELETE FROM vip_grants WHERE user_id = ?', [id]);
      else {
        const expires = clock.now() + days * 86_400_000;
        await tx.run(
          'INSERT INTO vip_grants (user_id, level, expires_at, granted_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET level = excluded.level, expires_at = excluded.expires_at, granted_by = excluded.granted_by, note = excluded.note, created_at = excluded.created_at',
          [id, level, expires, req.user!.id, note, clock.now()],
        );
      }
      await audit(tx, req.user!.id, level === 0 ? 'vip.quitar' : 'vip.dar', `user:${id}`, before, level === 0 ? null : { level: vipName(level), days, note }, req.ip);
      await emitBot(tx, 'vip_changed', id);
    });
    return { vip: { level: await vipLevelOf(db, id), grant: level === 0 ? null : await grantOf(db, id) } };
  });

  // Moderación: quitar la foto o la portada de un jugador (queda auditado)
  app.post('/api/admin/players/:id/media/remove', {
    preValidation: ctx.admin,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: { type: 'object', additionalProperties: false, required: ['kind', 'note'], properties: { kind: { type: 'string', enum: ['avatar', 'banner'] }, note: { type: 'string', minLength: 3, maxLength: 200 } } },
    },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { kind, note } = req.body as { kind: 'avatar' | 'banner'; note: string };
    const u = await db.get<{ id: number; account_id: string }>('SELECT id, account_id FROM users WHERE id = ?', [id]);
    if (!u) throw Errors.notFound();
    guardTarget(ctx.cfg, req.user!.accountId, u.account_id, null);
    await removeMedia(db, id, kind);
    await audit(db, req.user!.id, kind === 'avatar' ? 'perfil.quitar_foto' : 'perfil.quitar_portada', `user:${id}`, null, { note }, req.ip);
    return { ok: true };
  });

  // Moderación: borrar el título, el estado y la presentación de un jugador (queda auditado)
  app.post('/api/admin/players/:id/profile/clear', {
    preValidation: ctx.admin,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: { type: 'object', additionalProperties: false, required: ['note'], properties: { note: { type: 'string', minLength: 3, maxLength: 200 } } },
    },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { note } = req.body as { note: string };
    const u = await db.get<{ id: number; account_id: string }>('SELECT id, account_id FROM users WHERE id = ?', [id]);
    if (!u) throw Errors.notFound();
    guardTarget(ctx.cfg, req.user!.accountId, u.account_id, null);
    const before = await db.get<{ tag: string | null; bio: string | null; status: string | null }>('SELECT tag, bio, status FROM profiles WHERE user_id = ?', [id]);
    await db.run('UPDATE profiles SET tag = NULL, bio = NULL, status = NULL, status_until = NULL, updated_at = ? WHERE user_id = ?', [clock.now(), id]);
    await audit(db, req.user!.id, 'perfil.limpiar_textos', `user:${id}`, before ?? null, { note }, req.ip);
    return { ok: true };
  });

  // Precios de la tienda (pases VIP)
  app.get('/api/admin/shop', { preValidation: ctx.admin }, async () => ({ prices: await getPrices(db) }));
  app.put('/api/admin/shop', {
    preValidation: ctx.admin,
    config: { rateLimit: { max: 20, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } },
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['prices'],
        properties: { prices: { type: 'array', minItems: VIP_MAX, maxItems: VIP_MAX, items: { type: 'object', additionalProperties: false, required: ['level', 'price', 'days'], properties: { level: { type: 'integer', minimum: 1, maximum: VIP_MAX }, price: { type: 'integer', minimum: 1000, maximum: HARD_MAX_PAYOUT }, days: { type: 'integer', minimum: 1, maximum: 365 } } } } },
      },
    },
  }, async (req) => {
    const { prices } = req.body as { prices: { level: number; price: number; days: number }[] };
    if (new Set(prices.map((p) => p.level)).size !== VIP_MAX) throw Errors.badRequest('precios_invalidos', 'Tiene que haber un precio por nivel.');
    return db.transaction(async (tx) => {
      const before = await getPrices(tx);
      for (const p of prices) await tx.run('UPDATE vip_prices SET price = ?, days = ? WHERE level = ?', [p.price, p.days, p.level]);
      await audit(tx, req.user!.id, 'tienda.precios', 'vip_prices', before, prices, req.ip);
      return { prices: await getPrices(tx) };
    });
  });
}
