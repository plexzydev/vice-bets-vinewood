import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SqlDriver } from '../db/driver.js';
import { hmac, randomToken, safeEqual, sha256hex } from './tokens.js';
import { Errors } from '../errors.js';
import { clock } from '../clock.js';
import type { Config } from '../config.js';

export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000; // 12 h
export const SESSION_IDLE_MS = 60 * 60 * 1000; // 1 h sin uso

export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  role: 'player' | 'admin';
  accountId: string;
  characterId: string;
  tokenHash: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser;
  }
}

export async function createSession(db: SqlDriver, userId: number, ip: string | null, ua: string): Promise<string> {
  const token = randomToken(32);
  const now = clock.now();
  await db.run('INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    sha256hex(token), userId, now, now, now + SESSION_ABSOLUTE_MS, ip, ua.slice(0, 200),
  ]);
  // Limpieza de sesiones vencidas de este usuario y como mucho 3 abiertas a la vez (las más viejas se cierran)
  await db.run('DELETE FROM sessions WHERE user_id = ? AND (expires_at < ? OR last_seen < ?)', [userId, now, now - SESSION_IDLE_MS]);
  await db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 3)', [userId, userId]);
  return token;
}

export async function loadSession(db: SqlDriver, token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length > 100) return null;
  const hash = sha256hex(token);
  const now = clock.now();
  const r = await db.get<{ user_id: number; last_seen: number; expires_at: number; username: string; display_name: string; role: 'player' | 'admin'; disabled: number; account_id: string; character_id: string }>(
    `SELECT s.user_id, s.last_seen, s.expires_at, u.username, u.display_name, u.role, u.account_id, u.character_id,
            (SELECT MAX(x.disabled) FROM users x WHERE x.account_id = u.account_id) AS disabled
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    [hash],
  );
  if (!r) return null;
  if (r.expires_at < now || r.last_seen < now - SESSION_IDLE_MS || r.disabled) {
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [hash]);
    return null;
  }
  if (now - r.last_seen > 60_000) await db.run('UPDATE sessions SET last_seen = ? WHERE token_hash = ?', [now, hash]);
  return { id: r.user_id, username: r.username, displayName: r.display_name, role: r.role, accountId: r.account_id, characterId: r.character_id, tokenHash: hash };
}

export function csrfFor(cfg: Config, tokenHash: string): string {
  return hmac(cfg.sessionSecret, `csrf:${tokenHash}`);
}

export function setSessionCookie(reply: FastifyReply, cfg: Config, token: string) {
  reply.setCookie(cfg.cookieName, token, {
    httpOnly: true,
    secure: cfg.cookieSecure,
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_ABSOLUTE_MS / 1000,
  });
}

export function clearSessionCookie(reply: FastifyReply, cfg: Config) {
  reply.clearCookie(cfg.cookieName, { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'strict', path: '/' });
}

export interface GuardOptions { csrf?: boolean; admin?: boolean }

/** preHandler: exige sesión, y para pedidos que cambian algo, el token CSRF ligado a esa sesión. */
export function guard(db: SqlDriver, cfg: Config, opts: GuardOptions = {}) {
  return async (req: FastifyRequest) => {
    const user = await loadSession(db, req.cookies[cfg.cookieName]);
    if (!user) throw Errors.unauthorized();
    if (opts.csrf !== false && req.method !== 'GET' && req.method !== 'HEAD') {
      const sent = req.headers['x-csrf-token'];
      if (typeof sent !== 'string' || !safeEqual(sent, csrfFor(cfg, user.tokenHash))) throw Errors.forbidden('Token de seguridad inválido. Recargá la página.');
    }
    if (opts.admin && user.role !== 'admin') throw Errors.forbidden();
    req.user = user;
  };
}
