/**
 * Bot de Discord de Vices Bets. Corre en la misma VPS que la web y le habla por 127.0.0.1 (ver server/discord.ts).
 * Arranque: node dist/server/bot/index.js (la configuración va en web/bot.env).
 *
 * Cada jugador que vincula tiene su canal personal (ver personal.ts): ahí usa los comandos y los botones,
 * le llegan los avisos y el staff le puede escribir.
 */
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, Client, EmbedBuilder, Events, GatewayIntentBits, MessageFlags, ModalBuilder,
  PermissionFlagsBits, REST, Routes, SlashCommandBuilder, TextInputBuilder, TextInputStyle,
  type ButtonInteraction, type ChatInputCommandInteraction, type Guild, type GuildBasedChannel, type ModalSubmitInteraction,
  type SendableChannels, type TextChannel,
} from 'discord.js';
import { loadBotConfig } from './config.js';
import { ApiError, makeApi, type BotEvent, type MeResponse } from './api.js';
import { closePersonal, ensurePersonal, findPersonal, ownerOf } from './personal.js';
import { makeSupport } from './support.js';
import { vipName } from '../shared/profile.js';
import { FLEECA_URL } from '../shared/withdrawals.js';

const cfg = loadBotConfig();
const api = makeApi(cfg);
const EPHEMERAL = MessageFlags.Ephemeral;
const COLOR = 0x1f8a5b;
const GOLD = 0xe8c766;
const POLL_MS = 4000;
const VIP_SYNC_MS = 10 * 60_000;

const money = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const when = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;
let gameNames = new Map<string, string>();
const gameName = (id: string) => gameNames.get(id) ?? id;

// ---------------- Comandos ----------------
const commands = [
  new SlashCommandBuilder().setName('vincular').setDescription('Vinculá tu cuenta de Vices Bets (el código lo sacás de tu perfil en la web)')
    .addStringOption((o) => o.setName('codigo').setDescription('Código de 8 letras, por ejemplo ABCD-EFGH').setRequired(true).setMaxLength(20)),
  new SlashCommandBuilder().setName('desvincular').setDescription('Desvinculá tu cuenta de Vices Bets de este Discord'),
  new SlashCommandBuilder().setName('saldo').setDescription('Tu saldo, tu bono y tu nivel en Vices Bets'),
  new SlashCommandBuilder().setName('historial').setDescription('Tus últimas 10 jugadas'),
  new SlashCommandBuilder().setName('retiro').setDescription('Cómo van tus últimos retiros'),
  new SlashCommandBuilder().setName('avisos').setDescription('Activá o apagá las menciones cuando llega un aviso a tu canal')
    .addStringOption((o) => o.setName('estado').setDescription('Activar o desactivar').setRequired(true).addChoices({ name: 'activar', value: 'on' }, { name: 'desactivar', value: 'off' })),
  new SlashCommandBuilder().setName('ayuda').setDescription('Qué podés hacer con el bot de Vices Bets'),
  new SlashCommandBuilder().setName('retiros-pendientes').setDescription('Staff: retiros para aprobar o transferir')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
].map((c) => c.toJSON());

/** Comandos que se usan desde el canal personal. */
const PLAYER_COMMANDS = new Set(['saldo', 'historial', 'retiro', 'avisos', 'desvincular']);
/** Los que el staff también puede usar en el canal de un jugador, para ver los datos de ese jugador. */
const STAFF_CAN_SEE = new Set(['saldo', 'historial', 'retiro']);

const client = new Client({ intents: [GatewayIntentBits.Guilds], allowedMentions: { parse: [] } });
let guild: Guild | null = null;

type Reply = string | { content?: string; embeds?: EmbedBuilder[]; components?: ActionRowBuilder<ButtonBuilder>[] };
type AnyInteraction = ChatInputCommandInteraction | ButtonInteraction | ModalSubmitInteraction;

async function reply(i: AnyInteraction, content: Reply) {
  const payload = typeof content === 'string' ? { content } : content;
  if (i.deferred || i.replied) return i.editReply(payload);
  return i.reply({ ...payload, flags: EPHEMERAL });
}

