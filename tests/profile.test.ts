import { describe, expect, it } from 'vitest';
import { makeApp, login, fund, ORIGIN } from './helpers.js';
import { cleanBio, cleanStatus, cleanTag, effectiveLevel, hasLink, levelFromWagered } from '../shared/profile.js';

describe('perfil', () => {
  it('niveles VIP por lo apostado y por membresía del staff (que vence)', () => {
    expect(levelFromWagered(0)).toBe(0);
    expect(levelFromWagered(1_000_000)).toBe(1);
    expect(levelFromWagered(60_000_000)).toBe(3);
    expect(effectiveLevel(0, { level: 4, expiresAt: 2000 }, 1000)).toBe(4);
    expect(effectiveLevel(0, { level: 4, expiresAt: 500 }, 1000)).toBe(0);
    expect(effectiveLevel(60_000_000, { level: 1, expiresAt: 2000 }, 1000)).toBe(3);
  });

  it('el tag se valida y los nombres del staff están reservados', () => {
    expect(cleanTag('  Los   Santos ', false)).toEqual({ ok: true, tag: 'Los Santos' });
    expect(cleanTag('', false)).toEqual({ ok: true, tag: null });
    expect(cleanTag('a', false).ok).toBe(false);
    expect(cleanTag('<script>', false).ok).toBe(false);
    expect(cleanTag('Staff VB', false).ok).toBe(false);
    expect(cleanTag('A.d.m.i.n', false).ok).toBe(false);
    expect(cleanTag('Staff VB', true).ok).toBe(true);
  });

  it('no se aceptan enlaces ni invitaciones de otros servidores', () => {
    for (const t of ['discord.gg/abc', 'entrá a www.otro.com', 'https://x.y', 'miserver .com', 'servidor [punto] net', 't.me/canal', 'discord . gg / xyz', 'otrorp.gg']) expect(hasLink(t), t).toBe(true);
    for (const t of ['Rojo 17', 'Siempre al cero', 'Noche larga en Vinewood', 'Mano caliente 3.5', 'Dr. Pérez', 'me gusta el 7.5x']) expect(hasLink(t), t).toBe(false);
    expect(cleanBio('Vengan a discord.gg/otro').ok).toBe(false);
    expect(cleanStatus('jugando en www.otro.com').ok).toBe(false);
    expect(cleanTag('otro.gg', false).ok).toBe(false);
  });

  it('guarda tag, presentación y apariencia; lo bloqueado por nivel se rechaza', async () => {
    const { app } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      // Sin aceptar las normas: los colores se pueden cambiar, los textos no
      expect((await demo.patch('/api/profile', { accent: 'salvia' })).status).toBe(200);
      expect((await demo.patch('/api/profile', { tag: 'Ballena' })).status).toBe(403);
      expect((await demo.get('/api/profile')).json.rulesAccepted).toBe(false);
      expect((await demo.post('/api/profile/rules', { version: 99 })).status).toBe(400);
      expect((await demo.post('/api/profile/rules', { version: 1 })).status).toBe(200);
      expect((await demo.get('/api/profile')).json.rulesAccepted).toBe(true);
      const r = await demo.patch('/api/profile', { tag: 'Ballena', bio: 'Siempre al rojo.', accent: 'salvia', emblem: 'pica', frame: 'fino' });
      expect(r.status).toBe(200);
      expect(r.json.profile).toMatchObject({ tag: 'Ballena', accent: 'salvia', emblem: 'pica', frame: 'fino', vip: 0 });
      expect((await demo.patch('/api/profile', { accent: 'oro' })).status).toBe(403);
      expect((await demo.patch('/api/profile', { frame: 'inventado' })).status).toBe(400);
      expect((await demo.patch('/api/profile', { tag: 'Admin' })).status).toBe(400);
      expect((await demo.patch('/api/profile', { color: 'x' })).status).toBe(400);
      const me = (await demo.get('/api/me')).json.user;
      expect(me.profile.tag).toBe('Ballena');
      const full = (await demo.get('/api/profile')).json;
      expect(full.profile.bio).toBe('Siempre al rojo.');
      expect(full.vip.next.name).toBe('Bronce');
    } finally {
      await app.close();
    }
  });

  it('ocultar el nombre lo saca de "Apuestas en vivo"', async () => {
    const { app } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      await fund(demo, 50_000);
      await demo.post('/api/games/dados/roll', { amount: 1000, bet: { type: 'seven' } });
      const live1 = (await app.inject({ method: 'GET', url: '/api/bets/live' })).json().bets;
      expect(live1[0].player).toBe('Tomás R.');
      await demo.patch('/api/profile', { hideName: true });
      const live2 = (await app.inject({ method: 'GET', url: '/api/bets/live' })).json().bets;
      expect(live2[0].player).toBe('Jugador');
    } finally {
      await app.close();
    }
  });

  it('juego VIP: sin nivel no se puede apostar; con membresía del staff sí; el admin no se la da a sí mismo', async () => {
    const { app } = await makeApp();
    try {
      const admin = await login(app, 'admin');
      const demo = await login(app, 'demo');
      await fund(demo, 50_000);
      expect((await admin.patch('/api/admin/games/dados', { minVip: 2 })).status).toBe(200);
      const games = (await app.inject({ method: 'GET', url: '/api/games' })).json().games;
      expect(games.find((g: any) => g.id === 'dados').minVip).toBe(2);
      const bet = { amount: 1000, bet: { type: 'seven' } };
      const no = await demo.post('/api/games/dados/roll', bet);
      expect(no.status).toBe(403);
      expect(no.json.error.message).toMatch(/Plata/);
      const meId = (await demo.get('/api/me')).json.user.id;
      expect((await admin.post(`/api/admin/players/${meId}/vip`, { level: 2, days: 7, note: 'premio' })).status).toBe(200);
      expect((await demo.post('/api/games/dados/roll', bet)).status).toBe(200);
      expect((await demo.get('/api/me')).json.user.profile.vip).toBe(2);
      // con el nivel se desbloquean opciones
      expect((await demo.patch('/api/profile', { accent: 'bordo', frame: 'doble' })).status).toBe(200);
      // quitarla vuelve a cerrar el juego
      expect((await admin.post(`/api/admin/players/${meId}/vip`, { level: 0, note: 'fin del premio' })).status).toBe(200);
      expect((await demo.post('/api/games/dados/roll', bet)).status).toBe(403);
      // lo desbloqueado que ya no corresponde se muestra con lo de base
      expect((await demo.get('/api/me')).json.user.profile).toMatchObject({ accent: 'verde', frame: 'ninguno' });
      const adminId = (await admin.get('/api/me')).json.user.id;
      expect((await admin.post(`/api/admin/players/${adminId}/vip`, { level: 5, note: 'para mí' })).status).toBe(403);
      const log = (await admin.get('/api/admin/audit')).json.entries.map((e: any) => e.action);
      expect(log).toEqual(expect.arrayContaining(['vip.dar', 'vip.quitar']));
      expect((await demo.post(`/api/admin/players/${meId}/vip`, { level: 5, note: 'para mí' })).status).toBe(403);
    } finally {
      await app.close();
    }
  });
});

