import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { WEB_ROOT } from '../server/config.js';

/**
 * Configuración del bot. Va en web/bot.env (aparte del .env de la web, así el token de Discord
 * no queda en el proceso de la web). Ver bot.env.example.
 */
export interface BotConfig {
  token: string;
  guildId: string;
  apiUrl: string;
  apiSecret: string;
  publicUrl: string;
  staffChannelId: string | null;
  bigWinsChannelId: string | null;
  /** Rol de Discord para cada nivel VIP (1 = el primero). */
  vipRoles: Map<number, string>;
  /** Categoría donde se crea el canal personal de cada jugador que vincula. */
  personalCategoryId: string | null;
  /** Roles del staff: ven y escriben en los canales personales y pueden consultar al jugador desde ahí. */
  staffRoleIds: string[];
  /** Canal de soporte: cada consulta de la web abre un hilo acá. */
  supportChannelId: string | null;
}

const snowflake = (s: string | undefined) => (s && /^\d{17,20}$/.test(s.trim()) ? s.trim() : null);

export function loadBotConfig(): BotConfig {
  const file = resolve(WEB_ROOT, process.env.BOT_ENV_FILE ?? 'bot.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const e = process.env;
  const missing = ['DISCORD_TOKEN', 'DISCORD_GUILD_ID', 'BOT_API_SECRET'].filter((k) => !(e[k] ?? '').trim());
  if (missing.length) throw new Error(`Faltan en bot.env: ${missing.join(', ')} (ver bot.env.example).`);
  if (!snowflake(e.DISCORD_GUILD_ID)) throw new Error('DISCORD_GUILD_ID no es un ID de Discord válido.');
  if (e.BOT_API_SECRET!.trim().length < 32) throw new Error('BOT_API_SECRET tiene que tener al menos 32 caracteres (el mismo que en el .env de la web).');

  const vipRoles = new Map<number, string>();
  for (const part of (e.VIP_ROLE_IDS ?? '').split(',')) {
    const [lvl, id] = part.split(':').map((s) => s.trim());
    const n = Number(lvl);
    if (Number.isInteger(n) && n >= 1 && snowflake(id)) vipRoles.set(n, id!);
  }

  return {
    token: e.DISCORD_TOKEN!.trim(),
    guildId: e.DISCORD_GUILD_ID!.trim(),
    apiUrl: (e.API_URL ?? 'http://127.0.0.1:5174').replace(/\/+$/, ''),
    apiSecret: e.BOT_API_SECRET!.trim(),
    publicUrl: (e.PUBLIC_URL ?? 'http://localhost:5174').replace(/\/+$/, ''),
    staffChannelId: snowflake(e.STAFF_CHANNEL_ID),
    bigWinsChannelId: snowflake(e.BIG_WINS_CHANNEL_ID),
    vipRoles,
    personalCategoryId: snowflake(e.PERSONAL_CATEGORY_ID),
    supportChannelId: snowflake(e.SUPPORT_CHANNEL_ID),
    staffRoleIds: (e.STAFF_ROLE_IDS ?? '').split(',').map((x) => snowflake(x)).filter((x): x is string => !!x),
  };
}