const support = makeSupport({ client, api, cfg, guild: () => guild, gameName, isStaff, poll: () => void poll() });

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Ocurrió un error. Probá de nuevo en un rato.');
const notLinked = () => `No tenés una cuenta vinculada. Entrá a ${cfg.publicUrl}/perfil, tocá **Vincular Discord** y escribí \`/vincular\` con el código.`;
const STATUS: Record<string, string> = { pending: 'Pendiente', completed: 'Pagado', failed: 'Rechazado' };

/** Staff: alguno de los roles de STAFF_ROLE_IDS, o permiso de administrar el servidor. */
function isStaff(i: AnyInteraction): boolean {
  if (i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const roles = i.member?.roles;
  const ids: string[] = !roles ? [] : Array.isArray(roles) ? roles : [...roles.cache.keys()];
  return cfg.staffRoleIds.some((r) => ids.includes(r));
}

// ---------------- Lo que muestra cada comando ----------------
async function saldo(subject: string): Promise<Reply> {
  const me = await api.get<MeResponse>(`/api/bot/me?discordId=${subject}`);
  if (!me.linked) return notLinked();
  const e = new EmbedBuilder().setColor(COLOR).setTitle(me.user!.name)
    .addFields(
      { name: 'Saldo', value: money(me.balance!), inline: true },
      ...(me.bonus ? [{ name: 'Bono para apostar', value: `${money(me.bonus)}\n-# No se retira`, inline: true }] : []),
      { name: 'Nivel', value: vipName(me.vip ?? 0), inline: true },
    );
  if (me.user!.disabled) e.setFooter({ text: 'Cuenta suspendida' });
  return { embeds: [e] };
}

async function historial(subject: string): Promise<Reply> {
  const r = await api.get<{ linked: boolean; bets?: { id: number; game: string; amount: number; payout: number; status: string; createdAt: number }[] }>(`/api/bot/history?discordId=${subject}`);
  if (!r.linked) return notLinked();
  if (!r.bets!.length) return 'Todavía no hay jugadas.';
  const lines = r.bets!.map((b) => {
    if (b.status === 'open') return `#${b.id} · ${gameName(b.game)} · ${money(b.amount)} · en curso`;
    const net = b.payout - b.amount;
    return `#${b.id} · ${gameName(b.game)} · ${money(b.amount)} → ${money(b.payout)} (${net >= 0 ? '+' : '−'}${money(Math.abs(net))}) · ${when(b.createdAt)}`;
  });
  return { embeds: [new EmbedBuilder().setColor(COLOR).setTitle('Últimas jugadas').setDescription(lines.join('\n')).setFooter({ text: `Todas en ${cfg.publicUrl}/perfil/historial` })] };
}

async function retiros(subject: string): Promise<Reply> {
  const me = await api.get<MeResponse>(`/api/bot/me?discordId=${subject}`);
  if (!me.linked) return notLinked();
  if (!me.withdrawals!.length) return 'No hay retiros todavía. Se piden desde la billetera en la web.';
  const lines = me.withdrawals!.map((w) => `#${w.id} · ${money(w.amount)} · **${STATUS[w.status] ?? w.status}**${w.status !== 'pending' ? '' : w.approved ? ' (aprobado, falta la transferencia)' : w.review ? ' (congelado, en revisión)' : ' (lo revisa el staff)'} · ${when(w.createdAt)}`);
  return { embeds: [new EmbedBuilder().setColor(COLOR).setTitle('Retiros').setDescription(lines.join('\n'))] };
}

async function avisos(subject: string, on: boolean): Promise<Reply> {
  try {
    await api.post('/api/bot/notify', { discordId: subject, notify: on });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return notLinked();
    throw e;
  }
  return on ? 'Menciones activadas: cuando llegue un aviso a este canal te vamos a etiquetar.' : 'Menciones apagadas: los avisos siguen llegando a este canal, pero sin etiquetarte.';
}

function ayuda(): Reply {
  return {
    embeds: [new EmbedBuilder().setColor(COLOR).setTitle('Bot de Vices Bets').setDescription([
      '`/vincular` — vinculá tu cuenta con el código de tu perfil. Te creamos un **canal personal** que solo ven vos y el staff. Si es la primera vez, te damos **$500 de bono** para apostar (cuenta de Discord con 30 días o más, uno por cuenta de VW-RP).',
      '',
      '**En tu canal personal:**',
      '`/saldo` — tu saldo, tu bono y tu nivel.',
      '`/historial` — tus últimas jugadas.',
      '`/retiro` — cómo van tus retiros.',
      '`/avisos` — activá o apagá las menciones de los avisos.',
      '`/desvincular` — desvinculá tu cuenta.',
      'Ahí te avisamos cuando se acredita un depósito, se paga un retiro o el staff responde tu consulta, y podés escribirle al staff directamente.',
      '',
      `Para jugar, depositar o retirar: ${cfg.publicUrl}`,
    ].join('\n'))],
  };
}

/** Botones fijos del canal personal. */
function panelRow() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('pv:saldo').setLabel('Saldo').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('pv:historial').setLabel('Historial').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('pv:retiro').setLabel('Retiros').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('pv:avisos').setLabel('Menciones').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setLabel('Abrir Vices Bets').setStyle(ButtonStyle.Link).setURL(cfg.publicUrl),
  );
}

