import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, login, fund, ORIGIN, type Client } from './helpers.js';
import type { SqlDriver } from '../server/db/driver.js';
import { clock } from '../server/clock.js';
import { createHash } from 'node:crypto';
import { floatsFor } from '../server/fair.js';
import { minePositions } from '../shared/games/mines.js';

let app: FastifyInstance;
let db: SqlDriver;
let demo: Client;
let admin: Client;

beforeAll(async () => {
  ({ app, db } = await makeApp());
  demo = await login(app, 'demo');
  admin = await login(app, 'admin');
  await fund(demo, 200_000);
});
afterAll(() => app.close());

describe('ingreso y sesión', () => {
  it('rechaza contraseña incorrecta sin decir si el usuario existe', async () => {
    const h = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };
    const a = await app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: { username: 'demo', password: 'mal' } });
    const b = await app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: { username: 'noexiste', password: 'mal' } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error.message).toBe(b.json().error.message);
  });

  it('la cookie de sesión es httpOnly, Secure y SameSite=Strict', async () => {
    const h = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: { username: 'otro', password: 'otro-pass-789' } });
    const c = String(r.headers['set-cookie']);
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/Secure/i);
    expect(c).toMatch(/SameSite=Strict/i);
  });

  it('la sesión se guarda hasheada (el token no está en la base)', async () => {
    const token = demo.cookie.split('=')[1];
    const raw = await db.get('SELECT 1 FROM sessions WHERE token_hash = ?', [token]);
    const hashed = await db.get('SELECT 1 FROM sessions WHERE token_hash = ?', [createHash('sha256').update(token).digest('hex')]);
    expect(raw).toBeUndefined();
    expect(hashed).toBeTruthy();
  });

  it('las contraseñas de prueba se guardan con scrypt', async () => {
    const rows = await db.all<{ password_hash: string }>('SELECT password_hash FROM mock_accounts');
    for (const r of rows) expect(r.password_hash).toMatch(/^scrypt\$131072\$8\$1\$/);
  });

  it('bloquea el usuario después de 5 intentos fallidos (aunque después ponga la contraseña bien)', async () => {
    const fresh = await makeApp();
    try {
      const h = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push((await fresh.app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: { username: 'otro', password: 'x' } })).statusCode);
      expect(codes).toEqual([401, 401, 401, 401, 401]);
      const ok = await fresh.app.inject({ method: 'POST', url: '/api/auth/login', headers: h, payload: { username: 'otro', password: 'otro-pass-789' } });
      expect(ok.statusCode).toBe(429);
      expect(ok.json().error.code).toBe('bloqueado');
    } finally {
      await fresh.app.close();
    }
  });
});

describe('protecciones de pedidos', () => {
  it('sin sesión no se puede apostar', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/games/dados/roll', headers: { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' }, payload: { amount: 100, bet: { type: 'seven' } } });
    expect(r.statusCode).toBe(401);
  });
  it('sin token CSRF no se puede apostar', async () => {
    const r = await demo.post('/api/games/dados/roll', { amount: 100, bet: { type: 'seven' } }, { 'x-csrf-token': 'falso' });
    expect(r.status).toBe(403);
  });
  it('desde otro origen no se puede apostar', async () => {
    const r = await demo.post('/api/games/dados/roll', { amount: 100, bet: { type: 'seven' } }, { origin: 'https://evil.example' });
    expect(r.status).toBe(403);
  });
  it('sin JSON no se acepta el pedido', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/games/dados/roll', headers: { origin: ORIGIN, 'x-requested-with': 'vices-bets', cookie: demo.cookie, 'x-csrf-token': demo.csrf, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'amount=100' });
    expect(r.statusCode).toBe(415);
  });
  it('rechaza contaminación de prototipo', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/games/dados/roll', headers: { origin: ORIGIN, 'x-requested-with': 'vices-bets', cookie: demo.cookie, 'x-csrf-token': demo.csrf, 'content-type': 'application/json' }, payload: '{"amount":100,"bet":{"type":"seven"},"__proto__":{"admin":true}}' });
    expect(r.statusCode).toBe(400);
  });
  it('envía cabeceras de seguridad con CSP estricta', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/games' });
    const csp = String(r.headers['content-security-policy']);
    // Solo scripts propios; WebAssembly permitido para el decodificador de modelos, nunca eval de JS ni scripts en línea.
    const scriptSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src'));
    expect(scriptSrc).toBe("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/(^|[\s'])'unsafe-eval'/);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
  });
  it('los errores no muestran detalles internos', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/bets/abc', headers: { cookie: demo.cookie } });
    expect(r.statusCode).toBe(400);
    expect(r.body).not.toMatch(/stack|sqlite|at \w+ \(/i);
  });
  it('no sirve archivos fuera de models, thumbs y textures', async () => {
    for (const url of ['/assets/models/CONTRATO.md', '/assets/../web/.env', '/assets/%2e%2e/web/.env', '/assets/models/../../web/package.json']) {
      const r = await app.inject({ method: 'GET', url });
      expect([403, 404]).toContain(r.statusCode);
      expect(r.body).not.toMatch(/SESSION_SECRET|"dependencies"|Contrato/i);
    }
  });
});

