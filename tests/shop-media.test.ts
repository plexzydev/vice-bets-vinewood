import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { makeApp, login, ORIGIN, type Client } from './helpers.js';

const upload = (app: any, c: Client, kind: string, body: Buffer, type = 'image/png') =>
  app.inject({ method: 'POST', url: `/api/profile/media/${kind}`, headers: { origin: ORIGIN, 'x-requested-with': 'vices-bets', cookie: c.cookie, 'x-csrf-token': c.csrf, 'content-type': type }, payload: body });

describe('foto y portada del perfil', () => {
  it('se re-codifica a WebP, sin metadatos (GPS), al tamaño justo; se sirve con tipo fijo', async () => {
    const { app } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      await demo.post('/api/profile/rules', { version: 1 });
      // JPG de 800x600 con EXIF (incluye un dato de ubicación de prueba)
      const jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3f7f62' } })
        .jpeg().withExif({ IFD0: { Artist: 'secreto' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '34/1 36/1 0/1' } }).toBuffer();
      expect((await sharp(jpg).metadata()).exif).toBeTruthy();
      const r = await upload(app, demo, 'avatar', jpg, 'image/jpeg');
      expect(r.statusCode).toBe(200);
      const url = r.json().profile.avatarUrl as string;
      expect(url).toMatch(/^\/api\/media\/[A-Za-z0-9_-]{22}$/);
      const img = await app.inject({ method: 'GET', url });
      expect(img.statusCode).toBe(200);
      expect(img.headers['content-type']).toBe('image/webp');
      const meta = await sharp(img.rawPayload).metadata();
      expect(meta.format).toBe('webp');
      expect([meta.width, meta.height]).toEqual([256, 256]);
      expect(meta.exif).toBeUndefined();
      // portada 1200x400
      const b = await upload(app, demo, 'banner', await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#222' } }).png().toBuffer());
      expect(b.statusCode).toBe(200);
      const bm = await sharp((await app.inject({ method: 'GET', url: b.json().profile.bannerUrl })).rawPayload).metadata();
      expect([bm.width, bm.height]).toEqual([1200, 400]);
      // al cambiar la foto, la anterior deja de existir
      const r2 = await upload(app, demo, 'avatar', await sharp({ create: { width: 300, height: 300, channels: 3, background: '#555' } }).png().toBuffer());
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(404);
      expect((await demo.get('/api/me')).json.user.profile.avatarUrl).toBe(r2.json().profile.avatarUrl);
    } finally {
      await app.close();
    }
  });

  it('rechaza lo que no es imagen, imágenes chicas, tipos raros y pedidos sin CSRF', async () => {
    const { app } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      await demo.post('/api/profile/rules', { version: 1 });
      expect((await upload(app, demo, 'avatar', Buffer.from('<svg onload=alert(1)></svg>'), 'image/png')).statusCode).toBe(400);
      expect((await upload(app, demo, 'avatar', Buffer.from('hola'), 'text/html')).statusCode).toBe(415);
      expect((await upload(app, demo, 'avatar', await sharp({ create: { width: 20, height: 20, channels: 3, background: '#000' } }).png().toBuffer())).statusCode).toBe(400);
      expect((await upload(app, demo, 'otra', Buffer.from('x'))).statusCode).toBe(400);
      const png = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#000' } }).png().toBuffer();
      const noCsrf = await app.inject({ method: 'POST', url: '/api/profile/media/avatar', headers: { origin: ORIGIN, 'x-requested-with': 'vices-bets', cookie: demo.cookie, 'content-type': 'image/png' }, payload: png });
      expect(noCsrf.statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: "/api/media/x'%20OR%201=1" })).statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: '/api/media/AAAAAAAAAAAAAAAAAAAAAA' })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('el admin puede quitar una foto (moderación) y queda auditado', async () => {
    const { app } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      await demo.post('/api/profile/rules', { version: 1 });
      const admin = await login(app, 'admin');
      await upload(app, demo, 'avatar', await sharp({ create: { width: 100, height: 100, channels: 3, background: '#000' } }).png().toBuffer());
      const id = (await demo.get('/api/me')).json.user.id;
      expect((await demo.post(`/api/admin/players/${id}/media/remove`, { kind: 'avatar', note: 'inapropiada' })).status).toBe(403);
      expect((await admin.post(`/api/admin/players/${id}/media/remove`, { kind: 'avatar', note: 'inapropiada' })).status).toBe(200);
      expect((await demo.get('/api/me')).json.user.profile.avatarUrl).toBeNull();
      expect((await admin.get('/api/admin/audit')).json.entries.map((e: any) => e.action)).toContain('perfil.quitar_foto');
      // Borrar los textos del perfil (otro servidor en la presentación)
      expect((await demo.patch('/api/profile', { tag: 'Rojo 17', bio: 'Soy staff del otro server', status: 'jugando' })).status).toBe(200);
      expect((await demo.post(`/api/admin/players/${id}/profile/clear`, { note: 'otro servidor' })).status).toBe(403);
      expect((await admin.post(`/api/admin/players/${id}/profile/clear`, { note: 'otro servidor' })).status).toBe(200);
      const pr = (await demo.get('/api/profile')).json.profile;
      expect([pr.tag, pr.bio, pr.status]).toEqual([null, null, null]);
      expect((await admin.get('/api/admin/audit')).json.entries.map((e: any) => e.action)).toContain('perfil.limpiar_textos');
    } finally {
      await app.close();
    }
  });
});