async function welcome(channel: TextChannel, discordId: string, name: string, again: boolean) {
  const e = new EmbedBuilder().setColor(COLOR).setTitle(again ? `De nuevo por acá, ${name}` : `Bienvenido a tu canal, ${name}`).setDescription([
    'Este canal es tuyo: solo lo ven vos y el staff de Vices Bets.',
    '',
    '• Usá los botones de abajo o los comandos `/saldo`, `/historial`, `/retiro` y `/avisos`.',
    '• Acá te avisamos cuando se acredita un depósito, se paga un retiro o el staff responde tu consulta.',
    '• Si necesitás algo, escribí acá y te responde el staff.',
  ].join('\n'));
  const msg = await channel.send({ content: `<@${discordId}>`, embeds: [e], components: [panelRow()], allowedMentions: { users: [discordId] } });
  await msg.pin().catch(() => null);
}

/** Canal personal del jugador (lo crea si falta). Manda la bienvenida si es nuevo o se reabrió. */
async function personalFor(user: { id: string; username: string }, playerName: string): Promise<TextChannel | null> {
  if (!guild) return null;
  try {
    const r = await ensurePersonal(guild, cfg, user, playerName);
    if (!r) return null;
    if (r.created || r.reopened) await welcome(r.channel, user.id, playerName, r.reopened);
    return r.channel;
  } catch (e) {
    console.error('No pude crear el canal personal:', (e as Error).message);
    return null;
  }
}

