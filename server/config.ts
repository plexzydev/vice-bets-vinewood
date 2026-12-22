import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Carpeta web/ (sirve tanto con tsx como compilado en dist/server/server). */
export const WEB_ROOT = existsSync(resolve(here, '../package.json')) ? resolve(here, '..') : resolve(here, '../../..');

export interface Config {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  publicOrigin: string;
  dbPath: string;
  sessionSecret: string;
  cookieSecure: boolean;
  cookieName: string;
  /** false, cantidad de proxies delante (1 = nginx/Caddy) o lista de IPs del proxy. "true" se toma como 1. */
  trustProxy: boolean | number | string;
  assetsDir: string;
  vwrpApiBase: string;
  provider: 'mock' | 'http';
  mockAccounts: string;
  adminAccountIds: string[];
  /** IDs de Discord con rol admin. Junto con adminAccountIds, nadie más es admin (se revisa en cada ingreso y al arrancar). */
  adminDiscordIds: string[];
  /** Cuentas de VW-RP con rol Dueño: son admin y además pueden actuar sobre su propia cuenta y sobre otros dueños. Un admin común no puede tocar a un dueño. */
  ownerAccountIds: string[];
  vwrpClientId: string;
  vwrpClientSecret: string;
  vwrpWebhookSecret: string;
  vwrpOauthBase: string;
  fetchPublicApi: boolean;
  /** Clave compartida con el bot de Discord (vacía = bot apagado). */
  botApiSecret: string;
  /** Invitación al Discord del casino, para mostrarla en el perfil (opcional). */
  discordInvite: string;
}

export class ConfigError extends Error {}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const envFile = resolve(WEB_ROOT, '.env');
  if (existsSync(envFile) && process.env.VB_SKIP_ENV_FILE !== '1') process.loadEnvFile(envFile);
  const e = process.env;
  const env = (e.NODE_ENV === 'production' ? 'production' : e.NODE_ENV === 'test' ? 'test' : 'development') as Config['env'];
  const port = Number(e.PORT ?? 5174);
  const cfg: Config = {
    env,
    host: e.HOST ?? '127.0.0.1',
    port,
    publicOrigin: e.PUBLIC_ORIGIN ?? `http://localhost:${port}`,
    dbPath: resolve(WEB_ROOT, e.DB_PATH ?? 'data/vices.db'),
    sessionSecret: e.SESSION_SECRET ?? '',
    cookieSecure: e.COOKIE_SECURE !== 'false',
    cookieName: env === 'production' ? '__Host-vb_sid' : 'vb_sid',
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    assetsDir: resolve(WEB_ROOT, e.ASSETS_DIR ?? '../assets'),
    vwrpApiBase: e.VWRP_API_BASE ?? 'https://ucp.vw-rp.com/api/v1',
    // auto (o vacío): VW-RP de verdad apenas estén las claves de la aplicación; si no, cuentas de prueba.
    provider: e.VWRP_PROVIDER === 'http' ? 'http' : e.VWRP_PROVIDER === 'mock' ? 'mock' : e.VWRP_CLIENT_ID && e.VWRP_CLIENT_SECRET ? 'http' : 'mock',
    mockAccounts: e.MOCK_ACCOUNTS ?? '',
    adminAccountIds: (e.ADMIN_ACCOUNT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    adminDiscordIds: (e.ADMIN_DISCORD_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    ownerAccountIds: (e.OWNER_ACCOUNT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    vwrpClientId: e.VWRP_CLIENT_ID ?? '',
    vwrpClientSecret: e.VWRP_CLIENT_SECRET ?? '',
    vwrpWebhookSecret: e.VWRP_WEBHOOK_SECRET ?? '',
    vwrpOauthBase: e.VWRP_OAUTH_BASE ?? 'https://ucp.vw-rp.com',
    fetchPublicApi: e.VWRP_PUBLIC_API !== 'off',
    botApiSecret: (e.BOT_API_SECRET ?? '').trim(),
    discordInvite: /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+$/.test(e.DISCORD_INVITE ?? '') ? e.DISCORD_INVITE! : '',
    ...overrides,
  };
  validate(cfg);
  return cfg;
}

function validate(c: Config) {
  if (!c.sessionSecret || c.sessionSecret.length < 32) throw new ConfigError('SESSION_SECRET tiene que tener al menos 32 caracteres (ver .env.example).');
  if (c.provider === 'http' && (!c.vwrpClientId || !c.vwrpClientSecret)) throw new ConfigError('Con VWRP_PROVIDER=http faltan VWRP_CLIENT_ID y VWRP_CLIENT_SECRET (se sacan al registrar la aplicación en el panel de VW-RP, sección Desarrolladores).');
  if (c.botApiSecret && c.botApiSecret.length < 32) throw new ConfigError('BOT_API_SECRET tiene que tener al menos 32 caracteres (o dejarse vacío si no se usa el bot).');
  if (c.env === 'production') {
    if (c.provider === 'mock') throw new ConfigError('En producción no se puede usar el proveedor de prueba (VWRP_PROVIDER=mock).');
    if (!c.cookieSecure) throw new ConfigError('En producción la cookie de sesión tiene que ser Secure.');
    if (!c.publicOrigin.startsWith('https://')) throw new ConfigError('En producción PUBLIC_ORIGIN tiene que ser https://.');
    if (!c.vwrpClientId || !c.vwrpClientSecret) throw new ConfigError('Faltan las claves de la aplicación de VW-RP (VWRP_CLIENT_ID, VWRP_CLIENT_SECRET).');
  }
}

export function parseTrustProxy(v: string | undefined): boolean | number | string {
  const s = (v ?? '').trim();
  if (!s || s === 'false' || s === '0') return false;
  if (s === 'true') return 1; // nunca "confiar en todo": el visitante podría inventar su IP y saltarse los límites
  if (/^\d+$/.test(s)) return Math.min(Number(s), 5);
  return s; // IPs o rangos del proxy, separados por coma
}
