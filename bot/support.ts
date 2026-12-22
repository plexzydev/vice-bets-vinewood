/**
 * Soporte en Discord: cada consulta de la web tiene un hilo en el canal de soporte.
 * - El mensaje de arriba resume la consulta (jugador, tema, apuesta, saldo, estado) y tiene los botones.
 * - Todo lo que se escribe en la consulta (jugador, staff, notas internas) se copia en el hilo.
 * - Desde los botones el staff responde, deja notas internas y cierra o reabre; queda guardado en la web.
 * Lo que el staff charla en el hilo con mensajes comunes queda solo en Discord (el jugador no lo ve).
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle,
  type ButtonInteraction, type Client, type ForumChannel, type Guild, type ModalSubmitInteraction, type TextChannel, type ThreadChannel,
} from 'discord.js';
import type { BotConfig } from './config.js';
import type { Api, BotEvent } from './api.js';
import { findPersonal } from './personal.js';

interface Ticket {
  id: number; category: string; categoryName: string; subject: string; status: 'abierto' | 'respondido' | 'cerrado'; createdAt: number; threadId: string | null;
  player: { userId: number; name: string; username: string; characterId: string; discordId: string | null };
  bet: { id: number; game: string; amount: number; payout: number; status: string } | null;
  balance: number; bonus: number;
  messages: { id: number; system?: boolean; fromStaff: boolean; internal: boolean; body: string; at: number; author: string }[];
}

const STATUS_NAME = { abierto: 'Esperando respuesta', respondido: 'Respondida', cerrado: 'Cerrada' } as const;
const STATUS_COLOR = { abierto: 0xe8c766, respondido: 0x1f8a5b, cerrado: 0x6b7280 } as const;
const C_PLAYER = 0x3b82f6, C_STAFF = 0x1f8a5b, C_NOTE = 0xd97706, C_INFO = 0x6b7280;
const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const when = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function makeSupport(o: {
  client: Client; api: Api; cfg: BotConfig; guild: () => Guild | null; gameName: (id: string) => string;
  isStaff: (i: ButtonInteraction | ModalSubmitInteraction) => boolean; poll: () => void;
}) {
  const { client, api, cfg } = o;
  const EPHEMERAL = MessageFlags.Ephemeral;

  async function supportChannel(): Promise<TextChannel | ForumChannel | null> {
    if (!cfg.supportChannelId) return null;
    const c = await client.channels.fetch(cfg.supportChannelId).catch(() => null);
    if (c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildForum)) return c as TextChannel | ForumChannel;
    return null;
  }

  function summary(t: Ticket) {
    const g = o.guild();
    const personal = t.player.discordId && g ? findPersonal(g, t.player.discordId) : null;
    const e = new EmbedBuilder().setColor(STATUS_COLOR[t.status]).setTitle(clip(`Consulta #${t.id} · ${t.subject}`, 256))
      .addFields(
        { name: 'Jugador', value: `${t.player.name} (@${t.player.username})\nPersonaje ID ${t.player.characterId}`, inline: true },
        { name: 'Discord', value: t.player.discordId ? `<@${t.player.discordId}>${personal ? `\n${personal}` : ''}` : 'Sin vincular', inline: true },
        { name: 'Estado', value: STATUS_NAME[t.status], inline: true },
        { name: 'Tema', value: t.categoryName, inline: true },
        { name: 'Saldo', value: `${money(t.balance)}${t.bonus ? `\n+ ${money(t.bonus)} de bono` : ''}`, inline: true },
        ...(t.bet ? [{ name: 'Apuesta', value: `#${t.bet.id} · ${o.gameName(t.bet.game)}\n${money(t.bet.amount)} → ${money(t.bet.payout)} (${t.bet.status})`, inline: true }] : []),
      )
      .setFooter({ text: 'Responder y Nota interna quedan guardados en la web. Lo que se escribe en el hilo con mensajes comunes no le llega al jugador.' })
      .setTimestamp(t.createdAt);
    const closed = t.status === 'cerrado';
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`sp:reply:${t.id}`).setLabel('Responder').setStyle(ButtonStyle.Primary).setDisabled(closed),
      new ButtonBuilder().setCustomId(`sp:note:${t.id}`).setLabel('Nota interna').setStyle(ButtonStyle.Secondary),
      closed
        ? new ButtonBuilder().setCustomId(`sp:open:${t.id}`).setLabel('Reabrir').setStyle(ButtonStyle.Success)
        : new ButtonBuilder().setCustomId(`sp:close:${t.id}`).setLabel('Cerrar').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setLabel('Abrir en la web').setStyle(ButtonStyle.Link).setURL(`${cfg.publicUrl}/admin/soporte/${t.id}`),
    );
    return { embeds: [e], components: [row] };
  }

  function messageEmbed(m: { system?: boolean; fromStaff: boolean; internal: boolean; body: string; author: string; at?: number }) {
    const title = m.system ? 'Aviso automático (lo ve el jugador)' : m.internal ? `Nota interna de ${m.author} (el jugador no la ve)` : m.fromStaff ? `Respuesta de ${m.author}` : `${m.author} (jugador)`;
    const e = new EmbedBuilder().setColor(m.internal ? C_NOTE : m.fromStaff ? C_STAFF : C_PLAYER).setAuthor({ name: clip(title, 256) }).setDescription(clip(m.body, 4000));
    if (m.at) e.setTimestamp(m.at);
    return e;
  }

  const info = (text: string) => ({ embeds: [new EmbedBuilder().setColor(C_INFO).setDescription(text)] });

  async function threadOf(t: Ticket): Promise<ThreadChannel | null> {
    if (!t.threadId) return null;
    const c = await client.channels.fetch(t.threadId).catch(() => null);
    return c && c.isThread() ? c : null;
  }

  /** Una sola creación a la vez por consulta (al arrancar se cruzan los avisos con las consultas viejas). */
  const inFlight = new Map<number, Promise<{ thread: ThreadChannel; ticket: Ticket; created: boolean } | null>>();
  function ensureThread(ticketId: number) {
    const running = inFlight.get(ticketId);
    if (running) return running.then(async (r) => (r ? { ...r, created: false, ticket: (await api.get<{ ticket: Ticket }>(`/api/bot/support/${ticketId}`)).ticket } : null));
    const p = createOrGet(ticketId).finally(() => inFlight.delete(ticketId));
    inFlight.set(ticketId, p);
    return p;
  }

  /** Hilo de la consulta: lo crea (con todos los mensajes hasta ahora) si no existe. */
  async function createOrGet(ticketId: number): Promise<{ thread: ThreadChannel; ticket: Ticket; created: boolean } | null> {
    const { ticket } = await api.get<{ ticket: Ticket }>(`/api/bot/support/${ticketId}`);
    const existing = await threadOf(ticket);
    if (existing) return { thread: existing, ticket, created: false };
    const parent = await supportChannel();
    if (!parent) return null;
    const name = clip(`#${ticket.id} · ${ticket.player.name} · ${ticket.subject}`, 100);
    let thread: ThreadChannel;
    if (parent.type === ChannelType.GuildForum) {
      thread = await parent.threads.create({ name, message: summary(ticket), reason: `Consulta de soporte #${ticket.id}` });
    } else {
      const starter = await parent.send(summary(ticket));
      thread = await starter.startThread({ name, autoArchiveDuration: 10080, reason: `Consulta de soporte #${ticket.id}` });
    }
    for (const m of ticket.messages) await thread.send({ embeds: [messageEmbed(m)] });
    await api.post(`/api/bot/support/${ticket.id}/thread`, { threadId: thread.id });
    if (ticket.status === 'cerrado') await thread.setArchived(true).catch(() => null);
    return { thread, ticket, created: true };
  }

  /** Actualiza el resumen de arriba (estado y botones). */
  async function refreshSummary(thread: ThreadChannel, t: Ticket) {
    const starter = await thread.fetchStarterMessage().catch(() => null);
    await starter?.edit(summary(t)).catch(() => null);
  }

  async function handleEvent(ev: BotEvent): Promise<boolean> {
    const p = ev.payload;
    if (ev.kind === 'support_new') {
      await ensureThread(p.ticketId);
      return true;
    }
    if (ev.kind === 'support_msg') {
      const r = await ensureThread(p.ticketId);
      if (!r || r.created) return true; // recién creado: ya tiene todos los mensajes
      if (r.thread.archived) await r.thread.setArchived(false).catch(() => null);
      await r.thread.send({ embeds: [messageEmbed({ fromStaff: !!p.fromStaff, internal: !!p.internal, body: String(p.body ?? ''), author: String(p.author ?? 'Staff'), at: ev.at })] });
      if (!p.internal) await refreshSummary(r.thread, r.ticket);
      return true;
    }
    if (ev.kind === 'support_status') {
      const r = await ensureThread(p.ticketId);
      if (!r) return true;
      if (r.thread.archived) await r.thread.setArchived(false).catch(() => null);
      const by = p.via === 'discord' ? `${p.by} (desde Discord)` : p.by;
      await r.thread.send(info(p.status === 'cerrado' ? `Consulta cerrada por ${by}.` : `Consulta reabierta por ${by}.`));
      await refreshSummary(r.thread, r.ticket);
      if (p.status === 'cerrado') await r.thread.setArchived(true).catch(() => null);
      return true;
    }
    return false;
  }

  /** Consultas abiertas de antes del bot: se les crea el hilo al arrancar. */
  async function backfill() {
    try {
      const { ids } = await api.get<{ ids: number[] }>('/api/bot/support/sin-hilo');
      for (const id of ids) await ensureThread(id).catch((e) => console.error(`No pude crear el hilo de la consulta ${id}:`, (e as Error).message));
    } catch (e) {
      console.error('Error buscando consultas sin hilo:', (e as Error).message);
    }
  }

  async function onButton(i: ButtonInteraction): Promise<boolean> {
    const m = /^sp:(reply|note|close|open):(\d+)$/.exec(i.customId);
    if (!m) return false;
    const [, action, id] = m;
    if (!o.isStaff(i)) {
      await i.reply({ content: 'Solo el staff puede usar estos botones.', flags: EPHEMERAL });
      return true;
    }
    if (action === 'reply' || action === 'note') {
      const modal = new ModalBuilder().setCustomId(`spm:${action}:${id}`).setTitle(action === 'reply' ? `Responder la consulta #${id}` : `Nota interna en la consulta #${id}`).addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId('body').setLabel(action === 'reply' ? 'Respuesta (la ve el jugador)' : 'Nota (el jugador no la ve)')
            .setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(2000),
        ),
      );
      await i.showModal(modal);
      return true;
    }
    await i.deferReply({ flags: EPHEMERAL });
    try {
      const r = await api.post<{ status: string | null }>(`/api/bot/support/${id}/status`, { actorDiscordId: i.user.id, status: action === 'close' ? 'cerrado' : 'abierto' });
      await i.editReply(r.status ? (action === 'close' ? 'Consulta cerrada.' : 'Consulta reabierta.') : 'La consulta ya estaba así.');
      o.poll();
    } catch (e) {
      await i.editReply(errText(e));
    }
    return true;
  }

  async function onModal(i: ModalSubmitInteraction): Promise<boolean> {
    const m = /^spm:(reply|note):(\d+)$/.exec(i.customId);
    if (!m) return false;
    const [, action, id] = m;
    if (!o.isStaff(i)) {
      await i.reply({ content: 'Solo el staff puede hacer esto.', flags: EPHEMERAL });
      return true;
    }
    await i.deferReply({ flags: EPHEMERAL });
    try {
      await api.post(`/api/bot/support/${id}/reply`, { actorDiscordId: i.user.id, body: i.fields.getTextInputValue('body'), internal: action === 'note' });
      await i.editReply(action === 'reply' ? 'Respuesta enviada: el jugador la ve en la web y le avisamos en Discord.' : 'Nota interna guardada.');
      o.poll();
    } catch (e) {
      await i.editReply(errText(e));
    }
    return true;
  }

  return { handleEvent, backfill, onButton, onModal };
}

function errText(e: unknown) {
  return e instanceof Error && 'status' in e ? e.message : 'Ocurrió un error. Probá de nuevo en un rato.';
}
