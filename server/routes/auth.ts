import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import type { AppCtx } from '../context.js';
import type { SqlDriver } from '../db/driver.js';
import { clearSessionCookie, createSession, csrfFor, loadSession, setSessionCookie } from '../security/session.js';
import { hmac, randomToken, safeEqual, sha256hex } from '../security/tokens.js';
import { AppError, Errors } from '../errors.js';
import { getBalance, getBonus } from '../wallet.js';
import { clock } from '../clock.js';
import type { VwrpIdentity } from '../vwrp/types.js';
import type { Config } from '../config.js';
import { profileSummary } from '../profile.js';

const LOCK_AFTER = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

async function isLocked(db: SqlDriver, key: string) {
  const r = await db.get<{ locked_until: number }>('SELECT locked_until FROM login_failures WHERE key = ?', [key]);
  return !!r && r.locked_until > clock.now();
}

async function registerFailure(db: SqlDriver, key: string) {
  const now = clock.now();
  await db.transaction(async (tx) => {
    const r = await tx.get<{ count: number; first_at: number }>('SELECT count, first_at FROM login_failures WHERE key = ?', [key]);
    if (!r || r.first_at < now - LOCK_WINDOW_MS) {
      await tx.run('INSERT INTO login_failures (key, count, first_at, locked_until) VALUES (?, 1, ?, 0) ON CONFLICT (key) DO UPDATE SET count = 1, first_at = excluded.first_at, locked_until = 0', [key, now]);
      return;
    }
    const count = r.count + 1;
    await tx.run('UPDATE login_failures SET count = ?, locked_until = ? WHERE key = ?', [count, count >= LOCK_AFTER ? now + LOCK_WINDOW_MS : 0, key]);
  });
}

/** Solo es admin quien figura en la configuración (por cuenta de VW-RP o por Discord). Nadie más. */
export function isAdminIdentity(ident: Pick<VwrpIdentity, 'accountId' | 'discordId'>, cfg: Pick<Config, 'adminAccountIds' | 'adminDiscordIds'> & { ownerAccountIds?: string[] }): boolean {
  return cfg.adminAccountIds.includes(ident.accountId) || !!cfg.ownerAccountIds?.includes(ident.accountId) || (!!ident.discordId && cfg.adminDiscordIds.includes(ident.discordId));
}

/** Crea o actualiza el usuario del casino (uno por personaje) y su billetera. El rol se recalcula en cada ingreso. */
export async function upsertUser(db: SqlDriver, ident: VwrpIdentity, characterId: string, cfg: Pick<Config, 'adminAccountIds' | 'adminDiscordIds'> & { ownerAccountIds?: string[] }): Promise<number> {
  const ch = ident.characters.find((c) => c.id === characterId)!;
  const externalId = `${ident.accountId}:${ch.id}`;
  const role = isAdminIdentity(ident, cfg) ? 'admin' : 'player';
  return db.transaction(async (tx) => {
    const now = clock.now();
    const row = await tx.get<{ id: number }>(
      `INSERT INTO users (external_id, account_id, character_id, username, display_name, role, discord_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (external_id) DO UPDATE SET username = excluded.username, display_name = excluded.display_name, role = excluded.role, discord_id = excluded.discord_id
       RETURNING id`,
      [externalId, ident.accountId, ch.id, ident.username.slice(0, 40), ch.name.slice(0, 60), role, ident.discordId ?? null, now],
    );
    await tx.run('INSERT INTO wallets (user_id, balance, updated_at) VALUES (?, 0, ?) ON CONFLICT (user_id) DO NOTHING', [row!.id, now]);
    return row!.id;
  });
}

/** Guarda la lista de personajes de la cuenta (para elegir y cambiar de personaje sin volver a VW-RP). */
async function saveCharacters(db: SqlDriver, ident: VwrpIdentity) {
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM account_characters WHERE account_id = ?', [ident.accountId]);
    for (const c of ident.characters) {
      await tx.run('INSERT INTO account_characters (account_id, character_id, name, updated_at) VALUES (?, ?, ?, ?)', [ident.accountId, c.id, c.name.slice(0, 60), clock.now()]);
    }
  });
}

async function identityFor(db: SqlDriver, accountId: string, username: string, discordId: string | null): Promise<VwrpIdentity> {
  const characters = await db.all<{ id: string; name: string }>('SELECT character_id AS id, name FROM account_characters WHERE account_id = ? ORDER BY name', [accountId]);
  return { accountId, username, discordId: discordId ?? undefined, characters };
}

