import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import type { AppCtx } from './context.js';
import type { SqlDriver } from './db/driver.js';
import { Errors } from './errors.js';
import { clock } from './clock.js';
import { audit } from './settings.js';
import { IMAGE_MAX_BYTES, processImage } from './profile.js';
import {
  SLUG_MAX, SLUG_RE, SPONSOR_BODY_MAX, SPONSOR_IMAGES_MAX, SPONSOR_LOCATION_MAX, SPONSOR_LINK_MAX, SPONSOR_LINK_TEXT_MAX, SPONSOR_NAME_MAX, SPONSOR_SECTIONS_MAX, SPONSOR_SECTION_BODY_MAX, SPONSOR_SECTION_TITLE_MAX, SPONSOR_TAGLINE_MAX, SPONSORS_MAX,
  cleanSponsorLink, cleanSponsorText, slugify, type SponsorAdmin, type SponsorPage, type SponsorSection, type SponsorSummary,
} from '../shared/sponsors.js';

interface Row { id: number; slug: string; name: string; tagline: string | null; body: string | null; location: string | null; link: string | null; link_text: string | null; logo_id: string | null; visible: number; position: number; updated_at: number }

const mediaUrl = (id: string | null) => (id ? `/api/sponsor-media/${id}` : null);
const MEDIA_ID = { type: 'string', pattern: '^[A-Za-z0-9_-]{22}$' } as const;
const idParam = { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } } as const;

async function imagesOf(db: SqlDriver, id: number): Promise<string[]> {
  return (await db.all<{ id: string }>("SELECT id FROM sponsor_media WHERE sponsor_id = ? AND kind = 'image' AND section_id IS NULL ORDER BY position, created_at", [id])).map((r) => r.id);
}
async function sectionsOf(db: SqlDriver, id: number): Promise<SponsorSection[]> {
  const rows = await db.all<{ id: number; title: string | null; body: string | null; image_id: string | null }>(
    'SELECT s.id, s.title, s.body, (SELECT m.id FROM sponsor_media m WHERE m.section_id = s.id ORDER BY m.created_at DESC LIMIT 1) AS image_id FROM sponsor_sections s WHERE s.sponsor_id = ? ORDER BY s.position, s.id',
    [id],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, imageUrl: mediaUrl(r.image_id) }));
}
const summary = (r: Row): SponsorSummary => ({ slug: r.slug, name: r.name, tagline: r.tagline, logoUrl: mediaUrl(r.logo_id) });
async function page(db: SqlDriver, r: Row): Promise<SponsorPage> {
  return { ...summary(r), body: r.body, location: r.location, link: r.link, linkText: r.link ? r.link_text : null, images: (await imagesOf(db, r.id)).map((id) => mediaUrl(id)!), sections: await sectionsOf(db, r.id) };
}
async function adminView(db: SqlDriver, r: Row): Promise<SponsorAdmin> {
  const ids = await imagesOf(db, r.id);
  return { ...summary(r), body: r.body, location: r.location, link: r.link, linkText: r.link_text, images: ids.map((id) => mediaUrl(id)!), sections: await sectionsOf(db, r.id), imageIds: ids, id: r.id, visible: r.visible === 1, position: r.position, updatedAt: r.updated_at };
}
async function rowById(db: SqlDriver, id: number): Promise<Row> {
  const r = await db.get<Row>('SELECT * FROM sponsors WHERE id = ?', [id]);
  if (!r) throw Errors.notFound();
  return r;
}

