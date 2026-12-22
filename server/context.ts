import type { preHandlerAsyncHookHandler } from 'fastify';
import type { SqlDriver } from './db/driver.js';
import type { Config } from './config.js';
import type { VwrpProvider } from './vwrp/types.js';
import type { VwrpPublic } from './vwrp/public.js';
import type { SlotSymbol } from '../shared/games/slots.js';

export interface AppCtx {
  db: SqlDriver;
  cfg: Config;
  provider: VwrpProvider;
  pub: VwrpPublic;
  slotStrip: SlotSymbol[];
  /** Sesión + CSRF */
  auth: preHandlerAsyncHookHandler;
  /** Sesión, sin CSRF (para GET) */
  authRead: preHandlerAsyncHookHandler;
  admin: preHandlerAsyncHookHandler;
  /** Límite de pedidos por sesión para las apuestas */
  betLimit: { max: number; timeWindow: string; keyGenerator: (req: any) => string };
}

export const AMOUNT = { type: 'integer', minimum: 1, maximum: 100_000_000 } as const;