describe('perfiles públicos', () => {
  it('se ven los demás; el privado no aparece ni se abre; no se expone el saldo', async () => {
    const { app } = await makeApp();
    try {
      const demo = await login(app, 'demo');
      const otro = await login(app, 'otro');
      await demo.post('/api/profile/rules', { version: 1 });
      await demo.patch('/api/profile', { tag: 'Rojo 17', bio: 'Siempre al rojo.' });
      await fund(demo, 100_000);
      await demo.post('/api/games/dados/roll', { amount: 1000, bet: { type: 'seven' } });
      const demoId = (await demo.get('/api/me')).json.user.id;
      const otroId = (await otro.get('/api/me')).json.user.id;
      // sin sesión no se puede
      expect((await app.inject({ method: 'GET', url: '/api/players' })).statusCode).toBe(401);
      // lista y búsqueda
      const list = (await otro.get('/api/players')).json;
      expect(list.players.some((p: any) => p.id === demoId && p.profile.tag === 'Rojo 17')).toBe(true);
      expect((await otro.get('/api/players?q=Rojo')).json.players.map((p: any) => p.id)).toEqual([demoId]);
      // perfil de otro: con presentación y números, sin saldo ni lo apostado
      const pub = (await otro.get(`/api/players/${demoId}`)).json.player;
      expect(pub).toMatchObject({ id: demoId, private: false, self: false, bio: 'Siempre al rojo.' });
      expect(pub.stats.bets).toBe(1);
      expect(JSON.stringify(pub)).not.toMatch(/balance|wagered|saldo/);
      expect((await otro.get('/api/players/99999')).status).toBe(404);
      // apuestas en vivo enlazan al perfil
      let live = (await app.inject({ method: 'GET', url: '/api/bets/live' })).json().bets;
      expect(live[0].pid).toBe(demoId);
      // perfil privado
      expect((await demo.patch('/api/profile', { private: true })).status).toBe(200);
      expect((await demo.get('/api/profile')).json.profile.private).toBe(true);
      expect((await otro.get('/api/players')).json.players.some((p: any) => p.id === demoId)).toBe(false);
      const priv = await otro.get(`/api/players/${demoId}`);
      expect(priv.status).toBe(404);
      expect(JSON.stringify(priv.json)).not.toContain('Tomás');
      expect((await demo.get(`/api/players/${demoId}`)).json.player.self).toBe(true);
      live = (await app.inject({ method: 'GET', url: '/api/bets/live' })).json().bets;
      expect(live[0].pid).toBeNull();
      expect(otroId).not.toBe(demoId);
    } finally {
      await app.close();
    }
  });
});