describe('validación de apuestas', () => {
  const bad = [
    { amount: -100, bet: { type: 'seven' } },
    { amount: 0, bet: { type: 'seven' } },
    { amount: 10.5, bet: { type: 'seven' } },
    { amount: '100', bet: { type: 'seven' } },
    { amount: 1e20, bet: { type: 'seven' } },
    { amount: 100, bet: { type: 'sum', value: 13 } },
    { amount: 100, bet: { type: 'nada' } },
    { amount: 100, bet: { type: 'seven' }, extra: 1 },
  ];
  it.each(bad)('rechaza %j', async (body) => {
    const r = await demo.post('/api/games/dados/roll', body);
    expect(r.status).toBe(400);
  });
  it('respeta la apuesta mínima y máxima', async () => {
    expect((await demo.post('/api/games/dados/roll', { amount: 50, bet: { type: 'seven' } })).json.error.code).toBe('monto_bajo');
    expect((await demo.post('/api/games/dados/roll', { amount: 2_000_000, bet: { type: 'seven' } })).json.error.code).toBe('monto_alto');
  });
  it('ganancia máxima: no rechaza la apuesta, recorta lo que se gana', async () => {
    expect((await admin.patch('/api/admin/games/dados', { maxPayout: 100 })).status).toBe(200);
    try {
      await fund(demo, 50_000);
      let win: any = null;
      for (let i = 0; i < 40 && !win; i++) {
        const r = await demo.post('/api/games/dados/roll', { amount: 1000, bet: { type: 'under7' } });
        expect(r.status).toBe(200);
        if (r.json.bet.payout > 0) win = r.json.bet;
      }
      expect(win).not.toBeNull();
      expect(win.payout).toBe(1100); // apuesta + 100, aunque el premio era más
      expect(win.capped).toBe(true);
    } finally {
      await admin.patch('/api/admin/games/dados', { maxPayout: 50_000_000 });
    }
  });
  it('no deja apostar más que el saldo', async () => {
    const r = await admin.post('/api/games/dados/roll', { amount: 100, bet: { type: 'seven' } });
    expect(r.json.error.code).toBe('saldo_insuficiente');
  });
  it('ruleta: casillas inexistentes se rechazan', async () => {
    expect((await demo.post('/api/games/ruleta/spin', { bets: [{ key: 'n37', amount: 100 }] })).status).toBe(400);
    expect((await demo.post('/api/games/ruleta/spin', { bets: [{ key: '__proto__', amount: 100 }] })).status).toBe(400);
  });
});

