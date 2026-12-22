import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { AppCtx } from '../context.js';
import type { SqlDriver } from '../db/driver.js';
import { credit, getBalance } from '../wallet.js';
import { failTransfer, frozenFor, requestWithdraw, runPayout, type TransferRow } from '../withdrawals.js';
import { FLEECA_DIGITS, WITHDRAW_REVIEW_DAYS, WITHDRAW_REVIEW_OVER } from '../../shared/withdrawals.js';
import { AppError, Errors } from '../errors.js';
import { clock } from '../clock.js';
import { signRequest } from '../vwrp/http.js';
import { safeEqual } from '../security/tokens.js';
import { emitBot } from '../botEvents.js';

export const TRANSFER_MIN = 100;
export const TRANSFER_MAX = 10_000_000;

const view = (t: TransferRow) => ({
  id: t.id, kind: t.kind, amount: t.amount, status: t.status, approvalUrl: t.status === 'pending' ? t.approval_url : null, createdAt: t.created_at,
  // Retiro que espera al staff: en revisión (congelado por el monto), para aprobar, o aprobado y por transferir.
  manual: t.kind === 'withdraw' && t.provider_ref === 'manual',
  review: t.review === 1, approved: t.approved_by !== null, ticketId: t.ticket_id,
});

/** Marca un depósito como completado y acredita, una sola vez (la transición pending → completed es atómica). */
export async function completeDeposit(db: SqlDriver, transferId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const t = await tx.get<TransferRow>('UPDATE transfers SET status = ?, updated_at = ? WHERE id = ? AND kind = ? AND status = ? RETURNING *', ['completed', clock.now(), transferId, 'deposit', 'pending']);
    if (!t) return false;
    await credit(tx, t.user_id, t.amount, 'deposit', `transfer:${t.id}`);
    await emitBot(tx, 'deposit_done', t.user_id, { transferId: t.id, amount: t.amount });
    return true;
  });
}

