/**
 * Adaptador de cuentas y dinero de VW-RP.
 * Dos implementaciones:
 *   - MockVwrp (desarrollo): cuentas y "banco del personaje" guardados en la base local.
 *   - HttpVwrp: la API OAuth2 real del panel de VW-RP (ingreso, personajes y cobros). Ver docs/VWRP-API.md.
 */
export interface VwrpCharacter {
  id: string;
  name: string;
}

export interface VwrpIdentity {
  accountId: string;
  username: string;
  /** ID de Discord vinculado a la cuenta, si VW-RP lo manda. */
  discordId?: string;
  characters: VwrpCharacter[];
}

export interface ChargeResult {
  /** completed: el dinero ya se movió. pending: el jugador tiene que aprobarlo en el UCP (approvalUrl). */
  status: 'completed' | 'pending' | 'failed';
  providerRef: string;
  approvalUrl?: string;
}

/** manual: VW-RP no tiene pagos de la app al jugador; el staff del casino lo paga en el juego. */
export interface PayoutResult {
  status: 'completed' | 'failed' | 'manual';
  providerRef: string;
}

export interface VwrpProvider {
  readonly loginMode: 'password' | 'oauth';
  /** Los retiros los transfiere el staff: hay que pedirle al jugador su número de cuenta Fleeca. */
  readonly needsFleeca?: boolean;
  /** Solo en modo de prueba. */
  loginWithPassword?(username: string, password: string): Promise<VwrpIdentity | null>;
  /** OAuth2 con PKCE: URL a la que se manda al jugador para ingresar con su cuenta del UCP. */
  authorizeUrl?(state: string, codeChallenge: string): string;
  exchangeCode?(code: string, codeVerifier: string): Promise<VwrpIdentity>;

  /** Saldo en el banco del personaje (solo para mostrar). null si el proveedor no lo da. */
  characterBalance(accountId: string, characterId: string): Promise<number | null>;
  /** Depósito: le cobra al personaje y el dinero entra a la cuenta del casino. Idempotente por clave. */
  charge(accountId: string, characterId: string, amount: number, idempotencyKey: string, concept: string): Promise<ChargeResult>;
  /** Consulta un cobro pendiente. */
  chargeStatus(providerRef: string, accountId?: string): Promise<ChargeResult>;
  /** Retiro: el casino le paga al personaje. Idempotente por clave. */
  payout(accountId: string, characterId: string, amount: number, idempotencyKey: string, concept: string): Promise<PayoutResult>;
}