describe('juegos de varios pasos no filtran información', () => {
  it('minas: las posiciones no salen hasta el final y coinciden con la semilla', async () => {
    const start = await demo.post('/api/games/minas/start', { amount: 1000, mines: 5 });
    expect(start.status).toBe(200);
    expect(JSON.stringify(start.json)).not.toContain('positions');
    const seed = (await db.get<{ server_seed: string; client_seed: string }>('SELECT server_seed, client_seed FROM fair_seeds WHERE active = 1 AND user_id = 1'))!;
    const mines = minePositions(floatsFor(seed.server_seed, seed.client_seed, start.json.fair.nonce), 5);
    const safe = [...Array(25).keys()].find((t) => !mines.includes(t))!;
    const r1 = await demo.post('/api/games/minas/reveal', { tile: safe });
    expect(r1.json.state.phase).toBe('playing');
    expect(JSON.stringify(r1.json)).not.toContain('positions');
    const boom = await demo.post('/api/games/minas/reveal', { tile: mines[0] });
    expect(boom.json.state.phase).toBe('done');
    expect(boom.json.state.positions).toEqual(mines);
    expect(boom.json.bet.payout).toBe(0);
  });

  it('no se pueden cambiar las semillas con un juego abierto', async () => {
    await demo.post('/api/games/minas/start', { amount: 1000, mines: 3 });
    const r = await demo.post('/api/fair/rotate', { clientSeed: 'nueva-semilla' });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('juego_abierto');
  });

  it('cambiar semillas revela la anterior y su hash coincide', async () => {
    const seed = (await db.get<{ server_seed: string; client_seed: string }>('SELECT server_seed, client_seed FROM fair_seeds WHERE active = 1 AND user_id = 1'))!;
    const mines = minePositions(floatsFor(seed.server_seed, seed.client_seed, (await demo.get('/api/games/minas/active')).json.active.fair.nonce), 3);
    await demo.post('/api/games/minas/reveal', { tile: mines[0] });
    const before = (await demo.get('/api/fair')).json.current;
    const r = await demo.post('/api/fair/rotate', { clientSeed: 'mi-semilla_1' });
    expect(r.status).toBe(200);
    expect(r.json.previous.serverSeedHash).toBe(before.serverSeedHash);
    expect(createHash('sha256').update(r.json.previous.serverSeed).digest('hex')).toBe(before.serverSeedHash);
    expect(r.json.current.clientSeed).toBe('mi-semilla_1');
    expect(r.json.current.nonce).toBe(0);
  });

  it('blackjack: la carta tapada no viaja al navegador', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await demo.post('/api/games/blackjack/start', { amount: 500 });
      if (r.json.state.phase === 'player') {
        expect(r.json.state.dealer[1]).toBeNull();
        const bet = await db.get<{ state: string }>('SELECT state FROM bets WHERE id = ?', [r.json.bet.id]);
        const hole = JSON.parse(bet!.state).dealer[1];
        expect(r.json.state.dealer).toHaveLength(2);
        const end = await demo.post('/api/games/blackjack/action', { action: 'stand' });
        expect(end.json.state.phase).toBe('done');
        expect(end.json.state.dealer[1]).toBe(hole);
        return;
      }
    }
  });

  it('póker: se puede repetir la jugada pero no cambiar la mano', async () => {
    await demo.post('/api/games/poker/deal', { amount: 500 });
    const again = await demo.post('/api/games/poker/deal', { amount: 500 });
    expect(again.json.error.code).toBe('juego_en_curso');
    const d = await demo.post('/api/games/poker/draw', { held: [true, true, true, true, true] });
    expect(d.json.state.phase).toBe('done');
  });
});

describe('crash con la hora del servidor', () => {
  it('el retiro manual paga el multiplicador del momento, y después de explotar no paga', async () => {
    const realNow = clock.now;
    let t = Date.now();
    clock.now = () => t;
    try {
      // Buscar una ronda con punto alto
      for (let i = 0; i < 40; i++) {
        const s = await demo.post('/api/games/crash/start', { amount: 1000 });
        const st = JSON.parse((await db.get<{ state: string }>('SELECT state FROM bets WHERE id = ?', [s.json.round.betId]))!.state);
        expect(Object.keys(s.json.round).sort()).toEqual(['amount', 'betId', 'k', 'serverNow', 'startedAt', 'status', 'userAutoM100']);
        if (st.crashM100 >= 200) {
          t = st.startedAt + Math.ceil(Math.log(1.5) / 0.00012) + 1; // pasado 1,5x
          const c = await demo.post('/api/games/crash/cashout');
          expect(c.json.result.cashedM100).toBeGreaterThanOrEqual(150);
          expect(c.json.result.cashedM100).toBeLessThan(st.crashM100);
          expect(c.json.bet.payout).toBe(Math.floor((1000 * c.json.result.cashedM100) / 100));
          break;
        }
        t = st.crashAt + 1;
        const late = await demo.post('/api/games/crash/cashout');
        expect(late.json.bet.payout).toBe(0);
        t += 1000;
      }
    } finally {
      clock.now = realNow;
    }
  });

  it('la espera larga por HTTP real no contesta "en curso" antes de tiempo', async () => {
    // Con inject no se reproduce: el corte de conexión solo existe con un socket de verdad.
    const { app: live } = await makeApp();
    await live.listen({ port: 0, host: '127.0.0.1' });
    try {
      const c = await login(live, 'demo');
      await fund(c, 10_000);
      const s = await c.post('/api/games/crash/start', { amount: 1000, autoCashout: 105 });
      expect(s.status).toBe(200);
      const port = (live.server.address() as { port: number }).port;
      const t0 = Date.now();
      const r = await fetch(`http://127.0.0.1:${port}/api/games/crash/wait/${s.json.round.betId}`, { headers: { cookie: c.cookie } });
      const body = await r.json();
      // La ronda termina a más tardar en 1,05x (≈ 0,4 s después de arrancar, que es a los 0,6 s).
      expect(body.status).toBe('settled');
      expect(Date.now() - t0).toBeLessThan(5000);
    } finally {
      await live.close();
    }
  });
});