export function registerAuth(app: FastifyInstance, ctx: AppCtx) {
  const { db, cfg, provider } = ctx;

  app.get('/api/auth/mode', async () => ({ mode: provider.loginMode, dev: cfg.env !== 'production' && provider.loginMode === 'password' }));

  app.get('/api/me', async (req) => {
    const user = await loadSession(db, req.cookies[cfg.cookieName]);
    if (!user) return { user: null };
    return {
      user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role, owner: ctx.cfg.ownerAccountIds.includes(user.accountId), profile: await profileSummary(db, user.id) },
      balance: await getBalance(db, user.id),
      bonus: await getBonus(db, user.id),
      csrf: csrfFor(cfg, user.tokenHash),
    };
  });

  async function finishLogin(req: any, reply: any, ident: VwrpIdentity, characterId?: string) {
    if (ident.characters.length === 0) throw Errors.badRequest('sin_personajes', 'Tu cuenta no tiene personajes.');
    let chosen = characterId ?? (ident.characters.length === 1 ? ident.characters[0].id : undefined);
    if (!chosen || !ident.characters.some((c) => c.id === chosen)) {
      return reply.code(409).send({ error: { code: 'elegir_personaje', message: 'Elegí con qué personaje vas a jugar.' }, characters: ident.characters });
    }
    await saveCharacters(db, ident);
    const userId = await upsertUser(db, ident, chosen, cfg);
    const disabled = await db.get<{ disabled: number }>('SELECT MAX(disabled) AS disabled FROM users WHERE account_id = ?', [ident.accountId]);
    if (disabled?.disabled) throw Errors.forbidden('Esta cuenta está suspendida en el casino.');
    // Sesión nueva en cada ingreso (evita fijación de sesión)
    const old = req.cookies[cfg.cookieName];
    if (old) await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256hex(old)]);
    // Sin IP: las reglas de VW-RP prohíben guardar IPs de los visitantes.
    const token = await createSession(db, userId, null, String(req.headers['user-agent'] ?? ''));
    setSessionCookie(reply, cfg, token);
    return { ok: true };
  }

  app.post('/api/auth/login', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['username', 'password'],
        properties: { username: { type: 'string', minLength: 1, maxLength: 40 }, password: { type: 'string', minLength: 1, maxLength: 200 }, characterId: { type: 'string', maxLength: 40 } },
      },
    },
  }, async (req, reply) => {
    if (provider.loginMode !== 'password' || !provider.loginWithPassword) throw Errors.notFound();
    const { username, password, characterId } = req.body as { username: string; password: string; characterId?: string };
    const key = `u:${username.toLowerCase()}`;
    if (await isLocked(db, key)) throw new AppError(429, 'bloqueado', 'Demasiados intentos fallidos. Probá de nuevo en 15 minutos.');
    const ident = await provider.loginWithPassword(username, password);
    if (!ident) {
      await registerFailure(db, key);
      throw new AppError(401, 'credenciales_invalidas', 'Usuario o contraseña incorrectos.');
    }
    await db.run('DELETE FROM login_failures WHERE key = ?', [key]);
    return finishLogin(req, reply, ident, characterId);
  });

  // ---- OAuth2 + PKCE con el UCP de VW-RP (cuando existan los endpoints) ----
  // Con HTTPS van con __Host- (solo este dominio exacto, Secure, ruta /): un subdominio no puede plantarlas.
  const OAUTH_COOKIE = cfg.cookieSecure ? '__Host-vb_oauth' : 'vb_oauth';
  const PICK_COOKIE = cfg.cookieSecure ? '__Host-vb_pick' : 'vb_pick';
  const AUTH_PATH = cfg.cookieSecure ? '/' : '/api/auth';
  const PICK_TTL_MS = 10 * 60 * 1000;
  app.get('/api/auth/oauth/start', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (_req, reply) => {
    if (provider.loginMode !== 'oauth' || !provider.authorizeUrl) throw Errors.notFound();
    const state = randomToken(24);
    const verifier = randomToken(48);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    // state y verifier viajan en una cookie firmada, de vida corta, solo para el regreso del UCP.
    const payload = `${state}.${verifier}.${clock.now()}`;
    reply.setCookie(OAUTH_COOKIE, `${payload}.${hmac(cfg.sessionSecret, payload)}`, { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'lax', path: AUTH_PATH, maxAge: 600 });
    return reply.redirect(provider.authorizeUrl(state, challenge));
  });

  app.get('/api/auth/callback', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { querystring: { type: 'object', properties: { code: { type: 'string', maxLength: 512 }, state: { type: 'string', maxLength: 128 }, iss: { type: 'string', maxLength: 200 }, error: { type: 'string', maxLength: 60 } } } },
  }, async (req, reply) => {
    if (provider.loginMode !== 'oauth' || !provider.exchangeCode) throw Errors.notFound();
    const { code, state } = req.query as { code?: string; state?: string };
    const raw = req.cookies[OAUTH_COOKIE] ?? '';
    reply.clearCookie(OAUTH_COOKIE, { path: AUTH_PATH });
    const [s, verifier, at, sig] = raw.split('.');
    const valid = s && verifier && at && sig && safeEqual(sig, hmac(cfg.sessionSecret, `${s}.${verifier}.${at}`)) && clock.now() - Number(at) < 600_000;
    if ((req.query as { error?: string }).error === 'access_denied') return reply.redirect('/ingresar?error=cancelado');
    if (!valid || !code || !state || !safeEqual(state, s)) return reply.redirect('/ingresar?error=oauth');
    let ident: VwrpIdentity;
    try {
      ident = await provider.exchangeCode(code, verifier);
    } catch {
      return reply.redirect('/ingresar?error=vwrp');
    }
    // Cada personaje tiene su propia billetera en el casino: siempre se elige con cuál jugar (aunque haya uno solo).
    if (ident.characters.length === 0) return reply.redirect('/ingresar?error=sin_personajes');
    await saveCharacters(db, ident);
    const pick = randomToken(32);
    await db.run('DELETE FROM pending_logins WHERE expires_at < ?', [clock.now()]);
    await db.run('INSERT INTO pending_logins (token_hash, account_id, username, discord_id, expires_at) VALUES (?, ?, ?, ?, ?)', [sha256hex(pick), ident.accountId, ident.username.slice(0, 40), ident.discordId ?? null, clock.now() + PICK_TTL_MS]);
    reply.setCookie(PICK_COOKIE, pick, { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'lax', path: AUTH_PATH, maxAge: PICK_TTL_MS / 1000 });
    return reply.redirect('/elegir-personaje');
  });

  // ---- Elegir personaje (después de ingresar) y cambiar de personaje ----
  async function pendingFrom(req: any) {
    const raw = req.cookies[PICK_COOKIE];
    if (!raw) return null;
    return db.get<{ account_id: string; username: string; discord_id: string | null }>('SELECT account_id, username, discord_id FROM pending_logins WHERE token_hash = ? AND expires_at > ?', [sha256hex(raw), clock.now()]);
  }

  app.get('/api/auth/characters', async (req) => {
    const pend = await pendingFrom(req);
    const user = pend ? null : await loadSession(db, req.cookies[cfg.cookieName]);
    if (!pend && !user) throw Errors.unauthorized();
    const accountId = pend?.account_id ?? user!.accountId;
    const list = await db.all<{ id: string; name: string; balance: number | null }>(
      `SELECT c.character_id AS id, c.name, w.balance FROM account_characters c
       LEFT JOIN users u ON u.account_id = c.account_id AND u.character_id = c.character_id
       LEFT JOIN wallets w ON w.user_id = u.id WHERE c.account_id = ? ORDER BY c.name`,
      [accountId],
    );
    return { characters: list.map((c) => ({ id: c.id, name: c.name, balance: c.balance ?? 0 })), current: user?.characterId ?? null };
  });

  app.post('/api/auth/character', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: { body: { type: 'object', additionalProperties: false, required: ['characterId'], properties: { characterId: { type: 'string', minLength: 1, maxLength: 40 } } } },
  }, async (req, reply) => {
    const { characterId } = req.body as { characterId: string };
    const pend = await pendingFrom(req);
    let ident: VwrpIdentity;
    if (pend) {
      ident = await identityFor(db, pend.account_id, pend.username, pend.discord_id);
    } else {
      const user = await loadSession(db, req.cookies[cfg.cookieName]);
      if (!user) throw Errors.unauthorized();
      const sent = req.headers['x-csrf-token'];
      if (typeof sent !== 'string' || !safeEqual(sent, csrfFor(cfg, user.tokenHash))) throw Errors.forbidden();
      const row = await db.get<{ discord_id: string | null }>('SELECT discord_id FROM users WHERE id = ?', [user.id]);
      ident = await identityFor(db, user.accountId, user.username, row?.discord_id ?? null);
    }
    if (!ident.characters.some((c) => c.id === characterId)) throw Errors.badRequest('personaje_invalido', 'Ese personaje no es de tu cuenta.');
    const out = await finishLogin(req, reply, ident, characterId);
    if (pend) {
      await db.run('DELETE FROM pending_logins WHERE token_hash = ?', [sha256hex(req.cookies[PICK_COOKIE]!)]);
      reply.clearCookie(PICK_COOKIE, { path: AUTH_PATH });
    }
    return out;
  });

  app.post('/api/auth/logout', { schema: { body: { type: 'object', additionalProperties: false, properties: {} } } }, async (req, reply) => {
    const token = req.cookies[cfg.cookieName];
    if (token) {
      const user = await loadSession(db, token);
      const sent = req.headers['x-csrf-token'];
      if (user && (typeof sent !== 'string' || !safeEqual(sent, csrfFor(cfg, user.tokenHash)))) throw Errors.forbidden();
      await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256hex(token)]);
    }
    clearSessionCookie(reply, cfg);
    return { ok: true };
  });
}
