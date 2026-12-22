import sanitizeHtml from 'sanitize-html';

/**
 * Datos públicos de VW-RP (/status, /stats, /news), pedidos desde el servidor con caché.
 * El navegador nunca habla con la API de VW-RP: así se respeta el límite de pedidos y se sanea el HTML.
 */
interface CacheEntry { at: number; data: unknown; until: number }

export class VwrpPublic {
  private cache = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<unknown>>();
  private blockedUntil = 0;

  constructor(private base: string, private enabled: boolean, private f: typeof fetch = fetch) {}

  private async get(path: string, ttlMs: number, shape: (j: any) => unknown): Promise<unknown> {
    const now = Date.now();
    const hit = this.cache.get(path);
    if (hit && hit.until > now) return hit.data;
    if (!this.enabled || now < this.blockedUntil) {
      if (hit) return hit.data;
      throw new Error('vwrp_no_disponible');
    }
    const running = this.inflight.get(path);
    if (running) return running;
    const p = (async () => {
      try {
        const res = await this.f(this.base.replace(/\/$/, '') + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
        if (res.status === 429) {
          // Respetar la cabecera RateLimit: "...; t=<segundos>"
          const t = Number(/t=(\d+)/.exec(res.headers.get('ratelimit') ?? '')?.[1] ?? res.headers.get('retry-after') ?? 60);
          this.blockedUntil = Date.now() + Math.min(Math.max(t, 1), 600) * 1000;
          throw new Error('vwrp_limite');
        }
        if (!res.ok) throw new Error('vwrp_error');
        const data = shape(await res.json());
        this.cache.set(path, { at: Date.now(), data, until: Date.now() + ttlMs });
        return data;
      } catch (e) {
        if (hit) {
          // Si falla, se sigue mostrando el último dato bueno por un rato.
          this.cache.set(path, { ...hit, until: Date.now() + 15_000 });
          return hit.data;
        }
        throw e;
      } finally {
        this.inflight.delete(path);
      }
    })();
    this.inflight.set(path, p);
    return p;
  }

  status() {
    return this.get('/status', 30_000, (j) => ({
      online: Boolean(j?.juego?.online),
      players: num(j?.juego?.jugadores),
      maxPlayers: num(j?.juego?.maximo),
      state: ['abierto', 'cerrado', 'mantenimiento'].includes(j?.servidor?.estado) ? j.servidor.estado : 'desconocido',
    }));
  }

  stats() {
    return this.get('/stats', 60_000, (j) => ({
      accounts: num(j?.cuentas), active30d: num(j?.activas30d), characters: num(j?.personajes), vehicles: num(j?.vehiculos),
      factions: num(j?.facciones), online: num(j?.enLinea), maxPlayers: num(j?.maximo), peakToday: num(j?.picoHoy),
      last24h: Array.isArray(j?.ultimas24h) ? j.ultimas24h.slice(-24).map((h: any) => ({ hour: String(h?.hora ?? '').slice(0, 19), players: num(h?.jugadores) })) : [],
    }));
  }

  news() {
    return this.get('/news', 120_000, (j) => ({
      items: (Array.isArray(j?.novedades) ? j.novedades : []).slice(0, 6).map((n: any) => ({
        id: num(n?.id),
        title: String(n?.titulo ?? '').slice(0, 200),
        html: sanitizeNews(String(n?.html ?? '')),
        author: String(n?.autor ?? '').slice(0, 60),
        date: String(n?.fecha ?? '').slice(0, 19),
      })),
    }));
  }
}

function num(x: unknown): number {
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/** Lista blanca estricta: sin atributos de estilo ni eventos, enlaces solo https y con rel seguro. */
export function sanitizeNews(html: string): string {
  return sanitizeHtml(html.slice(0, 50_000), {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote', 'a', 'code'],
    allowedAttributes: { a: ['href', 'rel', 'target'] },
    allowedSchemes: ['https'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, rel: 'noopener noreferrer nofollow', target: '_blank' } }),
      h1: 'h3', h2: 'h3',
    },
    allowedSchemesAppliedToAttributes: ['href'],
  });
}