describe('administración', () => {
  it('un jugador no puede entrar al panel', async () => {
    expect((await demo.get('/api/admin/games')).status).toBe(403);
    expect((await demo.patch('/api/admin/games/dados', { minBet: 1 })).status).toBe(403);
  });
  it('el admin cambia los límites, queda auditado y se aplican', async () => {
    const r = await admin.patch('/api/admin/games/dados', { minBet: 500 });
    expect(r.status).toBe(200);
    const audit = (await admin.get('/api/admin/audit')).json.entries[0];
    expect(audit.action).toBe('juego.configurar');
    expect(audit.before.minBet).toBe(100);
    expect(audit.after.minBet).toBe(500);
    expect(audit.actor).toBe('Valentina Sosa');
    expect((await demo.post('/api/games/dados/roll', { amount: 499, bet: { type: 'seven' } })).status).toBe(400);
    await admin.patch('/api/admin/games/dados', { minBet: 100 });
  });
  it('no acepta límites incoherentes', async () => {
    expect((await admin.patch('/api/admin/games/dados', { minBet: 5000, maxBet: 1000 })).status).toBe(400);
  });
  it('un juego desactivado no acepta apuestas', async () => {
    await admin.patch('/api/admin/games/plinko', { enabled: false });
    const r = await demo.post('/api/games/plinko/drop', { amount: 100, rows: 8, risk: 'low' });
    expect(r.json.error.code).toBe('juego_desactivado');
    await admin.patch('/api/admin/games/plinko', { enabled: true });
  });
  it('las estadísticas muestran el RTP observado', async () => {
    const g = (await admin.get('/api/admin/games')).json.games.find((x: any) => x.game === 'dados');
    expect(g.stats.bets).toBeGreaterThan(0);
    expect(g.stats.wagered).toBeGreaterThan(0);
  });
});

describe('pagos de la ruleta', () => {
  it('paga lo mismo con cualquier monto', async () => {
    const w = admin;
    await fund(w, 200_000);
    const g = (await w.get('/api/games')).json.games.find((x: any) => x.id === 'ruleta');
    expect(g.rtpBps).toBe(9900);
    expect(g.paytable).toEqual({ straight: 3663, dozen: 305, even: 203 });
    const big = await w.post('/api/games/ruleta/spin', { bets: [{ key: 'red', amount: 75_000 }, { key: 'black', amount: 75_000 }] });
    expect(big.status).toBe(200);
    expect((await w.get(`/api/bets/${big.json.bet.id}`)).json.bet.rtpBps).toBe(9900);
  });
});

describe('billetera', () => {
  it('depositar y retirar mueven el banco del personaje', async () => {
    const w0 = (await demo.get('/api/wallet')).json;
    const d = await demo.post('/api/wallet/deposit', { amount: 5000 });
    expect(d.json.transfer.status).toBe('completed');
    const r = await demo.post('/api/wallet/withdraw', { amount: 3000 });
    expect(r.json.transfer.status).toBe('completed');
    const w1 = (await demo.get('/api/wallet')).json;
    expect(w1.bankBalance).toBe(w0.bankBalance - 2000);
    expect(w1.balance).toBe(w0.balance + 2000);
  });
  it('no deja retirar más que el saldo', async () => {
    const w = (await demo.get('/api/wallet')).json;
    if (w.balance + 1 > 10_000_000) return;
    const r = await demo.post('/api/wallet/withdraw', { amount: w.balance + 1 });
    expect(r.json.error.code).toBe('saldo_insuficiente');
  });
  it('un depósito mayor al banco del personaje se rechaza', async () => {
    const r = await demo.post('/api/wallet/deposit', { amount: 9_999_999 });
    expect(r.json.error.code).toBe('deposito_rechazado');
  });
});

