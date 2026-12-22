import type { BotConfig } from './config.js';

/** Error de la web con un mensaje que se le puede mostrar al usuario tal cual. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** Cliente de la API interna de la web (/api/bot/*). Solo habla con 127.0.0.1 y con la clave compartida. */
export function makeApi(cfg: BotConfig) {
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(cfg.apiUrl + path, {
        method,
        headers: { 'x-bot-key': cfg.apiSecret, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ApiError(0, 'sin_conexion', 'No pude comunicarme con Vices Bets. Probá de nuevo en un rato.');
    }
    const data = (await res.json().catch(() => null)) as any;
    if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Ocurrió un error. Probá de nuevo.');
    return data as T;
  }
  return {
    get: <T>(path: string) => call<T>('GET', path),
    post: <T>(path: string, body: unknown = {}) => call<T>('POST', path, body),
    /** Catálogo público (para los nombres de los juegos). */
    games: async () => {
      const r = await fetch(cfg.apiUrl + '/api/games', { signal: AbortSignal.timeout(10_000) }).then((x) => x.json()).catch(() => null) as { games?: { id: string; name: string }[] } | null;
      return new Map((r?.games ?? []).map((g) => [g.id, g.name]));
    },
  };
}

export type Api = ReturnType<typeof makeApi>;

export interface MeResponse {
  linked: boolean;
  user?: { name: string; disabled: boolean; notify: boolean };
  balance?: number;
  bonus?: number;
  vip?: number;
  withdrawals?: { id: number; amount: number; status: string; review: boolean; approved: boolean; createdAt: number; updatedAt: number }[];
}

export interface BotEvent {
  id: number;
  kind: string;
  at: number;
  payload: Record<string, any>;
  /** Cuenta de Discord a la que avisar (vinculada y con avisos activados). */
  discordId: string | null;
  /** Cuenta vinculada aunque tenga los avisos apagados (para el rol VIP). */
  linkedDiscordId: string | null;
}
