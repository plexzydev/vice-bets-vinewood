import { createHash, createHmac } from 'node:crypto';
import type { ChargeResult, PayoutResult, VwrpIdentity, VwrpProvider } from './types.js';
import { AppError, Errors } from '../errors.js';

/**
 * Adaptador contra la API OAuth2 real del panel de VW-RP (ucp.vw-rp.com, sección Desarrolladores):
 *   - Ingreso: Authorization Code + PKCE S256 en /autorizar, canje en /api/v1/oauth2/token.
 *   - Datos: /api/v1/oauth2/@me (scope identify) y /api/v1/oauth2/characters (scope characters).
 *   - Depósitos: /api/v1/oauth2/payments y /payments/status (solo apps verificadas por el staff).
 *   - Los tokens del jugador se revocan apenas se leen sus datos: el casino no guarda ninguno.
 * La API no expone dinero de los personajes ni tiene pagos de la app al jugador: los retiros quedan
 * para que el staff del casino los pague en el juego (ver docs/VWRP-API.md).
 * Ningún secreto llega al navegador: todo esto corre en el servidor del casino.
 */
export interface HttpVwrpOptions {
  apiBase: string;      // https://ucp.vw-rp.com/api/v1
  oauthBase: string;    // https://ucp.vw-rp.com
  clientId: string;
  clientSecret: string;
  redirectUri: string;  // https://casino.../api/auth/callback
  paymentReturnUri?: string; // https://casino.../billetera
  fetchImpl?: typeof fetch;
}

/** Firma de servidor a servidor (se usa solo para el webhook opcional del casino). */
export function signRequest(secret: string, timestamp: string, method: string, path: string, body: string): string {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  return createHmac('sha256', secret).update(`${timestamp}\n${method}\n${path}\n${bodyHash}`).digest('hex');
}

const ESTADOS: Record<string, ChargeResult['status']> = { pagado: 'completed', pendiente: 'pending', procesando: 'pending', vencido: 'failed', cancelado: 'failed' };

type J = Record<string, unknown>;
const obj = (x: unknown): J | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as J) : null);
const str = (x: unknown): string | null => (typeof x === 'string' && x.length > 0 && x.length < 200 ? x : typeof x === 'number' && Number.isSafeInteger(x) ? String(x) : null);
/** Primer campo presente entre varios nombres posibles (la API devuelve nombres en español). */
const pick = (o: J | null, ...keys: string[]): string | null => {
  for (const k of keys) { const v = str(o?.[k]); if (v) return v; }
  return null;
};

export class HttpVwrp implements VwrpProvider {
  readonly loginMode = 'oauth' as const;
  readonly needsFleeca = true;
  private f: typeof fetch;
  constructor(private o: HttpVwrpOptions) {
    this.f = o.fetchImpl ?? fetch;
  }

  private url(path: string) {
    return this.o.apiBase.replace(/\/$/, '') + path;
  }

  authorizeUrl(state: string, codeChallenge: string): string {
    const u = new URL('/autorizar', this.o.oauthBase);
    u.search = new URLSearchParams({
      response_type: 'code', client_id: this.o.clientId, redirect_uri: this.o.redirectUri,
      scope: 'identify characters', state, code_challenge: codeChallenge, code_challenge_method: 'S256',
    }).toString();
    return u.toString();
  }