describe('tienda', () => {
  it('compra un pase VIP con el saldo: descuenta, da el nivel, suma días si repite y no deja comprar uno más bajo', async () => {
    const { app, db } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      await demo.post('/api/profile/rules', { version: 1 });
      const admin = await login(app, 'admin');
      const demoId = (await demo.get('/api/me')).json.user.id;
      await admin.post(`/api/admin/players/${demoId}/adjust`, { amount: 2_500_000, note: 'saldo de prueba' });
      // Un ajuste del staff no es dinero depositado: no sirve para comprar
      const no = await demo.post('/api/shop/vip', { level: 1 });
      expect(no.json.error.code).toBe('deposito_insuficiente');
      const { credit } = await import('../server/wallet.js');
      await db.transaction((tx) => credit(tx, demoId, 2_500_000, 'deposit', 'transfer:prueba'));
      const shop = (await demo.get('/api/shop')).json;
      expect(shop.deposited).toBe(2_500_000);
      const plata = shop.prices.find((p: any) => p.level === 2);
      const before = shop.balance;
      const r = await demo.post('/api/shop/vip', { level: 2 });
      expect(r.status).toBe(200);
      expect(r.json.balance).toBe(before - plata.price);
      expect(r.json.profile.vip).toBe(2);
      expect((await demo.get('/api/shop')).json.deposited).toBe(2_500_000 - plata.price);
      // otra vez el mismo: se suman los días
      const r2 = await demo.post('/api/shop/vip', { level: 2 });
      expect(r2.json.expiresAt - r.json.expiresAt).toBe(plata.days * 86_400_000);
      // uno más bajo con uno más alto vigente: no
      expect((await demo.post('/api/shop/vip', { level: 1 })).status).toBe(409);
      // sin saldo: no, y no cambia nada (el pase 5 sube a más de lo que le queda)
      const cur = (await admin.get('/api/admin/shop')).json.prices;
      expect((await admin.put('/api/admin/shop', { prices: cur.map((p: any) => (p.level === 5 ? { ...p, price: 900_000_000 } : p)) })).status).toBe(200);
      const poor = await demo.post('/api/shop/vip', { level: 5 });
      expect(poor.status).toBe(409);
      expect((await demo.get('/api/me')).json.user.profile.vip).toBe(2);
      // queda en el registro de movimientos como compra
      expect((await admin.get('/api/admin/audit')).json.entries.map((e: any) => e.action)).toContain('tienda.pase_vip');
      // el admin cambia precios (auditado); valores inválidos se rechazan
      const prices = (await admin.get('/api/admin/shop')).json.prices;
      expect((await admin.put('/api/admin/shop', { prices: prices.map((p: any) => ({ ...p, price: p.price + 1000 })) })).status).toBe(200);
      expect((await admin.put('/api/admin/shop', { prices: prices.map((p: any) => ({ ...p, price: -1 })) })).status).toBe(400);
      expect((await demo.put('/api/admin/shop', { prices })).status).toBe(403);
    } finally {
      await app.close();
    }
  });
});

describe('dinero depositado disponible', () => {
  it('ganancias, bono y ajustes no suman; lo que se pierde o se retira sale primero de las ganancias', async () => {
    const { app, db } = await makeApp();
    try {
      const { credit, creditBonus, debit, depositedLeft } = await import('../server/wallet.js');
      const demo = await login(app, 'demo');
      const id = (await demo.get('/api/me')).json.user.id;
      const step = async (fn: (tx: typeof db) => Promise<unknown>, left: number) => {
        await db.transaction(fn);
        expect(await depositedLeft(db, id)).toBe(left);
      };
      await step((tx) => creditBonus(tx, id, 500, 'link_bonus', 'b'), 0);
      await step((tx) => credit(tx, id, 1_000, 'deposit', 'transfer:1'), 1_000);
      await step((tx) => debit(tx, id, 500, 'bet', 'a1'), 1_000); // la paga el bono
      await step((tx) => credit(tx, id, 700, 'win', 'a1'), 1_000);
      await step((tx) => debit(tx, id, 600, 'bet', 'a2'), 1_000); // sale de las ganancias
      await step((tx) => debit(tx, id, 300, 'bet', 'a3'), 800); // 100 de ganancias y 200 depositados
      await step((tx) => credit(tx, id, 5_000, 'win', 'a3'), 800); // lo ganado no recupera lo depositado
      await step((tx) => debit(tx, id, 5_500, 'withdraw', 'transfer:2'), 300);
      await step((tx) => credit(tx, id, 5_500, 'withdraw_refund', 'transfer:2'), 800); // retiro rechazado: vuelve igual
      await step((tx) => debit(tx, id, 300, 'shop', 'vip:1'), 500); // la tienda gasta lo depositado
      await step((tx) => credit(tx, id, 9_000, 'adjust', 'x'), 500);
    } finally {
      await app.close();
    }
  });
});
