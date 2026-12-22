import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { makeApp, login, ORIGIN, type Client } from './helpers.js';
import { cleanSponsorLink, cleanSponsorText, slugify } from '../shared/sponsors.js';

let app: FastifyInstance;
let admin: Client;
let demo: Client;
let png: Buffer;

const upload = (c: Client, url: string, body: Buffer, type = 'image/png') =>
  app.inject({ method: 'POST', url, headers: { cookie: c.cookie, 'x-csrf-token': c.csrf, origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': type }, payload: body });

beforeAll(async () => {
  ({ app } = await makeApp());
  admin = await login(app, 'admin');
  demo = await login(app, 'demo');
  png = await sharp({ create: { width: 400, height: 300, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 0.5 } } }).png().toBuffer();
});
afterAll(() => app.close());

describe('patrocinios: textos', () => {
  it('arma la dirección a partir del nombre', () => {
    expect(slugify('Taller Los Hermanos Ñandú')).toBe('taller-los-hermanos-nandu');
    expect(slugify('  ¡¡Bar 24/7!!  ')).toBe('bar-24-7');
  });
  it('rechaza etiquetas, invisibles y controles; respeta los párrafos', () => {
    expect(cleanSponsorText('<script>x</script>', 100).ok).toBe(false);
    expect(cleanSponsorText('hola\u200bmundo', 100).ok).toBe(false);
    expect(cleanSponsorText('hola\u0007', 100).ok).toBe(false);
    expect(cleanSponsorText('a\n\n\n\nb  c', 100, true)).toEqual({ ok: true, value: 'a\n\nb c' });
    expect(cleanSponsorText('   ', 100)).toEqual({ ok: true, value: null });
  });
  it('el link solo acepta https a un dominio de internet', () => {
    expect(cleanSponsorLink('https://www.instagram.com/taller')).toEqual({ ok: true, value: 'https://www.instagram.com/taller' });
    expect(cleanSponsorLink('  https://Discord.gg/abc  ')).toEqual({ ok: true, value: 'https://discord.gg/abc' });
    expect(cleanSponsorLink('')).toEqual({ ok: true, value: null });
    expect(cleanSponsorLink(null)).toEqual({ ok: true, value: null });
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'http://ejemplo.com', 'ftp://ejemplo.com', '//ejemplo.com',
      'https://usuario:clave@ejemplo.com', 'https://127.0.0.1/', 'https://localhost/', 'https://192.168.0.1', 'https://algo.local', 'https://ejemplo', 'https://ej emplo.com',
      'https://ejemplo.com/\u0000', 'ejemplo.com', 'https://' + 'a'.repeat(300) + '.com', 42]) {
      expect(cleanSponsorLink(bad).ok, String(bad)).toBe(false);
    }
  });
});

