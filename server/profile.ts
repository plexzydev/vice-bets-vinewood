import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import type { SqlDriver } from './db/driver.js';
import type { AppCtx } from './context.js';
import { clock } from './clock.js';
import { Errors } from './errors.js';
import { GAMES, isGameId, isRetired } from '../shared/catalog.js';
import {
  ACCENTS, BIO_MAX, DEFAULT_LOOK, EMBLEMS, FAVORITES_MAX, FRAMES, GRADIENT_LEVEL, STATUS_MAX, STATUS_TTL, TAG_MAX, VIP_LEVELS, VIP_MAX,
  PROFILE_RULES_VERSION, cleanBio, cleanStatus, cleanTag, cosmeticLevel, effectiveLevel, levelFromWagered, vipName, type VipGrant, type VipPrice,
} from '../shared/profile.js';
import { allSettings, audit } from './settings.js';
import { debit, getBalance, depositedLeft } from './wallet.js';
import { emitBot } from './botEvents.js';

interface ProfileRow {
  tag: string | null; bio: string | null; accent: string; accent2: string | null; emblem: string; frame: string; hide_name: number;
  avatar_id: string | null; banner_id: string | null; status: string | null; status_until: number | null; favorites: string | null;
}
const EMPTY: ProfileRow = {
  tag: null, bio: null, ...DEFAULT_LOOK, accent2: null, hide_name: 0, avatar_id: null, banner_id: null, status: null, status_until: null, favorites: null,
};

/** Total apostado (apuestas cerradas) con ese personaje: es lo que sube el nivel VIP. */
export async function wageredOf(db: SqlDriver, userId: number): Promise<number> {
  return (await db.get<{ w: number }>("SELECT COALESCE(SUM(amount), 0) AS w FROM bets WHERE user_id = ? AND status = 'settled'", [userId]))?.w ?? 0;
}

export async function grantOf(db: SqlDriver, userId: number): Promise<(VipGrant & { note: string | null }) | null> {
  const g = await db.get<{ level: number; expires_at: number; note: string | null }>('SELECT level, expires_at, note FROM vip_grants WHERE user_id = ?', [userId]);
  return g ? { level: g.level, expiresAt: g.expires_at, note: g.note } : null;
}

export async function vipLevelOf(db: SqlDriver, userId: number): Promise<number> {
  return effectiveLevel(await wageredOf(db, userId), await grantOf(db, userId), clock.now());
}

async function rowOf(db: SqlDriver, userId: number): Promise<ProfileRow> {
  return (await db.get<ProfileRow>(
    'SELECT tag, bio, accent, accent2, emblem, frame, hide_name, avatar_id, banner_id, status, status_until, favorites FROM profiles WHERE user_id = ?',
    [userId],
  )) ?? { ...EMPTY };
}

const mediaUrl = (id: string | null) => (id ? `/api/media/${id}` : null);
const favList = (raw: string | null): string[] => {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && isGameId(x)).slice(0, FAVORITES_MAX) : [];
  } catch {
    return [];
  }
};

/** Vista del perfil para mostrar (sesión y vista previa). Lo que el nivel ya no permite se muestra con lo de base. */
export async function profileSummary(db: SqlDriver, userId: number) {
  const p = await rowOf(db, userId);
  const level = await vipLevelOf(db, userId);
  const ok = (kind: 'accent' | 'emblem' | 'frame', id: string, def: string) => ((cosmeticLevel(kind, id) ?? 99) <= level ? id : def);
  const accent2 = p.accent2 && level >= GRADIENT_LEVEL && (cosmeticLevel('accent', p.accent2) ?? 99) <= level ? p.accent2 : null;
  const now = clock.now();
  return {
    tag: p.tag,
    accent: ok('accent', p.accent, DEFAULT_LOOK.accent),
    accent2,
    emblem: ok('emblem', p.emblem, DEFAULT_LOOK.emblem),
    frame: ok('frame', p.frame, DEFAULT_LOOK.frame),
    avatarUrl: mediaUrl(p.avatar_id),
    bannerUrl: mediaUrl(p.banner_id),
    status: p.status && (!p.status_until || p.status_until > now) ? p.status : null,
    vip: level,
  };
}