// ---------------- Comandos ----------------
async function onCommand(i: ChatInputCommandInteraction) {
  const me = i.user;
  const owner = ownerOf(i.channel as GuildBasedChannel | null);
  const staff = isStaff(i);

  try {
    if (i.commandName === 'vincular') {
      await i.deferReply({ flags: EPHEMERAL });
      const r = await api.post<{ user: { name: string }; bonus: { granted: number; reason: string; availableAt?: number }; balance: number; bonusBalance: number; vip: number }>(
        '/api/bot/link', { code: i.options.getString('codigo', true), discordId: me.id, discordName: me.username.slice(0, 40) },
      );
      const channel = await personalFor(me, r.user.name);
      const lines = [`Listo: tu Discord quedó vinculado con **${r.user.name}**.`];
      if (r.bonus.reason === 'ok') lines.push(`Te acreditamos **${money(r.bonus.granted)} de bono** para apostar. No se retira: se usa primero en tus apuestas y todo lo que ganes va a tu saldo.`);
      else if (r.bonus.reason === 'cuenta_nueva') lines.push(`El bono de bienvenida es para cuentas de Discord con 30 días o más. Vas a poder cobrarlo ${when(r.bonus.availableAt!)}, volviendo a vincular.`);
      lines.push(channel ? `Tu canal personal es ${channel}: ahí podés consultar todo, te llegan los avisos y te atiende el staff.` : 'Te vamos a avisar por mensaje privado cuando se acredite un depósito, se pague un retiro o el staff te responda.');
      await reply(i, lines.join('\n\n'));
      await syncVipOne(me.id, r.vip);
      return;
    }

    if (i.commandName === 'retiros-pendientes') {
      await i.deferReply({ flags: EPHEMERAL });
      const r = await api.get<{ withdrawals: WithdrawItem[] }>('/api/bot/withdrawals/pending');
      if (!r.withdrawals.length) return void (await reply(i, 'No hay retiros pendientes.'));
      await reply(i, `Hay ${r.withdrawals.length} retiro(s) pendiente(s). Te los mando abajo con los botones (solo los ves vos).`);
      for (const w of r.withdrawals.slice(0, 10)) await i.followUp({ ...withdrawMessage(w), flags: EPHEMERAL });
      return;
    }

    if (i.commandName === 'ayuda') {
      await i.deferReply(owner ? {} : { flags: EPHEMERAL });
      return void (await reply(i, ayuda()));
    }

    if (!PLAYER_COMMANDS.has(i.commandName)) return;

    // Fuera de un canal personal: se manda al jugador a su canal (y se le crea si no lo tiene).
    if (!owner) {
      await i.deferReply({ flags: EPHEMERAL });
      const info = await api.get<MeResponse>(`/api/bot/me?discordId=${me.id}`);
      if (!info.linked) return void (await reply(i, notLinked()));
      const channel = await personalFor(me, info.user!.name);
      if (channel) return void (await reply(i, `Esto se usa en tu canal personal: ${channel}`));
      // Sin canal (el bot no tiene permisos o la categoría no existe): se responde acá, solo para quien lo pidió.
      return void (await reply(i, await run(i, me.id)));
    }

    // En un canal personal: el dueño, o el staff para ver los datos del dueño.
    if (owner !== me.id && !(staff && STAFF_CAN_SEE.has(i.commandName))) {
      await i.reply({ content: staff ? 'Eso solo lo puede hacer el dueño del canal.' : 'Este no es tu canal.', flags: EPHEMERAL });
      return;
    }
    await i.deferReply();
    await reply(i, await run(i, owner));
  } catch (e) {
    await reply(i, errText(e)).catch(() => null);
  }
}

async function run(i: ChatInputCommandInteraction, subject: string): Promise<Reply> {
  switch (i.commandName) {
    case 'saldo': return saldo(subject);
    case 'historial': return historial(subject);
    case 'retiro': return retiros(subject);
    case 'avisos': return avisos(subject, i.options.getString('estado', true) === 'on');
    case 'desvincular': {
      const r = await api.post<{ wasLinked: boolean }>('/api/bot/unlink', { discordId: subject });
      await syncVipOne(subject, 0);
      if (!r.wasLinked) return 'No tenías una cuenta vinculada.';
      // Se cierra un momento después, para que alcance a leer la respuesta.
      setTimeout(() => { void closeChannel(subject, 'Desvinculó su cuenta desde Discord.'); }, 3000);
      return 'Listo, desvinculaste tu cuenta. Este canal se cierra para vos (el staff conserva el historial). Si volvés a vincular, se reabre.';
    }
  }
  return 'Comando desconocido.';
}

async function closeChannel(discordId: string, note: string) {
  if (!guild) return;
  const c = await closePersonal(guild, discordId);
  await c?.send({ embeds: [new EmbedBuilder().setColor(0x6b7280).setDescription(`${note} El jugador ya no ve este canal; se reabre si vuelve a vincular.`)] }).catch(() => null);
}

// ---------------- Botones del canal personal ----------------
async function onPanelButton(i: ButtonInteraction, what: string) {
  const owner = ownerOf(i.channel as GuildBasedChannel | null);
  if (!owner) return void (await i.reply({ content: 'Estos botones funcionan en tu canal personal.', flags: EPHEMERAL }));
  const mine = owner === i.user.id;
  if (!mine && !(isStaff(i) && what !== 'avisos')) {
    return void (await i.reply({ content: isStaff(i) ? 'Eso solo lo puede cambiar el dueño del canal.' : 'Este no es tu canal.', flags: EPHEMERAL }));
  }
  await i.deferReply();
  try {
    let out: Reply;
    if (what === 'saldo') out = await saldo(owner);
    else if (what === 'historial') out = await historial(owner);
    else if (what === 'retiro') out = await retiros(owner);
    else {
      const me = await api.get<MeResponse>(`/api/bot/me?discordId=${owner}`);
      out = me.linked ? await avisos(owner, !me.user!.notify) : notLinked();
    }
    await reply(i, out);
  } catch (e) {
    await reply(i, errText(e));
  }
}

