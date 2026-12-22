import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sanitizeNews, VwrpPublic } from '../server/vwrp/public.js';
import { HttpVwrp, signRequest } from '../server/vwrp/http.js';
import { makeApp, ORIGIN } from './helpers.js';

describe('saneado de /news', () => {
  it('saca scripts, eventos, estilos, iframes y enlaces peligrosos', () => {
    const dirty = `<p onclick="x()">Hola <strong>mundo</strong></p><script>alert(1)</script><img src=x onerror=alert(1)>
      <a href="javascript:alert(1)">mal</a><a href="https://vw-rp.com" style="color:red">bien</a><iframe src="https://x"></iframe>
      <h1>Título</h1><svg><script>alert(1)</script></svg><a href="//evil.com">rel</a>`;
    const clean = sanitizeNews(dirty);
    expect(clean).not.toMatch(/script|onclick|onerror|iframe|style=|javascript:|<img|<svg|evil\.com"/i);
    expect(clean).toContain('<strong>mundo</strong>');
    expect(clean).toContain('<a href="https://vw-rp.com" rel="noopener noreferrer nofollow" target="_blank">bien</a>');
    expect(clean).toContain('<h3>Título</h3>');
  });
  it('mantiene el formato que usa VW-RP', () => {
    const html = '<p>Texto</p><h3>Sub</h3><ul><li><strong>a</strong></li></ul>';
    expect(sanitizeNews(html)).toBe(html);
  });
});

describe('API pública con caché', () => {
  it('pide una sola vez dentro de la caché y respeta el 429', async () => {
    let calls = 0;
    const fake = (async (url: string) => {
      calls++;
      if (String(url).endsWith('/stats')) return new Response('{}', { status: 429, headers: { ratelimit: '"60-in-1min"; r=0; t=42' } });
      return Response.json({ juego: { online: true, jugadores: 22, maximo: 200 }, servidor: { estado: 'abierto' } });
    }) as typeof fetch;
    const pub = new VwrpPublic('https://x/api/v1', true, fake);
    const a = await pub.status();
    await pub.status();
    expect(calls).toBe(1);
    expect(a).toEqual({ online: true, players: 22, maxPlayers: 200, state: 'abierto' });
    await expect(pub.stats()).rejects.toThrow();
    await expect(pub.stats()).rejects.toThrow(); // bloqueado 42 s: no vuelve a pedir
    expect(calls).toBe(2);
  });
  it('no confía en lo que devuelve la API (tipos raros)', async () => {
    const fake = (async () => Response.json({ juego: { online: 'si', jugadores: '-5', maximo: 'x' }, servidor: { estado: '<b>hack</b>' } })) as unknown as typeof fetch;
    const pub = new VwrpPublic('https://x/api/v1', true, fake);
    expect(await pub.status()).toEqual({ online: true, players: 0, maxPlayers: 0, state: 'desconocido' });
  });
});

describe('adaptador de VW-RP (contra un servidor falso con la API OAuth2 del panel)', () => {
  it('hace OAuth con PKCE, lee la cuenta, cobra y consulta; los retiros quedan manuales', async () => {
    const warn = console.warn; console.warn = () => {};
    const seen: { path: string; auth?: string; body: string; type?: string }[] = [];
    const basic = 'Basic ' + Buffer.from('casino:secreto').toString('base64');
    const srv = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const path = new URL(req.url!, 'http://x').pathname;
        seen.push({ path, auth: req.headers.authorization, body, type: req.headers['content-type'] });
        const send = (code: number, j: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
        if (path === '/api/v1/oauth2/token') {
          const f = new URLSearchParams(body);
          const ok = f.get('grant_type') === 'authorization_code' && f.get('client_secret') === 'secreto' && f.get('code') === 'code' && f.get('code_verifier') === 'verifier';
          return send(ok ? 200 : 400, ok ? { access_token: 'tok-1', refresh_token: 'r', expires_in: 3600, scope: 'identify characters' } : { error: 'invalid_grant' });
        }
        if (path === '/api/v1/oauth2/@me') return send(req.headers.authorization === 'Bearer tok-1' ? 200 : 401, { id: 77, usuario: 'juan', avatar: { id: '100000000000000001', hash: 'abc' } });
        if (path === '/api/v1/oauth2/characters') return send(200, { personajes: [{ cid: 'JP1234', nombre: 'Juan', apellido: 'Pérez', genero: 'hombre' }, { cid: 'MG5678', nombre: 'María', apellido: 'Gómez' }] });
        if (path === '/api/v1/oauth2/revoke') return send(200, {});
        if (req.headers.authorization !== basic) return send(401, {});
        if (path === '/api/v1/oauth2/payments') return send(200, { id: 901, url: 'https://ucp.vw-rp.com/pagar/901', vence: Date.now() + 900_000 });
        if (path === '/api/v1/oauth2/payments/status') return send(200, { estado: JSON.parse(body).id === 901 ? 'pagado' : 'pendiente', cuenta: { id: 77, usuario: 'juan' } });
        send(404, {});
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/v1`;
    try {
      const v = new HttpVwrp({ apiBase: base, oauthBase: 'https://ucp.vw-rp.com', clientId: 'casino', clientSecret: 'secreto', redirectUri: 'https://casino/api/auth/callback', paymentReturnUri: 'https://casino/billetera' });
      const url = new URL(v.authorizeUrl('st', 'ch'));
      expect(url.pathname).toBe('/autorizar');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('scope')).toBe('identify characters');
      expect(url.searchParams.get('client_secret')).toBeNull();
      expect(await v.exchangeCode('code', 'verifier')).toEqual({ accountId: '77', username: 'juan', characters: [{ id: 'JP1234', name: 'Juan Pérez' }, { id: 'MG5678', name: 'María Gómez' }] });
      expect(seen.find((x) => x.path.endsWith('/token'))!.type).toContain('x-www-form-urlencoded');
      // No se queda con tokens: revoca el refresh y el access apenas lee los datos
      expect(seen.filter((x) => x.path.endsWith('/revoke')).map((x) => new URLSearchParams(x.body).get('token'))).toEqual(['r', 'tok-1']);
      expect(await v.characterBalance()).toBeNull();
      const ch = await v.charge('77', 'cuenta', 5000, 'key-1', 'Depósito');
      expect(ch).toEqual({ status: 'pending', providerRef: '901', approvalUrl: 'https://ucp.vw-rp.com/pagar/901' });
      const pay = JSON.parse(seen.find((x) => x.path.endsWith('/payments'))!.body);
      expect(pay).toMatchObject({ moneda: 'dinero', monto: 5000, referencia: 'key-1', cuenta: 77, redirect_uri: 'https://casino/billetera' });
      expect((await v.chargeStatus('901', '77')).status).toBe('completed');
      // Si lo pagó otra cuenta, no se acredita
      expect((await v.chargeStatus('901', '78')).status).toBe('failed');
      expect((await v.payout()).status).toBe('manual');
      // Con otro secreto, VW-RP lo rechaza: se avisa sin filtrar detalles
      const bad = new HttpVwrp({ apiBase: base, oauthBase: 'https://ucp.vw-rp.com', clientId: 'casino', clientSecret: 'otra', redirectUri: 'x' });
      await expect(bad.charge('77', 'cuenta', 100, 'k', 'x')).rejects.toMatchObject({ code: 'vwrp_sin_permiso' });
    } finally {
      console.warn = warn;
      srv.close();
    }
  });

  it('no manda al jugador a un link de pago que no sea del panel de VW-RP', async () => {
    const fake: typeof fetch = async () => new Response(JSON.stringify({ id: 1, url: 'https://evil.example/pagar' }), { status: 200 });
    const v = new HttpVwrp({ apiBase: 'https://ucp.vw-rp.com/api/v1', oauthBase: 'https://ucp.vw-rp.com', clientId: 'c', clientSecret: 's', redirectUri: 'x', fetchImpl: fake });
    await expect(v.charge('1', 'cuenta', 100, 'k', 'x')).rejects.toMatchObject({ code: 'servicio_no_disponible' });
  });

  it('explica los rechazos de VW-RP en vez de decir que no responde (app sin verificar)', async () => {
    const warn = console.warn; console.warn = () => {};
    try {
      const unverified: typeof fetch = async () => new Response(JSON.stringify({ error: { code: 'regla_de_negocio', message: 'La acción no cumple las reglas.', requestId: 'r1', fields: [{ path: '', issue: 'Solo una aplicación verificada por el staff puede cobrar.' }] } }), { status: 422 });
      const v = new HttpVwrp({ apiBase: 'https://ucp.vw-rp.com/api/v1', oauthBase: 'https://ucp.vw-rp.com', clientId: 'c', clientSecret: 's', redirectUri: 'x', fetchImpl: unverified });
      await expect(v.charge('1', 'cuenta', 100, 'k', 'x')).rejects.toMatchObject({ code: 'cobros_no_habilitados', status: 503 });
      const down: typeof fetch = async () => new Response('', { status: 500 });
      const v2 = new HttpVwrp({ apiBase: 'https://ucp.vw-rp.com/api/v1', oauthBase: 'https://ucp.vw-rp.com', clientId: 'c', clientSecret: 's', redirectUri: 'x', fetchImpl: down });
      await expect(v2.charge('1', 'cuenta', 100, 'k', 'x')).rejects.toMatchObject({ code: 'servicio_no_disponible' });
    } finally { console.warn = warn; }
  });

  it('el webhook solo acepta avisos firmados y recientes, y acredita una sola vez', async () => {
    const { app, db } = await makeApp({ vwrpWebhookSecret: 'webhook-secret-xyz-0123456789abcdef' });
    try {
      await db.run("INSERT INTO users (id, external_id, account_id, character_id, username, display_name, created_at) VALUES (50, 'w:1', 'w', '1', 'w', 'W', 0)");
      await db.run('INSERT INTO wallets (user_id, balance, updated_at) VALUES (50, 0, 0)');
      await db.run("INSERT INTO transfers (user_id, kind, amount, status, idempotency_key, created_at, updated_at) VALUES (50, 'deposit', 7000, 'pending', 'ref-abc', 0, 0)");
      // El cobro existe y está pagado en VW-RP (banco simulado); el aviso solo no alcanza para acreditar.
      await db.run("UPDATE transfers SET provider_ref = 'mock:ref-abc' WHERE idempotency_key = 'ref-abc'");
      await db.run("INSERT INTO mock_ops (idempotency_key, username, amount, created_at) VALUES ('ref-abc', 'w', -7000, 0)");
      await db.run("INSERT INTO transfers (user_id, kind, amount, status, idempotency_key, provider_ref, created_at, updated_at) VALUES (50, 'deposit', 9000, 'pending', 'ref-falso', 'mock:ref-falso', 0, 0)");
      const body = JSON.stringify({ tipo: 'cobro.actualizado', referencia: 'ref-abc', estado: 'completado' });
      const send = (ts: string, sig: string) => app.inject({ method: 'POST', url: '/api/vwrp/webhook', headers: { 'content-type': 'application/json', 'x-vw-timestamp': ts, 'x-vw-signature': sig }, payload: body });
      const now = String(Date.now());
      expect((await send(now, 'mala')).statusCode).toBe(403);
      const old = String(Date.now() - 10 * 60 * 1000);
      expect((await send(old, signRequest('webhook-secret-xyz-0123456789abcdef', old, 'POST', '/api/vwrp/webhook', body))).statusCode).toBe(403);
      const sig = signRequest('webhook-secret-xyz-0123456789abcdef', now, 'POST', '/api/vwrp/webhook', body);
      expect((await send(now, sig)).statusCode).toBe(200);
      expect((await send(now, sig)).statusCode).toBe(200); // repetido
      expect((await db.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = 50'))!.balance).toBe(7000);
      // Aviso firmado que dice 'completado' para un cobro que VW-RP no tiene pagado: no se acredita
      const fakeBody = JSON.stringify({ tipo: 'cobro.actualizado', referencia: 'ref-falso', estado: 'completado' });
      const r2 = await app.inject({ method: 'POST', url: '/api/vwrp/webhook', headers: { 'content-type': 'application/json', 'x-vw-timestamp': now, 'x-vw-signature': signRequest('webhook-secret-xyz-0123456789abcdef', now, 'POST', '/api/vwrp/webhook', fakeBody) }, payload: fakeBody });
      expect(r2.statusCode).toBe(200);
      expect((await db.get<{ balance: number }>('SELECT balance FROM wallets WHERE user_id = 50'))!.balance).toBe(7000);
    } finally {
      await app.close();
    }
  });

  it('en producción no arranca con el proveedor de prueba ni sin HTTPS', async () => {
    const { loadConfig } = await import('../server/config.js');
    process.env.VB_SKIP_ENV_FILE = '1';
    expect(() => loadConfig({ env: 'production', sessionSecret: 'x'.repeat(40), provider: 'mock', publicOrigin: 'https://a' })).toThrow(/prueba/);
    expect(() => loadConfig({ env: 'production', sessionSecret: 'x'.repeat(40), provider: 'http', publicOrigin: 'http://a', vwrpClientId: 'a', vwrpClientSecret: 'b', vwrpWebhookSecret: 'c' })).toThrow(/https/);
    expect(() => loadConfig({ env: 'development', sessionSecret: 'corto' })).toThrow(/32/);
    expect(ORIGIN).toBeTruthy();
  });
});

describe('retiros que transfiere el staff (VW-RP no paga desde la app)', () => {
  it('el retiro espera al staff; solo un admin lo aprueba, confirma la transferencia o lo rechaza (y devuelve el saldo)', async () => {
    const { MockVwrp } = await import('../server/vwrp/mock.js');
    const { login, fund, PASSWORDS } = await import('./helpers.js');
    let provider: InstanceType<typeof MockVwrp> | undefined;
    const { app, db } = await makeApp({}, {
      get loginMode() { return 'password' as const; },
      loginWithPassword: (u: string, p: string) => provider!.loginWithPassword(u, p),
      characterBalance: (a: string, c: string) => provider!.characterBalance(a, c),
      charge: (...a: Parameters<InstanceType<typeof MockVwrp>['charge']>) => provider!.charge(...a),
      chargeStatus: (r: string) => provider!.chargeStatus(r),
      payout: async () => ({ status: 'manual' as const, providerRef: 'manual' }),
    });
    provider = new MockVwrp(db);
    await MockVwrp.seed(db, `demo|${PASSWORDS.demo}|Tomás Ríos|1000000;admin|${PASSWORDS.admin}|Valentina Sosa|1000000`);
    try {
      const demo = await login(app, 'demo');
      const admin = await login(app, 'admin');
      await fund(demo, 50_000);
      const w1 = await demo.post('/api/wallet/withdraw', { amount: 10_000 });
      expect(w1.json.transfer).toMatchObject({ status: 'pending', manual: true });
      expect(w1.json.balance).toBe(40_000);
      const w2 = await demo.post('/api/wallet/withdraw', { amount: 5_000 });
      // Un jugador no ve ni toca la cola
      expect((await demo.get('/api/admin/withdrawals')).status).toBe(403);
      expect((await demo.post(`/api/admin/withdrawals/${w1.json.transfer.id}/paid`, {})).status).toBe(403);
      const list = (await admin.get('/api/admin/withdrawals')).json.withdrawals;
      expect(list.map((x: { id: number }) => x.id)).toEqual([w1.json.transfer.id, w2.json.transfer.id]);
      const url = `/api/admin/withdrawals/${w1.json.transfer.id}`;
      expect((await admin.post(`${url}/paid`, {})).json.error.code).toBe('falta_aprobar');
      expect((await admin.post(`${url}/approve`, {})).json).toMatchObject({ state: 'transfer', item: { approved: true, amount: 10_000 } });
      expect((await admin.post(`${url}/approve`, {})).json.error.code).toBe('ya_aprobado');
      expect((await demo.get('/api/wallet')).json.transfers.find((t: any) => t.id === w1.json.transfer.id)).toMatchObject({ status: 'pending', approved: true });
      expect((await admin.post(`${url}/paid`, { note: 'pagado en Fleeca' })).json.state).toBe('completed');
      expect((await admin.post(`${url}/paid`, {})).status).toBe(409); // una sola vez
      expect((await admin.post(`/api/admin/withdrawals/${w2.json.transfer.id}/reject`, {})).status).toBe(200);
      expect((await demo.get('/api/wallet')).json.balance).toBe(40_000); // se devolvió el rechazado
      const audit = (await admin.get('/api/admin/audit')).json.entries.map((e: { action: string }) => e.action);
      expect(audit).toEqual(expect.arrayContaining(['retiro.aprobado', 'retiro.pagado', 'retiro.rechazado']));
    } finally {
      await app.close();
    }
  });
});

describe('ingreso con VW-RP (OAuth2 + PKCE)', () => {
  it('manda al panel con state y PKCE, valida el regreso y crea la sesión; rechaza state ajeno y cancelaciones', async () => {
    const { createHash } = await import('node:crypto');
    let challenge = '';
    const { app } = await makeApp({}, {
      loginMode: 'oauth',
      authorizeUrl: (state: string, ch: string) => { challenge = ch; return `https://ucp.vw-rp.com/autorizar?state=${state}`; },
      exchangeCode: async (code: string, verifier: string) => {
        if (code !== 'bueno' || createHash('sha256').update(verifier).digest('base64url') !== challenge) throw new Error('pkce');
        return { accountId: '77', username: 'juan', characters: [{ id: '5', name: 'Juan Pérez' }, { id: '6', name: 'Otro' }] };
      },
      characterBalance: async () => null,
      charge: async () => ({ status: 'failed' as const, providerRef: 'x' }),
      chargeStatus: async () => ({ status: 'failed' as const, providerRef: 'x' }),
      payout: async () => ({ status: 'manual' as const, providerRef: 'manual' }),
    });
    try {
      const start = await app.inject({ method: 'GET', url: '/api/auth/oauth/start' });
      expect(start.statusCode).toBe(302);
      const state = new URL(String(start.headers.location)).searchParams.get('state')!;
      const cookie = String(start.headers['set-cookie']).split(';')[0];
      expect(cookie).toMatch(/^__Host-vb_oauth=/); // con HTTPS, solo este dominio exacto
      // state que no coincide
      const bad = await app.inject({ method: 'GET', url: `/api/auth/callback?code=bueno&state=otro`, headers: { cookie } });
      expect(bad.headers.location).toBe('/ingresar?error=oauth');
      // sin la cookie (otro navegador)
      const noCookie = await app.inject({ method: 'GET', url: `/api/auth/callback?code=bueno&state=${state}` });
      expect(noCookie.headers.location).toBe('/ingresar?error=oauth');
      // cancelado en el panel
      const cancel = await app.inject({ method: 'GET', url: `/api/auth/callback?error=access_denied&state=${state}`, headers: { cookie } });
      expect(cancel.headers.location).toBe('/ingresar?error=cancelado');
      // bien
      const ok = await app.inject({ method: 'GET', url: `/api/auth/callback?code=bueno&state=${state}&iss=https://ucp.vw-rp.com`, headers: { cookie } });
      // con dos personajes, elige
      expect(ok.headers.location).toBe('/elegir-personaje');
      expect(String(ok.headers['set-cookie'])).not.toMatch(/vb_sid=/);
      const pick = String(ok.headers['set-cookie']).match(/(?:__Host-)?vb_pick=[^;]+/)![0];
      const list = await app.inject({ method: 'GET', url: '/api/auth/characters', headers: { cookie: pick } });
      expect(list.json().characters.map((c: any) => c.name)).toEqual(['Juan Pérez', 'Otro']);
      const H = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };
      // un personaje que no es de la cuenta
      const ajeno = await app.inject({ method: 'POST', url: '/api/auth/character', headers: { ...H, cookie: pick }, payload: { characterId: '999' } });
      expect(ajeno.statusCode).toBe(400);
      const chosen = await app.inject({ method: 'POST', url: '/api/auth/character', headers: { ...H, cookie: pick }, payload: { characterId: '5' } });
      expect(chosen.statusCode).toBe(200);
      const sid = String(chosen.headers['set-cookie']).match(/(?:__Host-)?vb_sid=[^;]+/)![0];
      const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sid } });
      expect(me.json().user).toMatchObject({ username: 'juan', displayName: 'Juan Pérez', role: 'player' });
      // el ingreso pendiente sirve una sola vez
      const again = await app.inject({ method: 'GET', url: '/api/auth/characters', headers: { cookie: pick } });
      expect(again.statusCode).toBe(401);
      // cambiar de personaje con la sesión (pide CSRF); cada personaje tiene su billetera
      const noCsrf = await app.inject({ method: 'POST', url: '/api/auth/character', headers: { ...H, cookie: sid }, payload: { characterId: '6' } });
      expect(noCsrf.statusCode).toBe(403);
      const csrf = me.json().csrf;
      const sw = await app.inject({ method: 'POST', url: '/api/auth/character', headers: { ...H, cookie: sid, 'x-csrf-token': csrf }, payload: { characterId: '6' } });
      expect(sw.statusCode).toBe(200);
      const sid2 = String(sw.headers['set-cookie']).match(/(?:__Host-)?vb_sid=[^;]+/)![0];
      const me2 = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sid2 } });
      expect(me2.json().user.displayName).toBe('Otro');
      expect(me2.json().user.id).not.toBe(me.json().user.id);
      // la sesión anterior quedó cerrada
      expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sid } })).json().user).toBeNull();
    } finally {
      await app.close();
    }
  });
});

