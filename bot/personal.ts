/**
 * Canal personal de cada jugador vinculado: privado, lo ven el jugador, el staff y el bot.
 * Se reconoce por la marca [vb:<id de Discord>] en el tema del canal, así el bot no guarda nada aparte.
 */
import { ChannelType, OverwriteType, PermissionFlagsBits, type CategoryChannel, type Guild, type GuildBasedChannel, type TextChannel } from 'discord.js';
import type { BotConfig } from './config.js';

/** Discord no deja más de 50 canales por categoría: al llenarse se abre otra igual a continuación. */
const CATEGORY_MAX = 50;
const CLOSED = 'cerrado-';
const mark = (discordId: string) => `[vb:${discordId}]`;
const MARK_RE = /\[vb:(\d{17,20})\]/;

const P = PermissionFlagsBits;
const PLAYER_ALLOW = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.UseApplicationCommands, P.AttachFiles, P.EmbedLinks, P.AddReactions];
const STAFF_ALLOW = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.UseApplicationCommands, P.AttachFiles, P.EmbedLinks, P.AddReactions, P.ManageMessages];
const BOT_ALLOW = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks, P.ManageChannels, P.ManageRoles];

const isText = (c: GuildBasedChannel | null | undefined): c is TextChannel => !!c && c.type === ChannelType.GuildText;

/** Dueño de un canal personal (o null si el canal no es uno). */
export function ownerOf(channel: GuildBasedChannel | null | undefined): string | null {
  if (!isText(channel) || !channel.topic) return null;
  return MARK_RE.exec(channel.topic)?.[1] ?? null;
}

export function findPersonal(guild: Guild, discordId: string): TextChannel | null {
  const m = mark(discordId);
  const c = guild.channels.cache.find((x) => isText(x) && !!x.topic?.includes(m));
  return (c as TextChannel | undefined) ?? null;
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'jugador';

/** Categoría con lugar: la configurada o una de sus continuaciones ("Nombre 2", "Nombre 3"...), que se crea si hace falta. */
async function categoryWithRoom(guild: Guild, cfg: BotConfig): Promise<CategoryChannel | null> {
  const base = cfg.personalCategoryId ? guild.channels.cache.get(cfg.personalCategoryId) : null;
  if (!base || base.type !== ChannelType.GuildCategory) return null;
  const used = (cat: CategoryChannel) => guild.channels.cache.filter((c) => c.parentId === cat.id).size;
  if (used(base) < CATEGORY_MAX) return base;
  for (let n = 2; n <= 10; n++) {
    const name = `${base.name} ${n}`;
    const cat = guild.channels.cache.find((c): c is CategoryChannel => c.type === ChannelType.GuildCategory && c.name === name);
    if (cat && used(cat) < CATEGORY_MAX) return cat;
    if (!cat) {
      return guild.channels.create({
        name, type: ChannelType.GuildCategory, position: base.position + n - 1,
        permissionOverwrites: base.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield })),
        reason: 'Vices Bets: la categoría de canales personales está llena',
      });
    }
  }
  return null;
}

/**
 * Devuelve el canal personal del jugador, creándolo si no existe o reabriéndolo si se había cerrado.
 * created = true si es nuevo (para mandar la bienvenida).
 */
export async function ensurePersonal(guild: Guild, cfg: BotConfig, user: { id: string; username: string }, playerName: string): Promise<{ channel: TextChannel; created: boolean; reopened: boolean } | null> {
  const existing = findPersonal(guild, user.id);
  if (existing) {
    const reopened = existing.name.startsWith(CLOSED) || !existing.permissionOverwrites.cache.has(user.id);
    if (reopened) {
      await existing.permissionOverwrites.edit(user.id, Object.fromEntries(PLAYER_ALLOW.map((p) => [permName(p), true])), { type: OverwriteType.Member, reason: 'Vices Bets: volvió a vincular' });
      if (existing.name.startsWith(CLOSED)) await existing.setName(existing.name.slice(CLOSED.length));
    }
    return { channel: existing, created: false, reopened };
  }
  const parent = await categoryWithRoom(guild, cfg);
  if (!parent) return null;
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const channel = await guild.channels.create({
    name: `vb-${slug(user.username)}`,
    type: ChannelType.GuildText,
    parent: parent.id,
    topic: `Canal personal de Vices Bets de ${playerName}. Solo lo ven vos y el staff. ${mark(user.id)}`,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
      { id: user.id, type: OverwriteType.Member, allow: PLAYER_ALLOW },
      ...cfg.staffRoleIds.map((id) => ({ id, type: OverwriteType.Role, allow: STAFF_ALLOW })),
      { id: me.id, type: OverwriteType.Member, allow: BOT_ALLOW },
    ],
    reason: 'Vices Bets: canal personal al vincular',
  });
  return { channel, created: true, reopened: false };
}

/** Al desvincular: el jugador deja de verlo; el staff conserva el historial. Se reabre si vuelve a vincular. */
export async function closePersonal(guild: Guild, discordId: string): Promise<TextChannel | null> {
  const c = findPersonal(guild, discordId);
  if (!c) return null;
  await c.permissionOverwrites.delete(discordId, 'Vices Bets: desvinculó la cuenta').catch(() => null);
  if (!c.name.startsWith(CLOSED)) await c.setName(`${CLOSED}${c.name}`.slice(0, 100)).catch(() => null);
  return c;
}

/** Nombre de la clave (ViewChannel...) de un permiso, para permissionOverwrites.edit. */
function permName(bit: bigint): keyof typeof PermissionFlagsBits {
  return (Object.keys(P) as (keyof typeof P)[]).find((k) => P[k] === bit)!;
}