// ---------------- Retiros para el staff ----------------
interface WithdrawItem {
  transferId: number; amount: number; player: string; characterId: string; fleeca: string | null; review: boolean; approved: boolean;
  ticketId: number | null; test: boolean; concept: string; at?: number; total?: number; frozenIds?: number[];
}

/** Mensaje de un retiro para el staff: primero Aprobar o Rechazar; aprobado, los datos para transferirlo. */
function withdrawMessage(w: WithdrawItem) {
  const e = new EmbedBuilder().setColor(w.approved ? COLOR : w.review ? 0xb45309 : GOLD)
    .setTitle(`${w.test ? 'PRUEBA · ' : ''}Retiro #${w.transferId} ${w.approved ? 'aprobado: falta transferir' : w.review ? 'congelado: necesita tu aprobación' : 'para aprobar'}`)
    .addFields(
      { name: 'Personaje', value: `${w.player} (ID ${w.characterId})`, inline: true },
      { name: 'Monto', value: money(w.amount), inline: true },
      { name: 'Cuenta Fleeca', value: w.fleeca ? `\`${w.fleeca}\`` : 'No la cargó', inline: true },
      ...(w.approved ? [{ name: 'Concepto', value: `\`${w.concept}\``, inline: true }] : []),
      ...(w.total && w.total > w.amount ? [{ name: 'Suma de sus retiros', value: `${money(w.total)}${w.frozenIds && w.frozenIds.length > 1 ? ` (congelados: ${w.frozenIds.map((x) => `#${x}`).join(', ')})` : ''}`, inline: true }] : []),
      ...(w.ticketId ? [{ name: 'Consulta', value: `[#${w.ticketId}](${cfg.publicUrl}/admin/soporte/${w.ticketId})`, inline: true }] : []),
    )
    .setDescription([
      ...(w.test ? ['**Es una prueba: no hay que transferir nada y no cambia ningún saldo.**'] : []),
      w.approved
        ? `Transferí desde Fleeca a esa cuenta y tocá **Ya transferí**. Antes de confirmar en el banco, fijate que el titular sea ${w.player}.`
        : 'Si lo aprobás te muestro los datos para la transferencia. Si lo rechazás, el saldo le vuelve.',
    ].join('\n'));
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    w.approved
      ? new ButtonBuilder().setCustomId(`wd:paid:${w.transferId}`).setLabel('Ya transferí').setStyle(ButtonStyle.Success)
      : new ButtonBuilder().setCustomId(`wd:approve:${w.transferId}`).setLabel('Aprobar').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`wd:reject:${w.transferId}`).setLabel('Rechazar').setStyle(ButtonStyle.Danger),
    ...(w.approved ? [new ButtonBuilder().setLabel('Abrir Fleeca').setStyle(ButtonStyle.Link).setURL(FLEECA_URL)] : []),
  );
  return { embeds: [e], components: [row] };
}

/** Deja el mensaje del retiro sin botones y con quién lo resolvió. */
function closedEmbed(original: EmbedBuilder | null, text: string, ok: boolean) {
  const e = original ?? new EmbedBuilder().setTitle('Retiro');
  return e.setColor(ok ? COLOR : 0x9b2c2c).setFooter({ text });
}

