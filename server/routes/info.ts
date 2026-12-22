import type { FastifyInstance } from 'fastify';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AppCtx } from '../context.js';
import { ACTIVE_GAMES, isGameId } from '../../shared/catalog.js';
import { allSettings } from '../settings.js';
import { activeSeed, fairInfo, rotateSeed } from '../fair.js';
import { Errors } from '../errors.js';
import { paytableFor } from '../../shared/paytables.js';
import { hiddenUsers, privateUsers } from '../profile.js';
import { clock } from '../clock.js';

/** Nombre público en las apuestas en vivo: nombre y la inicial del apellido. */
export function publicName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0].slice(0, 12);
}

export function registerInfo(app: FastifyInstance, ctx: AppCtx) {
  const { db, pub } = ctx;

  app.get('/api/health', async () => ({ ok: true }));

  /** Qué modelos y miniaturas existen (así el navegador no pide archivos que faltan) y el manifest de Blender. */
  let assetsCache: { at: number; data: unknown } | null = null;
  app.get('/api/assets', async () => {
    if (assetsCache && Date.now() - assetsCache.at < 10_000) return assetsCache.data;
    const list = (dir: string, re: RegExp) => {
      try {
        return readdirSync(resolve(ctx.cfg.assetsDir, dir)).filter((f) => re.test(f));
      } catch {
        return [];
      }
    };
    let manifest: unknown = null;
    try {
      manifest = JSON.parse(readFileSync(resolve(ctx.cfg.assetsDir, 'models/manifest.json'), 'utf8'));
    } catch {
      manifest = null;
    }
    const data = { models: list('models', /^[A-Za-z0-9_-]+\.glb$/), sdModels: list('models/sd', /^[A-Za-z0-9_-]+\.glb$/), thumbs: list('thumbs', /^[A-Za-z0-9_-]+\.(webp|png)$/), manifest };
    assetsCache = { at: Date.now(), data };
    return data;
  });

  /** Catálogo con estado, límites y tablas de pago (lo que el jugador ve antes de apostar). */
  app.get('/api/games', async () => {
    const settings = await allSettings(db);
    return {
      games: ACTIVE_GAMES.map((g) => {
        const s = settings.find((x) => x.game === g.id)!;
        const r = s.rtpBps;
        const paytable = paytableFor(g.id, r, ctx.slotStrip);
        return { ...g, enabled: s.enabled, minVip: s.minVip, rtpBps: r, minBet: s.minBet, maxBet: s.maxBet, maxPayout: s.maxPayout, paytable };
      }),
    };
  });

  /**
   * Cuántos jugadores distintos jugaron cada juego en los últimos 15 minutos ("· 12 jugando").
   * Solo números agregados, sin nombres; se recalcula como mucho cada 15 segundos.
   */
  let activityCache: { at: number; data: { window: number; total: number; games: Record<string, number> } } | null = null;
  app.get('/api/games/activity', async () => {
    const now = clock.now();
    if (activityCache && now - activityCache.at < 15_000) return activityCache.data;
    const since = now - 15 * 60_000;
    const rows = await db.all<{ game: string; n: number }>(
      `SELECT game, COUNT(DISTINCT user_id) AS n FROM (
         SELECT game, user_id FROM bets WHERE settled_at > ?
         UNION ALL SELECT game, user_id FROM bets WHERE status = 'open' AND created_at > ?
       ) GROUP BY game`,
      [since, since],
    );
    const tot = await db.get<{ n: number }>(
      `SELECT COUNT(DISTINCT user_id) AS n FROM (
         SELECT user_id FROM bets WHERE settled_at > ?
         UNION ALL SELECT user_id FROM bets WHERE status = 'open' AND created_at > ?
       )`,
      [since, since],
    );
    const games: Record<string, number> = {};
    for (const g of ACTIVE_GAMES) games[g.id] = 0;
    for (const r of rows) if (r.game in games) games[r.game] = r.n;
    activityCache = { at: now, data: { window: 15, total: tot?.n ?? 0, games } };
    return activityCache.data;
  });

  app.get('/api/bets/live', async () => {
    const rows = await db.all<{ id: number; game: string; amount: number; payout: number; settled_at: number; display_name: string; user_id: number }>(
      `SELECT b.id, b.game, b.amount, b.payout, b.settled_at, u.display_name, b.user_id FROM bets b JOIN users u ON u.id = b.user_id
       WHERE b.status = 'settled' ORDER BY b.settled_at DESC, b.id DESC LIMIT 20`,
    );
    // Quien eligió ocultar su nombre en el perfil aparece como "Jugador".
    const ids = [...new Set(rows.map((r) => r.user_id))];
    const hidden = await hiddenUsers(db, ids);
    const priv = await privateUsers(db, ids);
    return { bets: rows.map((r) => ({ id: r.id, game: r.game, player: hidden.has(r.user_id) ? 'Jugador' : publicName(r.display_name), pid: hidden.has(r.user_id) || priv.has(r.user_id) ? null : r.user_id, amount: r.amount, payout: r.payout, m100: Math.floor((r.payout * 100) / r.amount), at: r.settled_at })) };
  });

  // Historial propio, paginado y por juego. Las cuentas por juego alimentan las pestañas.
  const PAGE_SIZE = 20;
  app.get('/api/bets/mine', {
    preValidation: ctx.authRead,
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { page: { type: 'integer', minimum: 1, maximum: 100000 }, game: { type: 'string', maxLength: 20 } } } },
  }, async (req) => {
    const { page = 1, game } = req.query as { page?: number; game?: string };
    if (game && !isGameId(game)) throw Errors.badRequest();
    const uid = req.user!.id;
    const where = game ? 'user_id = ? AND game = ?' : 'user_id = ?';
    const args: (number | string)[] = game ? [uid, game] : [uid];
    const rows = await db.all<{ id: number; game: string; amount: number; payout: number; status: string; created_at: number; nonce: number }>(
      `SELECT id, game, amount, payout, status, created_at, nonce FROM bets WHERE ${where} ORDER BY id DESC LIMIT ${PAGE_SIZE} OFFSET ?`,
      [...args, (page - 1) * PAGE_SIZE],
    );
    const sum = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM bets WHERE ${where}`, args);
    const counts = await db.all<{ game: string; n: number }>('SELECT game, COUNT(*) AS n FROM bets WHERE user_id = ? GROUP BY game', [uid]);
    return {
      bets: rows.map((r) => ({ id: r.id, game: r.game, amount: r.amount, payout: r.payout, status: r.status, m100: r.status === 'settled' ? Math.floor((r.payout * 100) / r.amount) : null, createdAt: r.created_at, nonce: r.nonce })),
      page, pageSize: PAGE_SIZE, total: sum?.n ?? 0,
      counts: Object.fromEntries(counts.map((c) => [c.game, c.n])),
    };
  });

  app.get('/api/bets/:id', {
    preValidation: ctx.authRead,
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const r = await db.get<{ id: number; game: string; amount: number; payout: number; status: string; params: string; result: string | null; nonce: number; created_at: number; rtp_bps: number; server_seed: string; server_seed_hash: string; client_seed: string; active: number }>(
      `SELECT b.id, b.game, b.amount, b.payout, b.status, b.params, b.result, b.nonce, b.created_at, b.rtp_bps, f.server_seed, f.server_seed_hash, f.client_seed, f.active
       FROM bets b JOIN fair_seeds f ON f.id = b.seed_id WHERE b.id = ? AND b.user_id = ?`,
      [(req.params as { id: number }).id, req.user!.id],
    );
    if (!r) throw Errors.notFound();
    return {
      bet: {
        id: r.id, game: r.game, amount: r.amount, payout: r.payout, status: r.status, createdAt: r.created_at, rtpBps: r.rtp_bps,
        params: JSON.parse(r.params), result: r.status === 'settled' && r.result ? JSON.parse(r.result) : null,
        fair: { serverSeedHash: r.server_seed_hash, clientSeed: r.client_seed, nonce: r.nonce, serverSeed: r.active ? null : r.server_seed },
      },
    };
  });

  app.get('/api/fair', { preValidation: ctx.authRead }, async (req) => {
    await db.transaction((tx) => activeSeed(tx, req.user!.id));
    return fairInfo(db, req.user!.id);
  });

  app.post('/api/fair/rotate', {
    preValidation: ctx.auth, config: { rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } },
    schema: { body: { type: 'object', additionalProperties: false, required: ['clientSeed'], properties: { clientSeed: { type: 'string', minLength: 1, maxLength: 64 } } } },
  }, async (req) => {
    await db.transaction((tx) => rotateSeed(tx, req.user!.id, (req.body as { clientSeed: string }).clientSeed));
    return fairInfo(db, req.user!.id);
  });

  // ---- Datos públicos de VW-RP (con caché en el servidor) ----
  const safe = (fn: () => Promise<unknown>) => async () => {
    try {
      return await fn();
    } catch {
      throw Errors.upstream();
    }
  };
  app.get('/api/vwrp/status', safe(() => pub.status()));
  app.get('/api/vwrp/stats', safe(() => pub.stats()));
  app.get('/api/vwrp/news', safe(() => pub.news()));
}