import { sniffImage } from '../server/profile.js';
import { unsafeText } from '../shared/profile.js';

describe('blindaje: textos y archivos', () => {
  it('los textos rechazan código, invisibles y enlaces disfrazados, y aceptan texto normal', () => {
    for (const t of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', 'javascript:alert(1)', '&#60;b&#62;', '\u202Eevil', 'ho\u200Bla',
      'discord[.]gg/abc', 'd i s c o r d . g g / abc', 'ｄｉｓｃｏｒｄ.gg/x', 'hxxps://malo[.]com', 'w w w . sitio . com', 'sitio punto com']) {
      expect(cleanBio(t).ok, t).toBe(false);
      expect(cleanStatus(t).ok, t).toBe(false);
    }
    for (const t of ['Me gusta la ruleta.', 'Jugadora de noche ;) <3', 'Mi número es 17.', 'Siempre al rojo, nunca al negro.']) expect(cleanBio(t).ok, t).toBe(true);
    expect(unsafeText('hola')).toBeNull();
  });
  it('solo pasan a sharp archivos con firma de JPG, PNG, GIF o WebP', () => {
    const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);
    expect(sniffImage(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffImage(Buffer.from('GIF89a' + ' '.repeat(16)))).toBe('gif');
    expect(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ' + ' '.repeat(8)))).toBe('webp');
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImage(Buffer.from('\0\0\0\x18ftypheic' + ' '.repeat(16)))).toBeNull(); // HEIF
    expect(sniffImage(Buffer.from('II*\0' + ' '.repeat(16)))).toBeNull(); // TIFF
  });
  it('un SVG disfrazado de PNG se rechaza sin abrirlo', async () => {
    const { app } = await makeApp();
    try {
      const c = await login(app, 'demo');
      await c.post('/api/profile/rules', { version: 1 });
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100"/></svg>');
      const r = await app.inject({ method: 'POST', url: '/api/profile/media/avatar', headers: { cookie: c.cookie, 'x-csrf-token': c.csrf, origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'image/png' }, payload: svg });
      expect(r.statusCode).toBe(400);
      expect(r.json().error.code).toBe('imagen_invalida');
    } finally {
      await app.close();
    }
  });
});