  private async send(path: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      res = await this.f(this.url(path), { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw Errors.upstream();
    }
    if (res.status === 429) throw Errors.tooMany();
    if (!res.ok) throw await vwrpError(res, path);
    try {
      return await res.json();
    } catch {
      throw Errors.upstream();
    }
  }

  private basic() {
    return 'Basic ' + Buffer.from(`${this.o.clientId}:${this.o.clientSecret}`).toString('base64');
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<VwrpIdentity> {
    const tok = obj(await this.send('/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', client_id: this.o.clientId, client_secret: this.o.clientSecret,
        code, redirect_uri: this.o.redirectUri, code_verifier: codeVerifier,
      }).toString(),
    }));
    const access = str(tok?.access_token);
    if (!access) throw Errors.upstream();
    const auth = { authorization: `Bearer ${access}` };
    const meRaw = obj(await this.send('/oauth2/@me', { headers: auth }));
    const me = obj(meRaw?.cuenta) ?? obj(meRaw?.usuario) ?? meRaw;
    const accountId = pick(me, 'id', 'numero', 'cuenta');
    const username = pick(me, 'usuario', 'nombre', 'username');
    if (!accountId || !username) throw Errors.upstream();
    // Discord: solo si la cuenta lo trae en su campo propio (el avatar no sirve para dar permisos).
    const dc = obj(me?.discord);
    const snow = (x: string | null) => (x && /^\d{15,21}$/.test(x) ? x : undefined);
    const discordId = snow(pick(dc, 'id'));
    let characters: VwrpIdentity['characters'] = [];
    try {
      const ch = await this.send('/oauth2/characters', { headers: auth });
      const list = Array.isArray(ch) ? ch : (obj(ch)?.personajes ?? obj(ch)?.characters);
      if (Array.isArray(list)) {
        characters = list.map((p) => obj(p)).filter(Boolean).slice(0, 20).flatMap((p) => {
          const id = pick(p, 'cid', 'id');
          const name = [pick(p, 'nombre', 'name'), pick(p, 'apellido')].filter(Boolean).join(' ');
          return id && name ? [{ id, name }] : [];
        });
      }
    } catch {
      // Sin el scope de personajes se ingresa igual, con el nombre de usuario.
    }
    // El casino no necesita volver a leer datos del jugador: se revocan los tokens enseguida y no se guarda ninguno.
    await this.revoke(str(tok?.refresh_token));
    await this.revoke(access);
    return { accountId, username, discordId, characters };
  }

  private async revoke(token: string | null) {
    if (!token) return;
    try {
      await this.f(this.url('/oauth2/revoke'), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: this.basic() },
        body: new URLSearchParams({ token, client_id: this.o.clientId, client_secret: this.o.clientSecret }).toString(),
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      // Si falla, el access token vence solo en una hora y el refresh no se guarda en ningún lado.
    }
  }

  /** La API de VW-RP nunca expone dinero: el saldo del banco no se puede mostrar. */
  async characterBalance(): Promise<number | null> {
    return null;
  }

  /** Crea un cobro en dinero del juego. El jugador lo confirma en el panel con su verificación en dos pasos. */
  async charge(accountId: string, _characterId: string, amount: number, key: string, concept: string): Promise<ChargeResult> {
    const body: J = { moneda: 'dinero', monto: amount, concepto: concept.slice(0, 80), referencia: key };
    if (this.o.paymentReturnUri) body.redirect_uri = this.o.paymentReturnUri;
    if (/^\d+$/.test(accountId)) body.cuenta = Number(accountId); // solo esa cuenta puede pagarlo
    const r = obj(await this.send('/oauth2/payments', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: this.basic() }, body: JSON.stringify(body),
    }));
    const id = pick(r, 'id');
    const url = str(r?.url);
    if (!id || !url) throw Errors.upstream();
    // Solo se manda al jugador a una página del propio panel de VW-RP.
    let approvalUrl: string | undefined;
    try { approvalUrl = new URL(url).origin === new URL(this.o.oauthBase).origin ? url : undefined; } catch { approvalUrl = undefined; }
    if (!approvalUrl) throw Errors.upstream();
    return { status: 'pending', providerRef: id, approvalUrl };
  }

  async chargeStatus(ref: string, accountId?: string): Promise<ChargeResult> {
    const r = obj(await this.send('/oauth2/payments/status', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: this.basic() }, body: JSON.stringify({ id: /^\d+$/.test(ref) ? Number(ref) : ref }),
    }));
    let status = ESTADOS[String(r?.estado)];
    if (!status) throw Errors.upstream();
    // Si lo pagó otra cuenta (no debería pasar, se pidió con "cuenta"), no se acredita.
    const rc = r?.cuenta;
    const payer = pick(obj(rc), 'id') ?? (typeof rc === 'number' || typeof rc === 'string' ? String(rc) : null);
    if (status === 'completed' && accountId && payer && payer !== accountId) status = 'failed';
    return { status, providerRef: ref };
  }

  /** Sin API de pagos de la app al jugador: el retiro queda para que el staff lo pague en el juego. */
  async payout(): Promise<PayoutResult> {
    return { status: 'manual', providerRef: 'manual' };
  }
}


/**
 * Traduce un error de la API de VW-RP a uno que el jugador entienda, y lo deja en el registro del servidor
 * (código, motivo y requestId de VW-RP; nunca credenciales ni datos del jugador).
 */
async function vwrpError(res: Response, path: string): Promise<AppError> {
  let body: J | null = null;
  try { body = obj(await res.json()); } catch { body = null; }
  const err = obj(body?.error);
  const code = str(err?.code) ?? '';
  const issues = Array.isArray(err?.fields) ? (err!.fields as unknown[]).map((x) => str(obj(x)?.issue) ?? '').filter(Boolean) : [];
  console.warn(`[VW-RP] ${path} respondió ${res.status} ${code} ${issues.join(' | ')} (requestId ${str(err?.requestId) ?? '-'})`);
  const all = issues.join(' ').toLowerCase();
  if (path.startsWith('/oauth2/payments') && all.includes('verificada')) {
    return new AppError(503, 'cobros_no_habilitados', 'Los depósitos todavía no están habilitados: el staff de VW-RP tiene que verificar la aplicación del casino.');
  }
  if (res.status === 401 || res.status === 403) return new AppError(502, 'vwrp_sin_permiso', 'VW-RP rechazó el pedido del casino. Avisale al staff del casino.');
  if (code === 'regla_de_negocio' && issues.length) return new AppError(409, 'vwrp_regla', `VW-RP no lo permitió: ${issues[0]}`);
  return Errors.upstream();
}