describe('patrocinios: administración y vista pública', () => {
  let id = 0;

  it('solo el staff puede crear', async () => {
    expect((await demo.post('/api/admin/sponsors', { name: 'Intruso' })).status).toBe(403);
    const r = await admin.post('/api/admin/sponsors', { name: 'Taller Los Hermanos', tagline: 'Motores y pintura' });
    expect(r.status).toBe(200);
    id = r.json.sponsor.id;
    expect(r.json.sponsor.slug).toBe('taller-los-hermanos');
    expect(r.json.sponsor.visible).toBe(false);
  });

  it('oculto no aparece en la lista ni en su página', async () => {
    expect((await demo.get('/api/sponsors')).json.sponsors).toHaveLength(0);
    expect((await demo.get('/api/sponsors/taller-los-hermanos')).status).toBe(404);
  });

  it('logo e imágenes: se re-codifican a WebP y se rechaza lo que no es imagen', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload(admin, `/api/admin/sponsors/${id}/logo`, svg)).statusCode).toBe(400);
    expect((await upload(demo, `/api/admin/sponsors/${id}/logo`, png)).statusCode).toBe(403);
    const logo = await upload(admin, `/api/admin/sponsors/${id}/logo`, png);
    expect(logo.statusCode).toBe(200);
    const url = logo.json().sponsor.logoUrl as string;
    const img = await app.inject({ method: 'GET', url });
    expect(img.headers['content-type']).toBe('image/webp');
    const meta = await sharp(img.rawPayload).metadata();
    expect(meta.width).toBe(400); // el logo no se agranda ni se recorta
    expect(meta.hasAlpha).toBe(true);
    for (let i = 0; i < 2; i++) expect((await upload(admin, `/api/admin/sponsors/${id}/images`, png, 'image/png')).statusCode).toBe(200);
    const list = (await admin.get('/api/admin/sponsors')).json.sponsors[0];
    expect(list.imageIds).toHaveLength(2);
    const photo = await sharp((await app.inject({ method: 'GET', url: list.images[0] })).rawPayload).metadata();
    expect([photo.width, photo.height]).toEqual([400, 300]); // la foto de la galería entra entera: no se recorta ni se agranda
  });

  it('publicar, editar, ordenar imágenes y ver la página', async () => {
    const bad = await admin.post(`/api/admin/sponsors/${id}`, { body: 'hola <img src=x onerror=alert(1)>' });
    expect(bad.status).toBe(400);
    expect((await admin.post(`/api/admin/sponsors/${id}`, { link: 'javascript:alert(1)' })).status).toBe(400);
    expect((await admin.post(`/api/admin/sponsors/${id}`, { link: 'http://taller.com' })).status).toBe(400);
    const ok = await admin.post(`/api/admin/sponsors/${id}`, { visible: true, body: 'Primer párrafo.\n\nSegundo.', location: 'Strawberry Ave', link: 'https://taller.example.com/promo' });
    expect(ok.status).toBe(200);
    expect(ok.json.sponsor.link).toBe('https://taller.example.com/promo');
    const ids = ok.json.sponsor.imageIds as string[];
    const re = await admin.post(`/api/admin/sponsors/${id}/images/order`, { ids: [...ids].reverse() });
    expect(re.json.sponsor.imageIds).toEqual([...ids].reverse());
    const page = await demo.get('/api/sponsors/taller-los-hermanos');
    expect(page.status).toBe(200);
    expect(page.json.sponsor.body).toBe('Primer párrafo.\n\nSegundo.');
    expect(page.json.sponsor.images).toHaveLength(2);
    expect(page.json.sponsor.link).toBe('https://taller.example.com/promo');
    expect((await admin.post(`/api/admin/sponsors/${id}`, { linkText: 'Mirá <b>esto</b>' })).status).toBe(400);
    expect((await admin.post(`/api/admin/sponsors/${id}`, { linkText: 'Turnos y presupuestos en nuestro Instagram' })).json.sponsor.linkText).toBe('Turnos y presupuestos en nuestro Instagram');
    expect((await demo.get('/api/sponsors/taller-los-hermanos')).json.sponsor.linkText).toBe('Turnos y presupuestos en nuestro Instagram');
    expect((await admin.post(`/api/admin/sponsors/${id}`, { link: null })).json.sponsor.link).toBeNull();
    // Sin link, la descripción no se muestra al público.
    expect((await demo.get('/api/sponsors/taller-los-hermanos')).json.sponsor.linkText).toBeNull();
    expect(JSON.stringify(page.json)).not.toContain('"id"');
    expect((await demo.get('/api/sponsors')).json.sponsors.map((s: { slug: string }) => s.slug)).toEqual(['taller-los-hermanos']);
  });

  it('no deja repetir la dirección', async () => {
    const b = await admin.post('/api/admin/sponsors', { name: 'Taller Los Hermanos' });
    expect(b.json.sponsor.slug).toBe('taller-los-hermanos-2');
    expect((await admin.post(`/api/admin/sponsors/${b.json.sponsor.id}`, { slug: 'taller-los-hermanos' })).status).toBe(409);
    const order = await admin.post('/api/admin/sponsors/order', { ids: [b.json.sponsor.id, id] });
    expect(order.status).toBe(200);
    expect((await admin.post('/api/admin/sponsors/order', { ids: [id] })).status).toBe(400);
  });

  it('secciones: título, texto e imagen; se ordenan, no se mezclan con la galería y validan el texto', async () => {
    expect((await demo.post(`/api/admin/sponsors/${id}/sections`, { title: 'Intruso' })).status).toBe(403);
    expect((await admin.post(`/api/admin/sponsors/${id}/sections`, { title: '<b>mal</b>' })).status).toBe(400);
    const a = await admin.post(`/api/admin/sponsors/${id}/sections`, { title: 'Quiénes somos', body: 'Un taller familiar.\n\nDesde 2019.' });
    expect(a.status).toBe(200);
    const b = await admin.post(`/api/admin/sponsors/${id}/sections`, { title: 'Qué hacemos' });
    const [s1, s2] = b.json.sponsor.sections as { id: number }[];
    expect(b.json.sponsor.sections.map((x: { title: string }) => x.title)).toEqual(['Quiénes somos', 'Qué hacemos']);
    const img = await upload(admin, `/api/admin/sponsors/${id}/sections/${s2.id}/image`, png);
    expect(img.statusCode).toBe(200);
    const after = img.json().sponsor;
    expect(after.sections[1].imageUrl).toMatch(/^\/api\/sponsor-media\//);
    expect(after.imageIds).toHaveLength(2); // la imagen de la sección no entra en la galería
    expect((await upload(demo, `/api/admin/sponsors/${id}/sections/${s2.id}/image`, png)).statusCode).toBe(403);
    const upd = await admin.post(`/api/admin/sponsors/${id}/sections/${s1.id}`, { body: 'Taller de la familia Pérez.' });
    expect(upd.json.sponsor.sections[0].body).toBe('Taller de la familia Pérez.');
    const ord = await admin.post(`/api/admin/sponsors/${id}/sections-order`, { ids: [s2.id, s1.id] });
    expect(ord.json.sponsor.sections.map((x: { id: number }) => x.id)).toEqual([s2.id, s1.id]);
    expect((await admin.post(`/api/admin/sponsors/${id}/sections-order`, { ids: [s1.id] })).status).toBe(400);
    const page = (await demo.get('/api/sponsors/taller-los-hermanos')).json.sponsor;
    expect(page.sections.map((x: { title: string }) => x.title)).toEqual(['Qué hacemos', 'Quiénes somos']);
    expect(page.images).toHaveLength(2);
    const del = await admin.post(`/api/admin/sponsors/${id}/sections/${s2.id}/delete`);
    expect(del.json.sponsor.sections).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: after.sections[1].imageUrl })).statusCode).toBe(404);
    expect((await admin.post(`/api/admin/sponsors/${id}/sections/${s2.id}`, { title: 'Ya no existe' })).status).toBe(404);
  });

  it('borrar quita también las imágenes y queda en la auditoría', async () => {
    const before = (await admin.get('/api/admin/sponsors')).json.sponsors.find((s: { id: number }) => s.id === id);
    expect((await admin.post(`/api/admin/sponsors/${id}/delete`)).status).toBe(200);
    expect((await app.inject({ method: 'GET', url: before.images[0] })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: before.logoUrl })).statusCode).toBe(404);
    expect((await demo.get('/api/sponsors/taller-los-hermanos')).status).toBe(404);
    const audit = (await admin.get('/api/admin/audit')).json.entries.map((e: { action: string }) => e.action);
    expect(audit).toContain('patrocinio.borrar');
    expect(audit).toContain('patrocinio.crear');
  });
});