async function onButton(i: ButtonInteraction) {
  if (await support.onButton(i)) return;
  const pv = /^pv:(saldo|historial|retiro|avisos)$/.exec(i.customId);
  if (pv) return onPanelButton(i, pv[1]);
  const m = /^wd:(approve|paid|reject):(\d+)$/.exec(i.customId);
  if (!m) return;
  const [, action, id] = m;
  if (action === 'reject') {
    const modal = new ModalBuilder().setCustomId(`wdr:${id}`).setTitle(`Rechazar retiro #${id}`).addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId('note').setLabel('Motivo (lo ve el jugador)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200)),
    );
    return i.showModal(modal);
  }
  await i.deferUpdate();
  try {
    const r = await api.post<{ state: string; item: WithdrawItem }>(`/api/bot/withdrawals/${id}/${action}`, { actorDiscordId: i.user.id });
    if (r.state === 'transfer') return void (await i.editReply(withdrawMessage(r.item)));
    if (r.state === 'paying') return void (await i.followUp({ content: 'Quedó aprobado, pero VW-RP no contestó. Tocá Aprobar de nuevo en un rato para reintentar: no se paga dos veces.', flags: EPHEMERAL }));
    const e = i.message.embeds[0] ? EmbedBuilder.from(i.message.embeds[0]) : null;
    await i.editReply({ embeds: [closedEmbed(e, r.state === 'completed' ? `Pagado por ${i.user.username}` : 'VW-RP rechazó el pago: el saldo volvió al jugador', r.state === 'completed')], components: [] });
  } catch (err) {
    await i.followUp({ content: errText(err), flags: EPHEMERAL });
  }
}

async function onModal(i: ModalSubmitInteraction) {
  if (await support.onModal(i)) return;
  const m = /^wdr:(\d+)$/.exec(i.customId);
  if (!m) return;
  const note = i.fields.getTextInputValue('note').trim();
  try {
    await api.post(`/api/bot/withdrawals/${m[1]}/reject`, { actorDiscordId: i.user.id, ...(note ? { note } : {}) });
    if (i.isFromMessage()) {
      const e = i.message.embeds[0] ? EmbedBuilder.from(i.message.embeds[0]) : null;
      await i.update({ embeds: [closedEmbed(e, `Rechazado por ${i.user.username}${note ? `: ${note}` : ''}`, false)], components: [] });
    } else await i.reply({ content: 'Retiro rechazado.', flags: EPHEMERAL });
  } catch (err) {
    await i.reply({ content: errText(err), flags: EPHEMERAL });
  }
}

// ---------------- Avisos (eventos de la web) ----------------
async function channel(id: string | null): Promise<SendableChannels | null> {
  if (!id) return null;
  const c = await client.channels.fetch(id).catch(() => null);
  return c && c.isSendable() ? c : null;
}

/**
 * Aviso para un jugador: va a su canal personal (con mención si tiene las menciones activadas).
 * Si no tiene canal, por mensaje privado (solo con los avisos activados).
 */
async function tellPlayer(ev: BotEvent, text: string) {
  const id = ev.linkedDiscordId;
  const embed = new EmbedBuilder().setColor(COLOR).setDescription(text);
  const ch = id && guild ? findPersonal(guild, id) : null;
  if (ch && id) {
    const ping = ev.discordId === id;
    await ch.send({ ...(ping ? { content: `<@${id}>` } : {}), embeds: [embed], allowedMentions: { users: ping ? [id] : [] } });
    return;
  }
  if (!ev.discordId) return;
  const u = await client.users.fetch(ev.discordId).catch(() => null);
  // Con los mensajes privados cerrados no se puede: no es un error del bot.
  await u?.send({ embeds: [embed] }).catch(() => null);
}

/** Busca el mensaje del retiro en el canal del staff (los botones llevan el número). */
async function staffMessage(transferId: number) {
  const c = await channel(cfg.staffChannelId);
  if (!c || !('messages' in c)) return null;
  const msgs = await c.messages.fetch({ limit: 100 }).catch(() => null);
  return msgs?.find((x) => x.author.id === client.user!.id && x.components.some((row: any) => row.components?.some((b: any) => new RegExp(`^wd:(approve|paid|reject):${transferId}$`).test(b.customId ?? '')))) ?? null;
}

/** Ya resuelto: le saca los botones. */
async function closeStaffMessage(transferId: number, text: string, ok: boolean) {
  const msg = await staffMessage(transferId);
  if (!msg) return;
  const e = msg.embeds[0] ? EmbedBuilder.from(msg.embeds[0]) : null;
  await msg.edit({ embeds: [closedEmbed(e, text, ok)], components: [] }).catch(() => null);
}

/** Cambió (lo aprobaron o quedó congelado): se vuelve a dibujar con los datos de ahora. */
async function refreshStaffMessage(transferId: number) {
  const { withdrawals } = await api.get<{ withdrawals: WithdrawItem[] }>('/api/bot/withdrawals/pending');
  const w = withdrawals.find((x) => x.transferId === transferId);
  const msg = w ? await staffMessage(transferId) : null;
  if (w && msg) await msg.edit(withdrawMessage(w)).catch(() => null);
}