export function registerWallet(app: FastifyInstance, ctx: AppCtx) {
  const { db, provider } = ctx;
  const amountBody = { type: 'object', additionalProperties: false, required: ['amount'], properties: { amount: { type: 'integer', minimum: TRANSFER_MIN, maximum: TRANSFER_MAX } } };
  const moneyLimit = { rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: ctx.betLimit.keyGenerator } };

  /** Consulta un depósito pendiente en VW-RP. Los cobros vencen a los 15 minutos; pasados 30 sin respuesta se dan por vencidos. */
  async function checkDeposit(t: TransferRow, accountId: string) {
    if (!t.provider_ref) {
      if (clock.now() - t.created_at > 30 * 60_000) await failTransfer(db, t.id, 'sin_respuesta');
      return;
    }
    const r = await provider.chargeStatus(t.provider_ref, accountId);
    if (r.status === 'completed') await completeDeposit(db, t.id);
    else if (r.status === 'failed') await failTransfer(db, t.id, 'rechazado');
    else if (clock.now() - t.created_at > 30 * 60_000) await failTransfer(db, t.id, 'vencido');
  }

  // Con la API real no hay aviso de VW-RP: los depósitos pendientes se consultan solos cada 20 s.
  if (provider.loginMode === 'oauth' && ctx.cfg.env !== 'test') {
    let running = false;
    const timer = setInterval(async () => {
      if (running) return;
      running = true;
      try {
        const list = await db.all<TransferRow & { account_id: string }>(
          "SELECT t.*, u.account_id FROM transfers t JOIN users u ON u.id = t.user_id WHERE t.kind = 'deposit' AND t.status = 'pending' ORDER BY t.id LIMIT 50",
        );
        for (const t of list) await checkDeposit(t, t.account_id).catch(() => undefined);
      } finally {
        running = false;
      }
    }, 20_000);
    timer.unref();
    app.addHook('onClose', async () => clearInterval(timer));
  }

  app.get('/api/wallet', { preValidation: ctx.authRead }, async (req) => {
    const u = req.user!;
    let bank: number | null = null;
    try {
      bank = await provider.characterBalance(u.accountId, u.characterId);
    } catch {
      bank = null;
    }
    const transfers = await db.all<TransferRow>('SELECT * FROM transfers WHERE user_id = ? AND test = 0 ORDER BY id DESC LIMIT 20', [u.id]);
    const last = await db.get<{ fleeca: string }>("SELECT fleeca FROM transfers WHERE user_id = ? AND fleeca IS NOT NULL AND test = 0 ORDER BY id DESC LIMIT 1", [u.id]);
    return { balance: await getBalance(db, u.id), bankBalance: bank, characterName: u.displayName, limits: { min: TRANSFER_MIN, max: TRANSFER_MAX }, review: { over: WITHDRAW_REVIEW_OVER, days: WITHDRAW_REVIEW_DAYS }, needsFleeca: provider.needsFleeca === true, fleeca: last?.fleeca ?? null, frozen: await frozenFor(db, u.accountId), transfers: transfers.map(view) };
  });

  app.post('/api/wallet/deposit', { preValidation: ctx.auth, config: moneyLimit, schema: { body: amountBody } }, async (req) => {
    const u = req.user!;
    const { amount } = req.body as { amount: number };
    const pending = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM transfers WHERE user_id = ? AND kind = 'deposit' AND status = 'pending'", [u.id]);
    if ((pending?.n ?? 0) >= 3) throw Errors.conflict('pendientes', 'Tenés movimientos pendientes. Esperá a que se confirmen.');
    const key = randomUUID();
    const now = clock.now();
    const ins = await db.run('INSERT INTO transfers (user_id, kind, amount, status, idempotency_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [u.id, 'deposit', amount, 'pending', key, now, now]);
    let r;
    try {
      r = await provider.charge(u.accountId, u.characterId, amount, key, `Depósito de ${u.displayName} en Vices Bets (#${ins.lastId})`);
    } catch (e) {
      // Si VW-RP contestó con un rechazo, el cobro no existe: se cierra. Si no contestó, no sabemos si llegó
      // a crearse: queda pendiente y se confirma al consultar.
      if (e instanceof AppError && e.code !== 'servicio_no_disponible') { await failTransfer(db, ins.lastId, e.code); throw e; }
      throw Errors.upstream();
    }
    await db.run('UPDATE transfers SET provider_ref = ?, approval_url = ?, updated_at = ? WHERE id = ?', [r.providerRef, r.approvalUrl ?? null, clock.now(), ins.lastId]);
    if (r.status === 'completed') await completeDeposit(db, ins.lastId);
    else if (r.status === 'failed') {
      await failTransfer(db, ins.lastId, 'rechazado');
      throw Errors.conflict('deposito_rechazado', 'VW-RP rechazó el cobro. Revisá el saldo de tu cuenta Fleeca.');
    }
    const t = await db.get<TransferRow>('SELECT * FROM transfers WHERE id = ?', [ins.lastId]);
    return { transfer: view(t!), balance: await getBalance(db, u.id) };
  });

  app.post('/api/wallet/withdraw', {
    preValidation: ctx.auth, config: moneyLimit,
    schema: { body: { ...amountBody, properties: { ...amountBody.properties, fleeca: { type: 'string', pattern: `^\\d{${FLEECA_DIGITS}}$` } } } },
  }, async (req) => {
    const u = req.user!;
    const { amount, fleeca } = req.body as { amount: number; fleeca?: string };
    if (provider.needsFleeca && !fleeca) throw Errors.badRequest('falta_cuenta', `Poné el número de tu cuenta Fleeca (${FLEECA_DIGITS} dígitos): ahí te transferimos el retiro.`);
    const id = await requestWithdraw(db, provider, { id: u.id, accountId: u.accountId, characterId: u.characterId, displayName: u.displayName }, amount, fleeca ?? null);
    const t = await db.get<TransferRow>('SELECT * FROM transfers WHERE id = ?', [id]);
    return { transfer: view(t!), balance: await getBalance(db, u.id) };
  });

  /** Vuelve a consultar un movimiento pendiente (depósito esperando aprobación o retiro sin respuesta). */
  app.post('/api/wallet/transfers/:id/refresh', {
    preValidation: ctx.auth, config: moneyLimit,
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }, body: { type: 'object', additionalProperties: false, properties: {} } },
  }, async (req) => {
    const u = req.user!;
    const t = await db.get<TransferRow>('SELECT * FROM transfers WHERE id = ? AND user_id = ?', [(req.params as { id: number }).id, u.id]);
    if (!t) throw Errors.notFound();
    if (t.status === 'pending') {
      if (t.kind === 'deposit' && t.provider_ref) {
        await checkDeposit(t, u.accountId);
      } else if (t.kind === 'withdraw' && t.provider_ref !== 'manual') {
        await runPayout(db, provider, t.id);
      }
    }
    const now = await db.get<TransferRow>('SELECT * FROM transfers WHERE id = ?', [t.id]);
    return { transfer: view(now!), balance: await getBalance(db, u.id) };
  });

  /**
   * Aviso de VW-RP cuando el jugador aprueba o rechaza un cobro en el UCP.
   * Firmado con VWRP_WEBHOOK_SECRET (mismo esquema que los pedidos del casino) y con hora para evitar repeticiones.
   */
  app.post('/api/vwrp/webhook', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' }, rawBody: true },
    schema: {
      body: {
        type: 'object', required: ['tipo', 'referencia', 'estado'], additionalProperties: true,
        properties: { tipo: { type: 'string', maxLength: 40 }, referencia: { type: 'string', maxLength: 80 }, estado: { type: 'string', maxLength: 20 } },
      },
    },
  }, async (req) => {
    const secret = ctx.cfg.vwrpWebhookSecret;
    if (!secret) throw Errors.notFound();
    const ts = String(req.headers['x-vw-timestamp'] ?? '');
    const sig = String(req.headers['x-vw-signature'] ?? '');
    const raw = (req as any).rawBody as string;
    const tsNum = Number(ts);
    const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum; // acepta segundos o milisegundos
    const fresh = Number.isFinite(tsNum) && tsNum > 0 && Math.abs(Date.now() - tsMs) < 5 * 60 * 1000;
    if (!fresh || !safeEqual(sig, signRequest(secret, ts, 'POST', '/api/vwrp/webhook', raw))) throw Errors.forbidden('Firma inválida.');
    const { tipo, referencia, estado } = req.body as { tipo: string; referencia: string; estado: string };
    if (tipo !== 'cobro.actualizado') return { ok: true };
    const t = await db.get<TransferRow>('SELECT * FROM transfers WHERE idempotency_key = ? AND kind = ?', [referencia, 'deposit']);
    if (!t) return { ok: true };
    // No se acredita por el aviso solo: se consulta el cobro en VW-RP (estado, cuenta que pagó) y recién ahí se mueve.
    if (t.status !== 'pending' || !['completado', 'rechazado', 'vencido'].includes(estado)) return { ok: true };
    const owner = await db.get<{ account_id: string }>('SELECT account_id FROM users WHERE id = ?', [t.user_id]);
    if (owner) await checkDeposit(t, owner.account_id);
    return { ok: true };
  });
}
