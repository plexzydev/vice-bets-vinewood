import type { FastifyInstance } from 'fastify';
import { loadConfig, type Config } from '../server/config.js';
import { buildApp } from '../server/app.js';
import { SqliteDriver } from '../server/db/driver.js';
import type { VwrpProvider } from '../server/vwrp/types.js';

export const ORIGIN = 'http://localhost:5174';
export const PASSWORDS = { demo: 'demo-pass-123', admin: 'admin-pass-456', otro: 'otro-pass-789' };

export async function makeApp(over: Partial<Config> = {}, provider?: VwrpProvider) {
  process.env.VB_SKIP_ENV_FILE = '1';
  const cfg = loadConfig({
    env: 'test',
    sessionSecret: 'test-secret-'.padEnd(48, 'x'),
    dbPath: ':memory:',
    publicOrigin: ORIGIN,
    mockAccounts: `demo|${PASSWORDS.demo}|Tomás Ríos|1000000;admin|${PASSWORDS.admin}|Valentina Sosa|1000000;otro|${PASSWORDS.otro}|Lucía Paz|500000`,
    adminAccountIds: ['mock-2'],
    fetchPublicApi: false,
    provider: 'mock',
    ...over,
  });
  const db = new SqliteDriver(':memory:');
  const app = await buildApp(cfg, { db, logger: false, provider });
  return { app, db, cfg };
}

export interface Client {
  cookie: string;
  csrf: string;
  post: (url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;
  get: (url: string) => Promise<{ status: number; json: any }>;
  patch: (url: string, body?: unknown) => Promise<{ status: number; json: any }>;
  put: (url: string, body?: unknown) => Promise<{ status: number; json: any }>;
}

const mutating = { origin: ORIGIN, 'x-requested-with': 'vices-bets', 'content-type': 'application/json' };

export async function login(app: FastifyInstance, username: keyof typeof PASSWORDS): Promise<Client> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: mutating, payload: { username, password: PASSWORDS[username] } });
  if (res.statusCode !== 200) throw new Error(`login ${res.statusCode} ${res.body}`);
  const setCookie = String(res.headers['set-cookie']);
  const cookie = setCookie.split(';')[0];
  const me = (await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json();
  const csrf = me.csrf as string;
  const send = async (method: 'POST' | 'PATCH' | 'PUT', url: string, body: unknown = {}, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method, url, headers: { ...mutating, cookie, 'x-csrf-token': csrf, ...headers }, payload: JSON.stringify(body) });
    return { status: r.statusCode, json: r.body ? JSON.parse(r.body) : null };
  };
  return {
    cookie, csrf,
    post: (url, body, headers) => send('POST', url, body, headers),
    patch: (url, body) => send('PATCH', url, body),
    put: (url, body) => send('PUT', url, body),
    get: async (url) => {
      const r = await app.inject({ method: 'GET', url, headers: { cookie } });
      return { status: r.statusCode, json: r.body ? JSON.parse(r.body) : null };
    },
  };
}

export async function fund(c: Client, amount: number) {
  const r = await c.post('/api/wallet/deposit', { amount });
  if (r.status !== 200) throw new Error(`deposit ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.balance as number;
}

/** Números aleatorios para simular sin pasar por HMAC. */
export function rng(): () => number {
  return Math.random;
}