/** Valida los campos que manda el staff. Solo cambia lo que viene. */
function cleanFields(body: Partial<Record<'name' | 'slug' | 'tagline' | 'body' | 'location' | 'link' | 'linkText', unknown>>) {
  const out: Partial<Record<'name' | 'slug' | 'tagline' | 'body' | 'location' | 'link' | 'linkText', string | null>> = {};
  const take = (k: 'name' | 'tagline' | 'body' | 'location' | 'linkText', max: number, multi = false) => {
    if (body[k] === undefined) return;
    const r = cleanSponsorText(body[k], max, multi);
    if (!r.ok) throw Errors.badRequest('texto_invalido', `${{ name: 'Nombre', tagline: 'Bajada', body: 'Texto', location: 'Dónde encontrarlos', linkText: 'Descripción del link' }[k]}: ${r.error}`);
    out[k] = r.value;
  };
  take('name', SPONSOR_NAME_MAX);
  take('tagline', SPONSOR_TAGLINE_MAX);
  take('body', SPONSOR_BODY_MAX, true);
  take('location', SPONSOR_LOCATION_MAX);
  take('linkText', SPONSOR_LINK_TEXT_MAX);
  if (body.link !== undefined) {
    const r = cleanSponsorLink(body.link);
    if (!r.ok) throw Errors.badRequest('link_invalido', `Link: ${r.error}`);
    out.link = r.value;
  }
  if (out.name === null) throw Errors.badRequest('falta_nombre', 'El patrocinio necesita un nombre.');
  if (body.slug !== undefined) {
    const s = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!SLUG_RE.test(s) || s.length > SLUG_MAX) throw Errors.badRequest('direccion_invalida', 'La dirección solo puede tener letras minúsculas sin tilde, números y guiones.');
    out.slug = s;
  }
  return out;
}

async function uniqueSlug(db: SqlDriver, base: string, exceptId = 0): Promise<string> {
  const root = base || 'patrocinio';
  for (let i = 1; i < 100; i++) {
    const s = i === 1 ? root : `${root.slice(0, SLUG_MAX - 3)}-${i}`;
    if (!(await db.get('SELECT 1 FROM sponsors WHERE slug = ? AND id <> ?', [s, exceptId]))) return s;
  }
  throw Errors.conflict('direccion_ocupada', 'Esa dirección ya está en uso.');
}