/** ¿Aceptó la versión vigente de las normas del perfil? */
export async function rulesAccepted(db: SqlDriver, userId: number): Promise<boolean> {
  const r = await db.get<{ rules_version: number }>('SELECT rules_version FROM profiles WHERE user_id = ?', [userId]);
  return (r?.rules_version ?? 0) >= PROFILE_RULES_VERSION;
}
const needRules = () => Errors.forbidden('Para escribir textos o subir imágenes tenés que aceptar las normas del perfil.');

async function isPrivate(db: SqlDriver, userId: number): Promise<boolean> {
  return ((await db.get<{ private: number }>('SELECT private FROM profiles WHERE user_id = ?', [userId]))?.private ?? 0) === 1;
}

/** Usuarios con perfil privado (no se enlazan ni aparecen en Jugadores). */
export async function privateUsers(db: SqlDriver, ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const rows = await db.all<{ user_id: number }>(`SELECT user_id FROM profiles WHERE private = 1 AND user_id IN (${ids.map(() => '?').join(',')})`, ids);
  return new Set(rows.map((r) => r.user_id));
}

/** ¿Se oculta el nombre en "Apuestas en vivo"? */
export async function hiddenUsers(db: SqlDriver, ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const rows = await db.all<{ user_id: number }>(`SELECT user_id FROM profiles WHERE hide_name = 1 AND user_id IN (${ids.map(() => '?').join(',')})`, ids);
  return new Set(rows.map((r) => r.user_id));
}

async function saveRow(db: SqlDriver, userId: number, r: ProfileRow) {
  await db.run(
    `INSERT INTO profiles (user_id, tag, bio, accent, accent2, emblem, frame, hide_name, avatar_id, banner_id, status, status_until, favorites, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET tag = excluded.tag, bio = excluded.bio, accent = excluded.accent, accent2 = excluded.accent2,
       emblem = excluded.emblem, frame = excluded.frame, hide_name = excluded.hide_name, avatar_id = excluded.avatar_id, banner_id = excluded.banner_id,
       status = excluded.status, status_until = excluded.status_until, favorites = excluded.favorites, updated_at = excluded.updated_at`,
    [userId, r.tag, r.bio, r.accent, r.accent2, r.emblem, r.frame, r.hide_name, r.avatar_id, r.banner_id, r.status, r.status_until, r.favorites, clock.now()],
  );
}

// ---- Imágenes: se re-codifican siempre (WebP, sin metadatos como la ubicación GPS) y se recortan al tamaño justo ----
const MEDIA = {
  avatar: { w: 256, h: 256, maxBytes: 4 * 1024 * 1024, fit: 'cover' },
  banner: { w: 1200, h: 400, maxBytes: 6 * 1024 * 1024, fit: 'cover' },
  // Patrocinios: el logo entra entero (sin recortar, con fondo transparente)
  logo: { w: 512, h: 512, maxBytes: 6 * 1024 * 1024, fit: 'inside' },
  // Galería y secciones: la foto entra entera (vertical u horizontal), sin recortar
  sponsor: { w: 1600, h: 1600, maxBytes: 8 * 1024 * 1024, fit: 'inside' },
} as const;
type MediaKind = 'avatar' | 'banner';
export type ImageKind = keyof typeof MEDIA;
export const IMAGE_MAX_BYTES = MEDIA.sponsor.maxBytes;
const isMediaKind = (k: string): k is MediaKind => k === 'avatar' || k === 'banner';