describe('historial', () => {
  it('solo ve sus apuestas y la semilla se revela recién después de rotar', async () => {
    const mine = (await demo.get('/api/bets/mine')).json.bets;
    expect(mine.length).toBeGreaterThan(0);
    const other = await admin.get(`/api/bets/${mine[0].id}`);
    expect(other.status).toBe(404);
    const detail = (await demo.get(`/api/bets/${mine[0].id}`)).json.bet;
    expect(detail.fair.serverSeed).toBeNull();
  });
});

describe('panel de administración: jugadores', () => {
  it('solo el admin busca, ajusta saldo y suspende; todo queda auditado', async () => {
    const { app } = await makeApp();
    try {
      const admin = await login(app, 'admin');
      const demo = await login(app, 'demo');
      expect((await demo.get('/api/admin/players')).status).toBe(403);
      const list = await admin.get('/api/admin/players?q=Tom');
      expect(list.status).toBe(200);
      const p = list.json.players.find((x: any) => x.name === 'Tomás Ríos');
      expect(p).toBeTruthy();
      // ajuste: suma y resta, nunca deja saldo negativo, motivo obligatorio
      expect((await admin.post(`/api/admin/players/${p.id}/adjust`, { amount: 5000 })).status).toBe(400);
      const up = await admin.post(`/api/admin/players/${p.id}/adjust`, { amount: 5000, note: 'premio de evento' });
      expect(up.json.balance).toBe(p.balance + 5000);
      const tooMuch = await admin.post(`/api/admin/players/${p.id}/adjust`, { amount: -(p.balance + 5001), note: 'corrección' });
      expect(tooMuch.status).toBe(409);
      // suspender cierra la sesión del jugador
      expect((await admin.post(`/api/admin/players/${p.id}/disabled`, { disabled: true, note: 'trampa' })).status).toBe(200);
      expect((await demo.get('/api/me')).json.user).toBeNull();
      expect((await admin.post(`/api/admin/players/${p.id}/disabled`, { disabled: false })).status).toBe(200);
      // no se puede suspender a sí mismo ni a otro admin
      const me = (await admin.get('/api/me')).json.user;
      expect((await admin.post(`/api/admin/players/${me.id}/disabled`, { disabled: true })).status).toBe(400);
      const log = (await admin.get('/api/admin/audit')).json.entries.map((e: any) => e.action);
      expect(log).toEqual(expect.arrayContaining(['jugador.ajustar_saldo', 'jugador.suspender', 'jugador.reactivar']));
    } finally {
      await app.close();
    }
  });
});

describe('jugadores por juego', () => {
  it('cuenta jugadores distintos de los últimos 15 minutos, sin nombres', async () => {
    const { app } = await makeApp();
    try {
      const a = await login(app, 'demo');
      const b = await login(app, 'otro');
      const before = (await app.inject({ method: 'GET', url: '/api/games/activity' })).json();
      expect(before.games.dados).toBe(0);
      expect(before.total).toBe(0);
      for (const c of [a, b]) {
        await fund(c, 10_000);
        const r = await c.post('/api/games/dados/roll', { amount: 1000, bet: { type: 'seven' } });
        expect(r.status).toBe(200);
      }
      await a.post('/api/games/dados/roll', { amount: 1000, bet: { type: 'seven' } });
      const real = clock.now;
      let shift = 20_000; // pasa la caché de 15 segundos
      clock.now = () => real() + shift;
      const after = (await app.inject({ method: 'GET', url: '/api/games/activity' })).json();
      expect(after.games.dados).toBe(2);
      expect(after.total).toBe(2);
      expect(JSON.stringify(after)).not.toMatch(/Tomás|demo|otro|user/);
      shift = 20_000 + 16 * 60_000;
      expect((await app.inject({ method: 'GET', url: '/api/games/activity' })).json().games.dados).toBe(0);
    } finally {
      clock.now = () => Date.now();
      await app.close();
    }
  });
});
