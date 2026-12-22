import type { SqlDriver } from './db/driver.js';
import type { Config } from './config.js';
import { Errors } from './errors.js';

/** Un admin nunca puede tocar la plata de su propia cuenta (ajustes ni retiros): eso lo hace otro admin. */
export async function notOwnAccount(tx: SqlDriver, cfg: Config, callerAccount: string, sql: string, id: number) {
  const r = await tx.get<{ account_id: string }>(sql, [id]);
  if (r) guardTarget(cfg, callerAccount, r.account_id, 'No podés hacer esto sobre tu propia cuenta. Pedíselo a otro administrador.');
}

export const isOwner = (cfg: Config, account: string) => cfg.ownerAccountIds.includes(account);

/**
 * Quién puede actuar sobre qué cuenta:
 * - Un dueño puede todo, también sobre su propia cuenta y sobre otros dueños.
 * - Un admin común no puede actuar sobre su propia cuenta ni sobre la de un dueño.
 */
export function guardTarget(cfg: Config, callerAccount: string, targetAccount: string, selfMsg: string | null) {
  if (isOwner(cfg, callerAccount)) return;
  if (isOwner(cfg, targetAccount)) throw Errors.forbidden('Es una cuenta de dueño: solo otro dueño puede hacer esto.');
  if (selfMsg && targetAccount === callerAccount) throw Errors.forbidden(selfMsg);
}
