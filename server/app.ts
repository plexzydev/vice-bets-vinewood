import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { Ajv } from 'ajv';
import sjson from 'secure-json-parse';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WEB_ROOT, type Config } from './config.js';
import { SqliteDriver, type SqlDriver } from './db/driver.js';
import { migrate } from './db/schema.js';
import { seedSettings } from './settings.js';
import { guard } from './security/session.js';
import { sha256hex } from './security/tokens.js';
import { AppError, Errors } from './errors.js';
import { MockVwrp } from './vwrp/mock.js';
import { HttpVwrp } from './vwrp/http.js';
import { VwrpPublic } from './vwrp/public.js';
import type { VwrpProvider } from './vwrp/types.js';
import type { AppCtx } from './context.js';
import { DEFAULT_REEL_STRIP, isValidStrip, type SlotSymbol } from '../shared/games/slots.js';
import { registerAuth } from './routes/auth.js';
import { registerWallet } from './routes/wallet.js';
import { registerInfo } from './routes/info.js';
import { registerAdmin, registerVipGrants } from './routes/admin.js';
import { registerProfile } from './profile.js';
import { registerSponsors } from './sponsors.js';
import { registerSupport } from './support.js';
import { registerDiscord } from './discord.js';
import { getBonus } from './wallet.js';
import { registerSimpleGames } from './games/simple.js';
import { registerMultiStepGames } from './games/multistep.js';
import { registerCrash, startCrashSweeper } from './games/crash.js';

export interface BuildOptions {
  db?: SqlDriver;
  provider?: VwrpProvider;
  fetchImpl?: typeof fetch;
  /** Montar Vite en modo desarrollo (solo `npm run dev`). */
  vite?: boolean;
  logger?: boolean;
  /** Solo para el simulador de juegos (scripts/simulate-games.ts): sin límites de pedidos. Nunca se activa por configuración. */
  noRateLimit?: boolean;
}

/** Lee la tira de símbolos del tragamonedas de manifest.json (la misma que usa la animación). */
export function loadSlotStrip(assetsDir: string): SlotSymbol[] {
  try {
    const m = JSON.parse(readFileSync(resolve(assetsDir, 'models/manifest.json'), 'utf8'));
    if (isValidStrip(m?.slot?.reelStrip)) return m.slot.reelStrip;
  } catch {
    /* sin manifest: tira por defecto */
  }
  return DEFAULT_REEL_STRIP;
}