async function handleEvent(ev: BotEvent) {
  if (await support.handleEvent(ev)) return;
  const p = ev.payload;
  const T = p.test ? '**PRUEBA (sin dinero de verdad)** · ' : '';
  switch (ev.kind) {
    case 'deposit_done':
      return tellPlayer(ev, `${T}Se acreditó tu depósito de **${money(p.amount)}** en Vices Bets.`);
    case 'withdraw_done':
      return tellPlayer(ev, `${T}Se pagó tu retiro de **${money(p.amount)}**. Ya lo tenés en el juego.`);
    case 'transfer_failed':
      return tellPlayer(ev, p.kind === 'withdraw'
        ? `${T}Tu retiro de **${money(p.amount)}** fue rechazado${p.byStaff ? ' por el staff' : ''}${p.note ? `: ${p.note}` : ''}. El saldo volvió a tu cuenta del casino.`
        : `Tu depósito de **${money(p.amount)}** no se completó. No se te cobró nada.`);
    case 'support_reply':
      return tellPlayer(ev, [
        `**El staff respondió tu consulta #${p.ticketId}** «${String(p.subject).slice(0, 80)}»`,
        ...(p.body ? ['', String(p.body).slice(0, 3500)] : []),
        '',
        `Para contestar, entrá a ${cfg.publicUrl}/soporte/${p.ticketId}`,
      ].join('\n'));
    case 'withdraw_manual': {
      const w = p as WithdrawItem;
      const c = await channel(cfg.staffChannelId);
      await c?.send(withdrawMessage(w));
      if (w.review) {
        for (const id of w.frozenIds ?? []) if (id !== w.transferId) await refreshStaffMessage(id);
        return tellPlayer(ev, [
          `${T}Tu retiro de **${money(w.amount)}** quedó **congelado** hasta que lo apruebe el staff${w.total && w.total > w.amount ? `: con tus otros retiros suma ${money(w.total)}` : ''}.`,
          'Tu dinero está guardado. Mientras tanto no podés pedir otros retiros.',
          `Abrimos la consulta #${w.ticketId} para que hables con el staff: ${cfg.publicUrl}/soporte/${w.ticketId}`,
        ].join('\n'));
      }
      return tellPlayer({ ...ev, discordId: null }, `${T}Pediste un retiro de **${money(w.amount)}**. Lo revisa el staff y te avisamos acá.`);
    }
    case 'withdraw_closed':
      if (p.status === 'approved') {
        await refreshStaffMessage(p.transferId);
        return tellPlayer({ ...ev, discordId: null }, `${T}El staff aprobó tu retiro de **${money(p.amount)}**. Te avisamos cuando esté la transferencia.`);
      }
      // Si se resolvió desde su propio mensaje ya no tiene botones y no hay nada que cambiar.
      return closeStaffMessage(p.transferId, `${p.status === 'paid' ? 'Pagado' : 'Rechazado'} por ${p.actor ?? 'el staff'}${p.via === 'web' ? ' desde la web' : ''}`, p.status === 'paid');
    case 'big_win': {
      const c = await channel(cfg.bigWinsChannelId);
      const mult = (p.payout / p.amount).toLocaleString('es-AR', { maximumFractionDigits: p.payout / p.amount >= 100 ? 0 : 1 });
      await c?.send({ embeds: [new EmbedBuilder().setColor(GOLD).setDescription(`**${p.name}** ganó **${money(p.payout)}** (${mult}x) en ${gameName(p.game)}`).setTimestamp(ev.at)] });
      return;
    }
    case 'vip_changed':
      if (p.unlinked && p.discordId) {
        await syncVipOne(p.discordId, 0);
        await closeChannel(p.discordId, 'Desvinculó su cuenta desde la web.');
        return;
      }
      if (ev.linkedDiscordId) {
        const me = await api.get<MeResponse>(`/api/bot/me?discordId=${ev.linkedDiscordId}`).catch(() => null);
        if (me?.linked) await syncVipOne(ev.linkedDiscordId, me.vip ?? 0);
      }
      return;
  }
}

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    for (let round = 0; round < 10; round++) {
      const { events } = await api.get<{ events: BotEvent[] }>('/api/bot/events');
      if (!events.length) break;
      for (const ev of events) {
        try {
          await handleEvent(ev);
        } catch (e) {
          console.error(`Aviso ${ev.id} (${ev.kind}):`, (e as Error).message);
        }
      }
      await api.post('/api/bot/events/ack', { upTo: events[events.length - 1].id });
      if (events.length < 50) break;
    }
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 0)) console.error('Error leyendo avisos:', (e as Error).message);
  } finally {
    polling = false;
  }
}