/** Patrocinios: la parte pública (lista, página y fotos) y la de Administración. */
export function registerSponsors(app: FastifyInstance, ctx: AppCtx) {
  const { db } = ctx;

  // ---------- Público ----------
  app.get('/api/sponsors', async () => {
    const rows = await db.all<Row>('SELECT * FROM sponsors WHERE visible = 1 ORDER BY position, id');
    return { sponsors: rows.map(summary) };
  });

  app.get('/api/sponsors/:slug', {
    schema: { params: { type: 'object', required: ['slug'], properties: { slug: { type: 'string', maxLength: SLUG_MAX, pattern: '^[a-z0-9-]+$' } } } },
  }, async (req) => {
    const r = await db.get<Row>('SELECT * FROM sponsors WHERE slug = ? AND visible = 1', [(req.params as { slug: string }).slug]);
    if (!r) throw Errors.notFound();
    return { sponsor: await page(db, r) };
  });

  // Las fotos se sirven re-codificadas (WebP) y con id al azar, igual que las de perfil
  app.get('/api/sponsor-media/:id', { schema: { params: { type: 'object', required: ['id'], properties: { id: MEDIA_ID } } } }, async (req, reply) => {
    const m = await db.get<{ data: Uint8Array; mime: string }>('SELECT data, mime FROM sponsor_media WHERE id = ?', [(req.params as { id: string }).id]);
    if (!m) throw Errors.notFound();
    reply.header('content-type', m.mime);
    reply.header('cache-control', 'public, max-age=86400, immutable');
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    reply.header('content-disposition', 'inline; filename="imagen.webp"');
    return reply.send(Buffer.from(m.data));
  });

  // ---------- Administración (todo queda auditado) ----------
  const admin = { preValidation: ctx.admin };
  const textProps = {
    name: { type: 'string', maxLength: SPONSOR_NAME_MAX * 2 },
    slug: { type: 'string', maxLength: SLUG_MAX * 2 },
    tagline: { type: ['string', 'null'], maxLength: SPONSOR_TAGLINE_MAX * 2 },
    body: { type: ['string', 'null'], maxLength: SPONSOR_BODY_MAX * 2 },
    location: { type: ['string', 'null'], maxLength: SPONSOR_LOCATION_MAX * 2 },
    link: { type: ['string', 'null'], maxLength: SPONSOR_LINK_MAX * 2 },
    linkText: { type: ['string', 'null'], maxLength: SPONSOR_LINK_TEXT_MAX * 2 },
    visible: { type: 'boolean' },
  };

  app.get('/api/admin/sponsors', admin, async () => {
    const rows = await db.all<Row>('SELECT * FROM sponsors ORDER BY position, id');
    return { sponsors: await Promise.all(rows.map((r) => adminView(db, r))) };
  });

  app.post('/api/admin/sponsors', {
    ...admin,
    schema: { body: { type: 'object', additionalProperties: false, required: ['name'], properties: textProps } },
  }, async (req) => {
    const body = req.body as Record<string, unknown>;
    const f = cleanFields(body);
    if (!f.name) throw Errors.badRequest('falta_nombre', 'El patrocinio necesita un nombre.');
    return db.transaction(async (tx) => {
      const n = (await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM sponsors'))!.n;
      if (n >= SPONSORS_MAX) throw Errors.conflict('demasiados', `Hay un máximo de ${SPONSORS_MAX} patrocinios.`);
      const slug = await uniqueSlug(tx, f.slug ?? slugify(f.name!));
      const pos = (await tx.get<{ p: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM sponsors'))!.p;
      const now = clock.now();
      const ins = await tx.run(
        'INSERT INTO sponsors (slug, name, tagline, body, location, link, link_text, visible, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [slug, f.name!, f.tagline ?? null, f.body ?? null, f.location ?? null, f.link ?? null, f.linkText ?? null, body.visible === true ? 1 : 0, pos, now, now],
      );
      const r = await rowById(tx, ins.lastId);
      await audit(tx, req.user!.id, 'patrocinio.crear', `sponsor:${r.id}`, null, { slug, name: f.name }, req.ip);
      return { sponsor: await adminView(tx, r) };
    });
  });

  app.post('/api/admin/sponsors/:id', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, properties: textProps } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const body = req.body as Record<string, unknown>;
    const f = cleanFields(body);
    return db.transaction(async (tx) => {
      const before = await rowById(tx, id);
      const slug = f.slug !== undefined ? await uniqueSlug(tx, f.slug!, id) : before.slug;
      if (f.slug !== undefined && slug !== f.slug) throw Errors.conflict('direccion_ocupada', 'Esa dirección ya la usa otro patrocinio.');
      const next = {
        slug,
        name: f.name ?? before.name,
        tagline: f.tagline !== undefined ? f.tagline : before.tagline,
        body: f.body !== undefined ? f.body : before.body,
        location: f.location !== undefined ? f.location : before.location,
        link: f.link !== undefined ? f.link : before.link,
        link_text: f.linkText !== undefined ? f.linkText : before.link_text,
        visible: body.visible === undefined ? before.visible : body.visible ? 1 : 0,
      };
      await tx.run('UPDATE sponsors SET slug = ?, name = ?, tagline = ?, body = ?, location = ?, link = ?, link_text = ?, visible = ?, updated_at = ? WHERE id = ?',
        [next.slug, next.name, next.tagline, next.body, next.location, next.link, next.link_text, next.visible, clock.now(), id]);
      const { body: _b, ...auditBefore } = before;
      await audit(tx, req.user!.id, 'patrocinio.editar', `sponsor:${id}`, { slug: auditBefore.slug, name: auditBefore.name, visible: auditBefore.visible === 1, link: auditBefore.link }, { slug: next.slug, name: next.name, visible: next.visible === 1, link: next.link, textoCambiado: f.body !== undefined }, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/delete', { ...admin, schema: { params: idParam } }, async (req) => {
    const id = (req.params as { id: number }).id;
    await db.transaction(async (tx) => {
      const r = await rowById(tx, id);
      await tx.run('DELETE FROM sponsor_media WHERE sponsor_id = ?', [id]);
      await tx.run('DELETE FROM sponsor_sections WHERE sponsor_id = ?', [id]);
      await tx.run('DELETE FROM sponsors WHERE id = ?', [id]);
      await audit(tx, req.user!.id, 'patrocinio.borrar', `sponsor:${id}`, { slug: r.slug, name: r.name }, null, req.ip);
    });
    return { ok: true };
  });

  // Orden de la lista: se manda la lista completa de ids en el orden nuevo
  app.post('/api/admin/sponsors/order', {
    ...admin,
    schema: { body: { type: 'object', additionalProperties: false, required: ['ids'], properties: { ids: { type: 'array', maxItems: SPONSORS_MAX, uniqueItems: true, items: { type: 'integer', minimum: 1 } } } } },
  }, async (req) => {
    const { ids } = req.body as { ids: number[] };
    await db.transaction(async (tx) => {
      const all = (await tx.all<{ id: number }>('SELECT id FROM sponsors')).map((r) => r.id).sort((a, b) => a - b);
      if (all.length !== ids.length || [...ids].sort((a, b) => a - b).some((x, i) => x !== all[i])) throw Errors.badRequest('orden_invalido', 'La lista cambió: recargá la página.');
      for (let i = 0; i < ids.length; i++) await tx.run('UPDATE sponsors SET position = ? WHERE id = ?', [i + 1, ids[i]]);
      await audit(tx, req.user!.id, 'patrocinio.ordenar', 'sponsors', null, { ids }, req.ip);
    });
    return { ok: true };
  });

  // Logo e imágenes: el cuerpo es la imagen tal cual (no JSON). Se revisa la firma y se re-codifica siempre.
  const imageRoute = { ...admin, bodyLimit: IMAGE_MAX_BYTES, config: { rateLimit: { max: 30, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } }, schema: { params: idParam } };
  const imageBody = (b: unknown): Buffer => {
    if (!Buffer.isBuffer(b) || b.length === 0) throw Errors.badRequest('imagen_invalida', 'Mandá una imagen JPG, PNG, WebP o GIF.');
    return b;
  };

  app.post('/api/admin/sponsors/:id/logo', imageRoute, async (req) => {
    const id = (req.params as { id: number }).id;
    await rowById(db, id);
    const img = await processImage(imageBody(req.body), 'logo');
    const mid = randomBytes(16).toString('base64url');
    return db.transaction(async (tx) => {
      const r = await rowById(tx, id);
      await tx.run("INSERT INTO sponsor_media (id, sponsor_id, kind, position, mime, data, width, height, created_at) VALUES (?, ?, 'logo', 0, 'image/webp', ?, ?, ?, ?)", [mid, id, img.data, img.width, img.height, clock.now()]);
      await tx.run('UPDATE sponsors SET logo_id = ?, updated_at = ? WHERE id = ?', [mid, clock.now(), id]);
      if (r.logo_id) await tx.run('DELETE FROM sponsor_media WHERE id = ? AND sponsor_id = ?', [r.logo_id, id]);
      await audit(tx, req.user!.id, 'patrocinio.logo', `sponsor:${id}`, null, { logo: mid }, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/logo/remove', { ...admin, schema: { params: idParam } }, async (req) => {
    const id = (req.params as { id: number }).id;
    return db.transaction(async (tx) => {
      const r = await rowById(tx, id);
      if (r.logo_id) await tx.run('DELETE FROM sponsor_media WHERE id = ? AND sponsor_id = ?', [r.logo_id, id]);
      await tx.run('UPDATE sponsors SET logo_id = NULL, updated_at = ? WHERE id = ?', [clock.now(), id]);
      await audit(tx, req.user!.id, 'patrocinio.quitar_logo', `sponsor:${id}`, null, null, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/images', imageRoute, async (req) => {
    const id = (req.params as { id: number }).id;
    await rowById(db, id);
    const img = await processImage(imageBody(req.body), 'sponsor');
    const mid = randomBytes(16).toString('base64url');
    return db.transaction(async (tx) => {
      await rowById(tx, id);
      const n = (await tx.get<{ n: number; p: number }>("SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) AS p FROM sponsor_media WHERE sponsor_id = ? AND kind = 'image' AND section_id IS NULL", [id]))!;
      if (n.n >= SPONSOR_IMAGES_MAX) throw Errors.conflict('demasiadas_imagenes', `Cada patrocinio puede tener hasta ${SPONSOR_IMAGES_MAX} imágenes.`);
      const p = (await tx.get<{ p: number }>("SELECT COALESCE(MAX(position), 0) + 1 AS p FROM sponsor_media WHERE sponsor_id = ? AND kind = 'image' AND section_id IS NULL", [id]))!.p;
      await tx.run("INSERT INTO sponsor_media (id, sponsor_id, kind, position, mime, data, width, height, created_at) VALUES (?, ?, 'image', ?, 'image/webp', ?, ?, ?, ?)", [mid, id, p, img.data, img.width, img.height, clock.now()]);
      await tx.run('UPDATE sponsors SET updated_at = ? WHERE id = ?', [clock.now(), id]);
      await audit(tx, req.user!.id, 'patrocinio.agregar_imagen', `sponsor:${id}`, null, { image: mid }, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/images/remove', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['image'], properties: { image: MEDIA_ID } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { image } = req.body as { image: string };
    return db.transaction(async (tx) => {
      const del = await tx.run("DELETE FROM sponsor_media WHERE id = ? AND sponsor_id = ? AND kind = 'image' AND section_id IS NULL", [image, id]);
      if (!del.changes) throw Errors.notFound();
      await audit(tx, req.user!.id, 'patrocinio.quitar_imagen', `sponsor:${id}`, { image }, null, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/images/order', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['ids'], properties: { ids: { type: 'array', maxItems: SPONSOR_IMAGES_MAX, uniqueItems: true, items: MEDIA_ID } } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { ids } = req.body as { ids: string[] };
    return db.transaction(async (tx) => {
      const have = (await imagesOf(tx, id)).sort();
      if (have.length !== ids.length || [...ids].sort().some((x, i) => x !== have[i])) throw Errors.badRequest('orden_invalido', 'Las imágenes cambiaron: recargá la página.');
      for (let i = 0; i < ids.length; i++) await tx.run('UPDATE sponsor_media SET position = ? WHERE id = ? AND sponsor_id = ?', [i + 1, ids[i], id]);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  // ---------- Secciones de la página ----------
  const secParam = { type: 'object', required: ['id', 'sid'], properties: { id: { type: 'integer', minimum: 1 }, sid: { type: 'integer', minimum: 1 } } } as const;
  const secProps = {
    title: { type: ['string', 'null'], maxLength: SPONSOR_SECTION_TITLE_MAX * 2 },
    body: { type: ['string', 'null'], maxLength: SPONSOR_SECTION_BODY_MAX * 2 },
  };
  function cleanSection(b: { title?: unknown; body?: unknown }) {
    const out: { title?: string | null; body?: string | null } = {};
    if (b.title !== undefined) {
      const r = cleanSponsorText(b.title, SPONSOR_SECTION_TITLE_MAX);
      if (!r.ok) throw Errors.badRequest('texto_invalido', `Título de la sección: ${r.error}`);
      out.title = r.value;
    }
    if (b.body !== undefined) {
      const r = cleanSponsorText(b.body, SPONSOR_SECTION_BODY_MAX, true);
      if (!r.ok) throw Errors.badRequest('texto_invalido', `Texto de la sección: ${r.error}`);
      out.body = r.value;
    }
    return out;
  }
  async function sectionOf(tx: SqlDriver, id: number, sid: number) {
    const r = await tx.get<{ id: number }>('SELECT id FROM sponsor_sections WHERE id = ? AND sponsor_id = ?', [sid, id]);
    if (!r) throw Errors.notFound();
  }
  const touch = (tx: SqlDriver, id: number) => tx.run('UPDATE sponsors SET updated_at = ? WHERE id = ?', [clock.now(), id]);

  app.post('/api/admin/sponsors/:id/sections', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, properties: secProps } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const f = cleanSection(req.body as { title?: unknown; body?: unknown });
    return db.transaction(async (tx) => {
      await rowById(tx, id);
      const n = (await tx.get<{ n: number; p: number }>('SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) + 1 AS p FROM sponsor_sections WHERE sponsor_id = ?', [id]))!;
      if (n.n >= SPONSOR_SECTIONS_MAX) throw Errors.conflict('demasiadas_secciones', `Cada patrocinio puede tener hasta ${SPONSOR_SECTIONS_MAX} secciones.`);
      const now = clock.now();
      await tx.run('INSERT INTO sponsor_sections (sponsor_id, position, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [id, n.p, f.title ?? null, f.body ?? null, now, now]);
      await touch(tx, id);
      await audit(tx, req.user!.id, 'patrocinio.seccion_agregar', `sponsor:${id}`, null, { title: f.title ?? null }, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/sections/:sid', {
    ...admin,
    schema: { params: secParam, body: { type: 'object', additionalProperties: false, properties: secProps } },
  }, async (req) => {
    const { id, sid } = req.params as { id: number; sid: number };
    const f = cleanSection(req.body as { title?: unknown; body?: unknown });
    return db.transaction(async (tx) => {
      await sectionOf(tx, id, sid);
      if (f.title !== undefined) await tx.run('UPDATE sponsor_sections SET title = ?, updated_at = ? WHERE id = ?', [f.title, clock.now(), sid]);
      if (f.body !== undefined) await tx.run('UPDATE sponsor_sections SET body = ?, updated_at = ? WHERE id = ?', [f.body, clock.now(), sid]);
      await touch(tx, id);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/sections/:sid/delete', { ...admin, schema: { params: secParam } }, async (req) => {
    const { id, sid } = req.params as { id: number; sid: number };
    return db.transaction(async (tx) => {
      await sectionOf(tx, id, sid);
      await tx.run('DELETE FROM sponsor_media WHERE section_id = ? AND sponsor_id = ?', [sid, id]);
      await tx.run('DELETE FROM sponsor_sections WHERE id = ?', [sid]);
      await touch(tx, id);
      await audit(tx, req.user!.id, 'patrocinio.seccion_borrar', `sponsor:${id}`, { section: sid }, null, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/sections-order', {
    ...admin,
    schema: { params: idParam, body: { type: 'object', additionalProperties: false, required: ['ids'], properties: { ids: { type: 'array', maxItems: SPONSOR_SECTIONS_MAX, uniqueItems: true, items: { type: 'integer', minimum: 1 } } } } },
  }, async (req) => {
    const id = (req.params as { id: number }).id;
    const { ids } = req.body as { ids: number[] };
    return db.transaction(async (tx) => {
      const have = (await tx.all<{ id: number }>('SELECT id FROM sponsor_sections WHERE sponsor_id = ?', [id])).map((r) => r.id).sort((a, b) => a - b);
      if (have.length !== ids.length || [...ids].sort((a, b) => a - b).some((x, i) => x !== have[i])) throw Errors.badRequest('orden_invalido', 'Las secciones cambiaron: recargá la página.');
      for (let i = 0; i < ids.length; i++) await tx.run('UPDATE sponsor_sections SET position = ? WHERE id = ?', [i + 1, ids[i]]);
      await touch(tx, id);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/sections/:sid/image', { ...imageRoute, schema: { params: secParam } }, async (req) => {
    const { id, sid } = req.params as { id: number; sid: number };
    await sectionOf(db, id, sid);
    const img = await processImage(imageBody(req.body), 'sponsor');
    const mid = randomBytes(16).toString('base64url');
    return db.transaction(async (tx) => {
      await sectionOf(tx, id, sid);
      await tx.run('DELETE FROM sponsor_media WHERE section_id = ? AND sponsor_id = ?', [sid, id]);
      await tx.run("INSERT INTO sponsor_media (id, sponsor_id, kind, position, mime, data, width, height, created_at, section_id) VALUES (?, ?, 'image', 0, 'image/webp', ?, ?, ?, ?, ?)", [mid, id, img.data, img.width, img.height, clock.now(), sid]);
      await touch(tx, id);
      await audit(tx, req.user!.id, 'patrocinio.seccion_imagen', `sponsor:${id}`, null, { section: sid, image: mid }, req.ip);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });

  app.post('/api/admin/sponsors/:id/sections/:sid/image/remove', { ...admin, schema: { params: secParam } }, async (req) => {
    const { id, sid } = req.params as { id: number; sid: number };
    return db.transaction(async (tx) => {
      await sectionOf(tx, id, sid);
      await tx.run('DELETE FROM sponsor_media WHERE section_id = ? AND sponsor_id = ?', [sid, id]);
      await touch(tx, id);
      return { sponsor: await adminView(tx, await rowById(tx, id)) };
    });
  });
}