export async function buildApp(cfg: Config, opts: BuildOptions = {}): Promise<FastifyInstance> {
  const dev = cfg.env === 'development';
  const app = Fastify({
    logger: opts.logger === false ? false : { level: cfg.env === 'test' ? 'silent' : cfg.env === 'production' ? 'info' : 'warn', redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]'],
      // Reglas de VW-RP: no se guardan IPs de los visitantes (los registros no las incluyen).
      serializers: { req: (r: { method: string; url: string }) => ({ method: r.method, url: r.url.split('?')[0] }) } },
    // Fastify acepta un número (saltos de proxy) aunque su tipo no lo diga.
    trustProxy: cfg.trustProxy as boolean | string,
    // Un pedido tiene 30 s para llegar entero (evita conexiones que mandan de a poquito para trabar el servidor).
    requestTimeout: 30_000,
    bodyLimit: 32 * 1024,
    genReqId: () => randomUUID(),
  });

  // ---------- Validación estricta: en el cuerpo no se convierten tipos ni se aceptan campos extra ----------
  const ajvBody = new Ajv({ coerceTypes: false, removeAdditional: false, useDefaults: false, allErrors: false, strict: false });
  const ajvQuery = new Ajv({ coerceTypes: true, removeAdditional: false, useDefaults: false, allErrors: false, strict: false });
  app.setValidatorCompiler(({ schema, httpPart }) => (httpPart === 'body' ? ajvBody : ajvQuery).compile(schema));

  // Solo JSON (con protección contra contaminación de prototipos). Se guarda el texto crudo para verificar firmas.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    try {
      (req as any).rawBody = body;
      done(null, body === '' ? {} : sjson.parse(body as string, undefined, { protoAction: 'error', constructorAction: 'error' }));
    } catch {
      done(Errors.badRequest('json_invalido', 'El cuerpo del pedido no es JSON válido.'), undefined);
    }
  });

  // ---------- Errores: nunca se filtran detalles internos ----------
  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    if (err.validation) return reply.code(400).send({ error: { code: 'datos_invalidos', message: 'Los datos enviados no son válidos.' } });
    const status = Number(err.statusCode);
    if (status === 429) return reply.code(429).send({ error: { code: 'demasiados_pedidos', message: 'Demasiados pedidos. Esperá un momento.' } });
    if (status === 413) return reply.code(413).send({ error: { code: 'muy_grande', message: 'El pedido es demasiado grande.' } });
    if (status === 415) return reply.code(415).send({ error: { code: 'formato', message: 'Formato no admitido.' } });
    if (status >= 400 && status < 500) return reply.code(status).send({ error: { code: 'pedido_invalido', message: 'Pedido inválido.' } });
    req.log.error({ err }, 'error interno');
    return reply.code(500).send({ error: { code: 'error_interno', message: 'Ocurrió un error. Probá de nuevo.' } });
  });

  // ---------- Cabeceras de seguridad ----------
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // 'wasm-unsafe-eval': el decodificador meshopt de los modelos usa WebAssembly (no habilita eval de JS).
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: dev ? ["'self'", "'unsafe-inline'"] : ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: dev ? ["'self'", 'blob:', 'ws://localhost:*', 'ws://127.0.0.1:*'] : ["'self'", 'blob:'],
        mediaSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        workerSrc: ["'self'", 'blob:'],
        manifestSrc: ["'self'"],
        ...(cfg.env === 'production' ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    hsts: cfg.env === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    if (String(_req.url).startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  await app.register(cookie);
  if (!opts.noRateLimit) await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    allowList: (req) => !String(req.url).startsWith('/api/'),
  });

  // ---------- Pedidos que cambian algo: mismo origen y cabecera propia (fuerza preflight CORS) ----------
  app.addHook('onRequest', async (req) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    if (!String(req.url).startsWith('/api/')) throw Errors.notFound();
    if (req.url === '/api/vwrp/webhook') return; // de servidor a servidor, firmado
    if (String(req.url).startsWith('/api/bot/')) return; // del bot, desde la misma máquina y con clave (ver discord.ts)
    if (req.headers.origin !== cfg.publicOrigin) throw Errors.forbidden('Origen no permitido.');
    if (req.headers['x-requested-with'] !== 'vices-bets') throw Errors.forbidden('Pedido no permitido.');
  });

  // ---------- Servicios ----------
  const db = opts.db ?? new SqliteDriver(cfg.dbPath);
  await migrate(db);
  // Reglas de VW-RP: no se conservan IPs de visitantes (limpia las que hubieran quedado de versiones anteriores).
  await db.run("UPDATE sessions SET ip = NULL WHERE ip IS NOT NULL");
  await db.run("UPDATE audit_log SET ip = NULL WHERE ip IS NOT NULL");
  await seedSettings(db);
  // Solo es admin quien está en la configuración (ADMIN_ACCOUNT_IDS / ADMIN_DISCORD_IDS): a cualquier otro se le quita al arrancar.
  {
    const acc = [...cfg.adminAccountIds, ...cfg.ownerAccountIds], dc = cfg.adminDiscordIds;
    const inList = (col: string, xs: string[]) => (xs.length ? `${col} IN (${xs.map(() => "?").join(", ")})` : "0");
    await db.run(`UPDATE users SET role = 'player' WHERE role = 'admin' AND NOT (${inList("account_id", acc)} OR (discord_id IS NOT NULL AND ${inList("discord_id", dc)}))`, [...acc, ...dc]);
  }
  // Versiones anteriores juntaban todos los personajes en un usuario "cuenta": esas sesiones se cierran para que el jugador elija personaje.
  await db.run("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE character_id = 'cuenta')");
  let provider = opts.provider;
  if (!provider) {
    if (cfg.provider === 'mock') {
      await MockVwrp.seed(db, cfg.mockAccounts);
      provider = new MockVwrp(db);
    } else {
      provider = new HttpVwrp({
        apiBase: cfg.vwrpApiBase, oauthBase: cfg.vwrpOauthBase, clientId: cfg.vwrpClientId, clientSecret: cfg.vwrpClientSecret,
        redirectUri: `${cfg.publicOrigin}/api/auth/callback`, paymentReturnUri: `${cfg.publicOrigin}/billetera`, fetchImpl: opts.fetchImpl,
      });
    }
  }
  const keyGenerator = (req: any) => {
    const c = req.cookies?.[cfg.cookieName];
    return c ? 's:' + sha256hex(c).slice(0, 32) : 'ip:' + req.ip;
  };
  const ctx: AppCtx = {
    db, cfg, provider,
    pub: new VwrpPublic(cfg.vwrpApiBase, cfg.fetchPublicApi, opts.fetchImpl),
    slotStrip: loadSlotStrip(cfg.assetsDir),
    auth: guard(db, cfg),
    authRead: guard(db, cfg, { csrf: false }),
    admin: guard(db, cfg, { admin: true }),
    betLimit: { max: 300, timeWindow: '1 minute', keyGenerator },
  };

  registerInfo(app, ctx);
  registerAuth(app, ctx);
  registerWallet(app, ctx);
  registerAdmin(app, ctx);
  registerProfile(app, ctx);
  registerSponsors(app, ctx);
  registerSupport(app, ctx);
  registerVipGrants(app, ctx);
  registerDiscord(app, ctx);
  registerSimpleGames(app, ctx);
  registerMultiStepGames(app, ctx);
  registerCrash(app, ctx);

  // Las respuestas que traen el saldo del jugador traen también su saldo de bono (solo para apostar).
  const withBonus = /^\/api\/(games\/|wallet|me$|me\?|shop)/;
  app.addHook('preSerialization', async (req, _reply, payload: unknown) => {
    if (!req.user || !payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
    const p = payload as Record<string, unknown>;
    if (typeof p.balance !== 'number' || 'bonus' in p || !withBonus.test(String(req.url))) return payload;
    return { ...p, bonus: await getBonus(db, req.user.id) };
  });
  const stopSweeper = startCrashSweeper(db);

  // ---------- Modelos, miniaturas y texturas (solo lectura, solo estos tipos de archivo) ----------
  if (existsSync(cfg.assetsDir)) {
    await app.register(fastifyStatic, {
      root: cfg.assetsDir,
      prefix: '/assets/',
      decorateReply: false,
      dotfiles: 'deny',
      index: false,
      list: false,
      cacheControl: true,
      maxAge: dev ? 0 : '1h',
      allowedPath: (p) => /^\/?(models|models\/sd|thumbs|textures)\/[A-Za-z0-9_-]+\.(glb|png|jpg|webp|json|ktx2)$/.test(p),
    });
  }

  // ---------- Frontend ----------
  const clientDist = resolve(WEB_ROOT, 'dist/client');
  if (opts.vite) {
    const { createServer } = await import('vite');
    const middie = (await import('@fastify/middie')).default;
    await app.register(middie);
    const vite = await createServer({ configFile: resolve(WEB_ROOT, 'vite.config.ts'), server: { middlewareMode: true, hmr: { port: cfg.port + 10000 } }, appType: 'spa' });
    app.use((req: any, res: any, next: any) => (req.url.startsWith('/api/') || req.url.startsWith('/assets/') ? next() : vite.middlewares(req, res, next)));
    app.addHook('onClose', async () => vite.close());
  } else if (existsSync(clientDist)) {
    await app.register(fastifyStatic, { root: clientDist, prefix: '/', wildcard: false, index: ['index.html'], maxAge: '1h', immutable: false });
    const indexHtml = readFileSync(resolve(clientDist, 'index.html'));
    app.setNotFoundHandler((req, reply) => {
      // La app de una sola página solo responde rutas "limpias"; un archivo que no existe es un 404.
      const path = req.url.split('?')[0];
      const notPage = /\.[A-Za-z0-9]+$/.test(path) || path.includes('..') || path.includes('%');
      if (req.method !== 'GET' || notPage || req.url.startsWith('/api/') || req.url.startsWith('/assets/')) return reply.code(404).send({ error: { code: 'no_encontrado', message: 'No encontrado.' } });
      return reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-cache').send(indexHtml);
    });
  }
  if (!existsSync(clientDist) || opts.vite) {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'no_encontrado', message: 'No encontrado.' } }));
  }

  app.addHook('onClose', async () => {
    stopSweeper();
    if (!opts.db) await db.close();
  });
  return app;
}