// ---------------- Roles VIP ----------------
/** Deja al miembro solo con el rol de su nivel (o sin rol VIP si es 0). */
async function syncVipOne(discordId: string, level: number) {
  if (!guild || cfg.vipRoles.size === 0) return;
  const member = await guild.members.fetch(discordId).catch(() => null);
  if (!member) return; // no está en el servidor
  const want = cfg.vipRoles.get(level) ?? null;
  for (const roleId of cfg.vipRoles.values()) {
    const has = member.roles.cache.has(roleId);
    if (roleId === want && !has) await member.roles.add(roleId, 'Nivel VIP en Vices Bets').catch((e) => console.error('No pude dar el rol VIP:', e.message));
    if (roleId !== want && has) await member.roles.remove(roleId, 'Nivel VIP en Vices Bets').catch((e) => console.error('No pude quitar el rol VIP:', e.message));
  }
}

async function syncVipAll() {
  if (!guild || cfg.vipRoles.size === 0) return;
  try {
    const { members } = await api.get<{ members: { discordId: string; level: number }[] }>('/api/bot/vip');
    for (const m of members) await syncVipOne(m.discordId, m.level);
  } catch (e) {
    console.error('Error sincronizando roles VIP:', (e as Error).message);
  }
}

// ---------------- Arranque ----------------
client.once(Events.ClientReady, async (c) => {
  console.log(`Bot conectado como ${c.user.tag}`);
  guild = await c.guilds.fetch(cfg.guildId).catch(() => null);
  if (!guild) console.error('El bot no está en el servidor de DISCORD_GUILD_ID: invitalo con el enlace de bot/LEEME.md.');
  else {
    await guild.channels.fetch().catch(() => null);
    if (cfg.personalCategoryId && guild.channels.cache.get(cfg.personalCategoryId)?.type !== ChannelType.GuildCategory) {
      console.error('PERSONAL_CATEGORY_ID no es una categoría de este servidor: los avisos van a ir por mensaje privado.');
    }
  }
  try {
    await new REST({ version: '10' }).setToken(cfg.token).put(Routes.applicationGuildCommands(c.user.id, cfg.guildId), { body: commands });
  } catch (e) {
    console.error('No pude registrar los comandos:', (e as Error).message);
  }
  gameNames = await api.games();
  setInterval(poll, POLL_MS);
  setInterval(syncVipAll, VIP_SYNC_MS);
  setInterval(async () => { const g = await api.games(); if (g.size) gameNames = g; }, 30 * 60_000);
  void poll();
  void syncVipAll();
  void support.backfill();
});

client.on(Events.InteractionCreate, async (i) => {
  if (i.guildId !== cfg.guildId) {
    if (i.isRepliable()) await i.reply({ content: 'El bot de Vices Bets se usa desde el servidor de Discord.', flags: EPHEMERAL }).catch(() => null);
    return;
  }
  try {
    if (i.isChatInputCommand()) await onCommand(i);
    else if (i.isButton()) await onButton(i);
    else if (i.isModalSubmit()) await onModal(i);
  } catch (e) {
    console.error('Error en una interacción:', (e as Error).message);
  }
});

client.on(Events.Error, (e) => console.error('Error de Discord:', e.message));
process.on('unhandledRejection', (e) => console.error('Error no controlado:', e));
const stop = () => { void client.destroy().finally(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

client.login(cfg.token).catch((e) => {
  console.error('No pude iniciar sesión en Discord:', e.message);
  process.exit(1);
});