describe('solo el dueño es admin', () => {
  const fake = (ident: any) => ({
    loginMode: 'oauth' as const,
    authorizeUrl: (state: string) => `https://ucp.vw-rp.com/autorizar?state=${state}`,
    exchangeCode: async () => ident,
    characterBalance: async () => null,
    charge: async () => ({ status: 'failed' as const, providerRef: 'x' }),
    chargeStatus: async () => ({ status: 'failed' as const, providerRef: 'x' }),
    payout: async () => ({ status: 'manual' as const, providerRef: 'manual' }),
  });
  async function enter(app: any) {
    const start = await app.inject({ method: 'GET', url: '/api/auth/oauth/start' });
    const state = new URL(String(start.headers.location)).searchParams.get('state')!;
    const cookie = String(start.headers['set-cookie']).split(';')[0];
    const ok = await app.inject({ method: 'GET', url: `/api/auth/callback?code=c&state=${state}`, headers: { cookie } });
    expect(ok.headers.location).toBe('/elegir-personaje');
    const pick = String(ok.headers['set-cookie']).match(/(?:__Host-)?vb_pick=[^;]+/)![0];
    const H = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };
    const chosen = await app.inject({ method: 'POST', url: '/api/auth/character', headers: { ...H, cookie: pick }, payload: { characterId: 'A1' } });
    const sid = String(chosen.headers['set-cookie']).match(/(?:__Host-)?vb_sid=[^;]+/)![0];
    return (await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sid } })).json().user;
  }

  it('admin por Discord o por cuenta configurada; cualquier otro entra como jugador', async () => {
    const cfg = { adminAccountIds: ['20'], adminDiscordIds: ['100000000000000001'] };
    const one = [{ id: 'A1', name: 'Ana' }];
    let r = await makeApp(cfg, fake({ accountId: '55', username: 'plexzy', discordId: '100000000000000001', characters: one }));
    expect((await enter(r.app)).role).toBe('admin');
    await r.app.close();
    r = await makeApp(cfg, fake({ accountId: '20', username: 'plexzy', characters: one }));
    expect((await enter(r.app)).role).toBe('admin');
    await r.app.close();
    // mismo nombre de usuario pero otra cuenta y otro Discord: no
    r = await makeApp(cfg, fake({ accountId: '21', username: 'plexzy', discordId: '111111111111111111', characters: one }));
    expect((await enter(r.app)).role).toBe('player');
    await r.app.close();
  });

  it('al arrancar se le quita el admin a quien no está en la configuración', async () => {
    const { SqliteDriver } = await import('../server/db/driver.js');
    const { buildApp } = await import('../server/app.js');
    const { loadConfig } = await import('../server/config.js');
    const db = new SqliteDriver(':memory:');
    const base = { env: 'test' as const, sessionSecret: 'x'.repeat(48), dbPath: ':memory:', publicOrigin: ORIGIN, fetchPublicApi: false, provider: 'mock' as const, mockAccounts: '' };
    let app = await buildApp(loadConfig({ ...base, adminAccountIds: [], adminDiscordIds: [] }), { db, logger: false });
    await db.run("INSERT INTO users (external_id, account_id, character_id, username, display_name, role, discord_id, created_at) VALUES ('9:a', '9', 'a', 'x', 'X', 'admin', NULL, 0), ('20:b', '20', 'b', 'plexzy', 'P', 'admin', NULL, 0), ('7:c', '7', 'c', 'y', 'Y', 'admin', '100000000000000001', 0)");
    await app.close();
    app = await buildApp(loadConfig({ ...base, adminAccountIds: ['20'], adminDiscordIds: ['100000000000000001'] }), { db, logger: false });
    const roles = await db.all<{ account_id: string; role: string }>('SELECT account_id, role FROM users ORDER BY account_id');
    expect(roles).toEqual([{ account_id: '20', role: 'admin' }, { account_id: '7', role: 'admin' }, { account_id: '9', role: 'player' }]);
    await app.close();
  });
});