/**
 * Firma real del archivo (los primeros bytes). Se revisa ANTES de abrirlo con sharp: así un SVG, HEIF, TIFF
 * u otro formato disfrazado de PNG nunca llega a los decodificadores menos seguros de libvips.
 */
export function sniffImage(b: Buffer): 'jpeg' | 'png' | 'gif' | 'webp' | null {
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  const head = b.subarray(0, 6).toString('latin1');
  if (head === 'GIF87a' || head === 'GIF89a') return 'gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

export async function processImage(input: Buffer, kind: ImageKind): Promise<{ data: Buffer; width: number; height: number }> {
  const spec = MEDIA[kind];
  const sniffed = sniffImage(input);
  if (!sniffed) throw Errors.badRequest('imagen_invalida', 'Usá una imagen JPG, PNG, WebP o GIF.');
  let meta: Metadata;
  try {
    // limitInputPixels evita imágenes gigantes armadas para trabar el servidor; animated: false toma solo el primer cuadro
    meta = await sharp(input, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }).metadata();
  } catch {
    throw Errors.badRequest('imagen_invalida', 'No se pudo leer la imagen. Usá JPG, PNG, WebP o GIF.');
  }
  if (!meta.format || meta.format !== sniffed) throw Errors.badRequest('imagen_invalida', 'Usá una imagen JPG, PNG, WebP o GIF.');
  if (!meta.width || !meta.height || meta.width < 64 || meta.height < 64) throw Errors.badRequest('imagen_chica', 'La imagen es muy chica (mínimo 64 × 64).');
  try {
    const { data, info } = await sharp(input, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' })
      .rotate() // respeta la orientación de la foto del celular antes de borrar los metadatos
      .resize(spec.w, spec.h, spec.fit === 'cover' ? { fit: 'cover', position: 'attention' } : { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: spec.fit === 'cover' ? 82 : 90, alphaQuality: 100 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw Errors.badRequest('imagen_invalida', 'No se pudo procesar la imagen.');
  }
}

export async function getPrices(db: SqlDriver): Promise<VipPrice[]> {
  return db.all<VipPrice>('SELECT level, price, days FROM vip_prices ORDER BY level');
}

export function registerProfile(app: FastifyInstance, ctx: AppCtx) {
  const { db } = ctx;
  const limit = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } });

  app.get('/api/profile', { preValidation: ctx.authRead }, async (req) => {
    const u = req.user!;
    const p = await rowOf(db, u.id);
    const wagered = await wageredOf(db, u.id);
    const grant = await grantOf(db, u.id);
    const now = clock.now();
    const level = effectiveLevel(wagered, grant, now);
    const played = levelFromWagered(wagered);
    const st = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM bets WHERE user_id = ? AND status = 'settled'", [u.id]);
    const fav = await db.get<{ game: string }>("SELECT game FROM bets WHERE user_id = ? AND status = 'settled' GROUP BY game ORDER BY COUNT(*) DESC LIMIT 1", [u.id]);
    const since = await db.get<{ created_at: number }>('SELECT created_at FROM users WHERE id = ?', [u.id]);
    const settings = await allSettings(db);
    const view = await profileSummary(db, u.id);
    return {
      profile: {
        ...view, bio: p.bio, hideName: p.hide_name === 1, favorites: favList(p.favorites),
        private: await isPrivate(db, u.id),
        statusRaw: p.status, statusUntil: p.status_until,
      },
      rulesAccepted: await rulesAccepted(db, u.id),
      rulesVersion: PROFILE_RULES_VERSION,
      vip: {
        level, fromPlay: played, wagered,
        next: played < VIP_MAX ? VIP_LEVELS[played + 1] : null,
        grant: grant && grant.expiresAt > now ? { level: grant.level, expiresAt: grant.expiresAt } : null,
      },
      stats: {
        // Sin cuánto ganó o perdió: el sitio no muestra esas estadísticas
        bets: st?.n ?? 0,
        favorite: fav ? (GAMES.find((g) => g.id === fav.game)?.name ?? null) : null,
        memberSince: since?.created_at ?? null,
      },
      vipGames: settings.filter((s) => s.minVip > 0 && !isRetired(s.game)).map((s) => ({ id: s.game, name: GAMES.find((g) => g.id === s.game)!.name, minVip: s.minVip })),
    };
  });

  const id = { type: 'string', maxLength: 20 };
  app.patch('/api/profile', {
    preValidation: ctx.auth,
    config: limit(20),
    schema: {
      body: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: {
          tag: { type: 'string', maxLength: TAG_MAX * 2 },
          bio: { type: 'string', maxLength: BIO_MAX * 2 },
          status: { type: 'string', maxLength: STATUS_MAX * 2 },
          statusTtl: { type: 'integer', enum: STATUS_TTL.map((t) => t.ms) },
          accent: id, emblem: id, frame: id,
          accent2: { anyOf: [id, { type: 'null' }] },
          favorites: { type: 'array', maxItems: FAVORITES_MAX, uniqueItems: true, items: id },
          hideName: { type: 'boolean' },
          private: { type: 'boolean' },
        },
      },
    },
  }, async (req) => {
    const u = req.user!;
    const body = req.body as Partial<{ tag: string; bio: string; status: string; statusTtl: number; accent: string; accent2: string | null; emblem: string; frame: string; favorites: string[]; hideName: boolean; private: boolean }>;
    const next = await rowOf(db, u.id);
    const level = await vipLevelOf(db, u.id);
    // Escribir textos exige haber aceptado las normas (borrarlos no).
    const writesText = [body.tag, body.bio, body.status].some((v) => typeof v === 'string' && v.trim() !== '');
    if (writesText && !(await rulesAccepted(db, u.id))) throw needRules();
    if (body.tag !== undefined) {
      const t = cleanTag(body.tag, u.role === 'admin');
      if (!t.ok) throw Errors.badRequest('tag_invalido', t.error);
      next.tag = t.tag;
    }
    if (body.bio !== undefined) {
      const b = cleanBio(body.bio);
      if (!b.ok) throw Errors.badRequest('presentacion_invalida', b.error);
      next.bio = b.bio;
    }
    if (body.status !== undefined) {
      const s = cleanStatus(body.status);
      if (!s.ok) throw Errors.badRequest('estado_invalido', s.error);
      next.status = s.status;
      const ttl = body.statusTtl ?? 0;
      next.status_until = s.status && ttl > 0 ? clock.now() + ttl : null;
    }
    for (const kind of ['accent', 'emblem', 'frame'] as const) {
      const v = body[kind];
      if (v === undefined) continue;
      const need = cosmeticLevel(kind, v);
      if (need === null) throw Errors.badRequest('opcion_invalida', 'Esa opción no existe.');
      if (need > level) throw Errors.forbidden(`Esa opción se desbloquea en el nivel ${vipName(need)}.`);
      next[kind] = v;
    }
    if (body.accent2 !== undefined) {
      if (body.accent2 === null) next.accent2 = null;
      else {
        if (level < GRADIENT_LEVEL) throw Errors.forbidden(`El degradado se desbloquea en el nivel ${vipName(GRADIENT_LEVEL)}.`);
        const need = cosmeticLevel('accent', body.accent2);
        if (need === null) throw Errors.badRequest('opcion_invalida', 'Esa opción no existe.');
        if (need > level) throw Errors.forbidden(`Ese color se desbloquea en el nivel ${vipName(need)}.`);
        next.accent2 = body.accent2;
      }
    }
    if (body.favorites !== undefined) {
      if (!body.favorites.every((g) => isGameId(g))) throw Errors.badRequest('opcion_invalida', 'Ese juego no existe.');
      next.favorites = JSON.stringify(body.favorites);
    }
    if (body.hideName !== undefined) next.hide_name = body.hideName ? 1 : 0;
    await saveRow(db, u.id, next);
    if (body.private !== undefined) await db.run('UPDATE profiles SET private = ? WHERE user_id = ?', [body.private ? 1 : 0, u.id]);
    return { profile: await profileSummary(db, u.id) };
  });

  // Subir foto o portada: el cuerpo es la imagen tal cual (no JSON). Se re-codifica siempre.
  app.addContentTypeParser(['image/jpeg', 'image/png', 'image/webp', 'image/gif'], { parseAs: 'buffer', bodyLimit: IMAGE_MAX_BYTES }, (_req, body, done) => done(null, body));
  app.post('/api/profile/media/:kind', {
    preValidation: ctx.auth,
    bodyLimit: MEDIA.banner.maxBytes,
    config: limit(10),
    schema: { params: { type: 'object', required: ['kind'], properties: { kind: { type: 'string', enum: ['avatar', 'banner'] } } } },
  }, async (req) => {
    const kind = (req.params as { kind: string }).kind;
    if (!isMediaKind(kind)) throw Errors.notFound();
    if (!(await rulesAccepted(db, req.user!.id))) throw needRules();
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw Errors.badRequest('imagen_invalida', 'Mandá una imagen JPG, PNG, WebP o GIF.');
    if (body.length > MEDIA[kind].maxBytes) throw Errors.badRequest('imagen_grande', `La imagen pesa demasiado (máximo ${MEDIA[kind].maxBytes / 1024 / 1024} MB).`);
    const img = await processImage(body, kind);
    const u = req.user!;
    const newId = randomBytes(16).toString('base64url');
    await db.transaction(async (tx) => {
      const p = await rowOf(tx, u.id);
      const old = kind === 'avatar' ? p.avatar_id : p.banner_id;
      await tx.run('INSERT INTO media (id, user_id, kind, mime, data, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [newId, u.id, kind, 'image/webp', img.data, img.width, img.height, clock.now()]);
      if (kind === 'avatar') p.avatar_id = newId; else p.banner_id = newId;
      await saveRow(tx, u.id, p);
      if (old) await tx.run('DELETE FROM media WHERE id = ? AND user_id = ?', [old, u.id]);
    });
    return { profile: await profileSummary(db, u.id) };
  });

  // Aceptar las normas del perfil (se guarda la versión y la fecha)
  app.post('/api/profile/rules', {
    preValidation: ctx.auth,
    config: limit(10),
    schema: { body: { type: 'object', additionalProperties: false, required: ['version'], properties: { version: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const { version } = req.body as { version: number };
    if (version !== PROFILE_RULES_VERSION) throw Errors.badRequest('normas_viejas', 'Las normas cambiaron. Recargá la página y leelas de nuevo.');
    const now = clock.now();
    await db.run(
      `INSERT INTO profiles (user_id, rules_version, rules_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET rules_version = excluded.rules_version, rules_at = excluded.rules_at`,
      [req.user!.id, version, now, now],
    );
    return { ok: true, rulesAccepted: true };
  });

  app.post('/api/profile/media/:kind/remove', {
    preValidation: ctx.auth,
    config: limit(20),
    schema: { params: { type: 'object', required: ['kind'], properties: { kind: { type: 'string', enum: ['avatar', 'banner'] } } } },
  }, async (req) => {
    const kind = (req.params as { kind: string }).kind as MediaKind;
    const u = req.user!;
    await removeMedia(db, u.id, kind);
    return { profile: await profileSummary(db, u.id) };
  });

  // Servir imágenes: id al azar (no se puede adivinar ni recorrer), siempre WebP re-codificado.
  app.get('/api/media/:id', {
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' } } } },
  }, async (req, reply) => {
    const m = await db.get<{ data: Uint8Array; mime: string }>('SELECT data, mime FROM media WHERE id = ?', [(req.params as { id: string }).id]);
    if (!m) throw Errors.notFound();
    reply.header('content-type', m.mime);
    reply.header('cache-control', 'public, max-age=86400, immutable');
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    reply.header('content-disposition', 'inline; filename="imagen.webp"');
    return reply.send(Buffer.from(m.data));
  });

  /** Opciones de apariencia y niveles (públicas). */
  // ---- Perfiles públicos: ver a los demás jugadores ----
  // Se muestra solo lo del perfil y números que no exponen el saldo (apuestas, aciertos, mejor premio).
  const isOwnerAcc = (acc: string) => ctx.cfg.ownerAccountIds.includes(acc);
  const PLAYERS_PAGE = 24;
  app.get('/api/players', {
    preValidation: ctx.authRead,
    config: limit(60),
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { q: { type: 'string', maxLength: 40 }, page: { type: 'integer', minimum: 1, maximum: 1000 } } } },
  }, async (req) => {
    const { q = '', page = 1 } = req.query as { q?: string; page?: number };
    const term = q.trim();
    const like = `%${term.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    const where = `u.character_id <> 'cuenta' AND u.disabled = 0 AND COALESCE(p.private, 0) = 0 AND (? = '' OR u.display_name LIKE ? ESCAPE '\\' OR p.tag LIKE ? ESCAPE '\\')`;
    const rows = await db.all<{ id: number; display_name: string; account_id: string; last: number | null }>(
      `SELECT u.id, u.display_name, u.account_id, (SELECT MAX(b.created_at) FROM bets b WHERE b.user_id = u.id) AS last
       FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE ${where}
       ORDER BY last IS NULL, last DESC, u.id DESC LIMIT ${PLAYERS_PAGE} OFFSET ?`,
      [term, like, like, (page - 1) * PLAYERS_PAGE],
    );
    const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE ${where}`, [term, like, like]))?.n ?? 0;
    const players = [];
    // Última actividad redondeada a 10 minutos: alcanza para "jugando ahora" sin permitir seguir a alguien al minuto
    const coarse = (t: number | null) => (t === null ? null : Math.floor(t / 600_000) * 600_000);
    for (const r of rows) players.push({ id: r.id, name: r.display_name, owner: isOwnerAcc(r.account_id), lastActive: coarse(r.last), profile: await profileSummary(db, r.id) });
    return { players, page, pageSize: PLAYERS_PAGE, total };
  });

  app.get('/api/players/:id', {
    preValidation: ctx.authRead,
    config: limit(60),
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const me = req.user!;
    const u = await db.get<{ id: number; display_name: string; account_id: string; character_id: string; disabled: number; created_at: number }>(
      'SELECT id, display_name, account_id, character_id, disabled, created_at FROM users WHERE id = ?', [id],
    );
    if (!u || u.character_id === 'cuenta' || u.disabled === 1) throw Errors.notFound();
    const self = u.id === me.id;
    // Perfil privado: para los demás responde igual que uno que no existe (no se puede sacar el nombre recorriendo ids)
    if (!self && (await isPrivate(db, u.id))) throw Errors.notFound();
    const p = await rowOf(db, u.id);
    const st = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM bets WHERE user_id = ? AND status = 'settled'", [u.id]);
    const fav = await db.get<{ game: string }>("SELECT game FROM bets WHERE user_id = ? AND status = 'settled' GROUP BY game ORDER BY COUNT(*) DESC LIMIT 1", [u.id]);
    return {
      player: {
        id: u.id, name: u.display_name, private: false, self, owner: isOwnerAcc(u.account_id), memberSince: u.created_at,
        profile: await profileSummary(db, u.id), bio: p.bio, favorites: favList(p.favorites),
        stats: { bets: st?.n ?? 0, favoriteGame: fav?.game ?? null },
      },
    };
  });

  app.get('/api/profile/options', async () => ({ levels: VIP_LEVELS, accents: ACCENTS, emblems: EMBLEMS, frames: FRAMES }));

  // ---- Tienda: pases VIP pagados con el saldo del casino ----
  app.get('/api/shop', { preValidation: ctx.authRead }, async (req) => {
    const u = req.user!;
    const wagered = await wageredOf(db, u.id);
    const grant = await grantOf(db, u.id);
    const now = clock.now();
    const settings = await allSettings(db);
    return {
      prices: await getPrices(db),
      vip: {
        level: effectiveLevel(wagered, grant, now), fromPlay: levelFromWagered(wagered), wagered,
        grant: grant && grant.expiresAt > now ? { level: grant.level, expiresAt: grant.expiresAt } : null,
      },
      balance: await getBalance(db, u.id),
      deposited: await depositedLeft(db, u.id),
      vipGames: settings.filter((s) => s.minVip > 0 && !isRetired(s.game)).map((s) => ({ id: s.game, name: GAMES.find((g) => g.id === s.game)!.name, minVip: s.minVip })),
    };
  });

  app.post('/api/shop/vip', {
    preValidation: ctx.auth,
    config: limit(10),
    schema: { body: { type: 'object', additionalProperties: false, required: ['level'], properties: { level: { type: 'integer', minimum: 1, maximum: VIP_MAX } } } },
  }, async (req) => {
    const u = req.user!;
    const { level } = req.body as { level: number };
    const out = await db.transaction(async (tx) => {
      const price = await tx.get<VipPrice>('SELECT level, price, days FROM vip_prices WHERE level = ?', [level]);
      if (!price) throw Errors.notFound();
      const now = clock.now();
      const played = levelFromWagered(await wageredOf(tx, u.id));
      if (played >= level) throw Errors.conflict('ya_tenes_nivel', `Ya sos ${vipName(played)} por lo que jugaste: no hace falta comprarlo.`);
      const g = await grantOf(tx, u.id);
      const active = g && g.expiresAt > now ? g : null;
      if (active && active.level > level) throw Errors.conflict('ya_tenes_mas', `Ya tenés un pase ${vipName(active.level)} vigente.`);
      // Mismo nivel vigente: se suman los días. Nivel más bajo vigente: se reemplaza por el nuevo.
      const expires = (active && active.level === level ? active.expiresAt : now) + price.days * 86_400_000;
      // Los pases se pagan solo con dinero depositado: ni ganancias ni bono.
      const deposited = await depositedLeft(tx, u.id);
      if (deposited < price.price) {
        throw Errors.conflict('deposito_insuficiente', `Los pases se pagan solo con dinero depositado. Te quedan $${deposited.toLocaleString('es-AR')} de lo que depositaste y el pase cuesta $${price.price.toLocaleString('es-AR')}.`);
      }
      const balance = await debit(tx, u.id, price.price, 'shop', `vip:${level}:${now}`);
      await tx.run(
        'INSERT INTO vip_grants (user_id, level, expires_at, granted_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET level = excluded.level, expires_at = excluded.expires_at, granted_by = excluded.granted_by, note = excluded.note, created_at = excluded.created_at',
        [u.id, level, expires, u.id, 'tienda', now],
      );
      await audit(tx, u.id, 'tienda.pase_vip', `user:${u.id}`, active, { level: vipName(level), price: price.price, days: price.days, expiresAt: expires });
      await emitBot(tx, 'vip_changed', u.id);
      return { balance, expiresAt: expires };
    });
    return { ...out, profile: await profileSummary(db, u.id) };
  });
}

export async function removeMedia(db: SqlDriver, userId: number, kind: MediaKind) {
  await db.transaction(async (tx) => {
    const p = await rowOf(tx, userId);
    const old = kind === 'avatar' ? p.avatar_id : p.banner_id;
    if (!old) return;
    if (kind === 'avatar') p.avatar_id = null; else p.banner_id = null;
    await saveRow(tx, userId, p);
    await tx.run('DELETE FROM media WHERE id = ?', [old]);
  });
}
