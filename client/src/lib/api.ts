/** Cliente de la API. Los pedidos que cambian algo llevan el token CSRF de la sesión y una cabecera propia. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public data: any = null) {
    super(message);
  }
}

let csrfToken = '';
let onUnauthorized: (() => void) | null = null;
let onData: ((data: any) => void) | null = null;

export function setCsrf(token: string) {
  csrfToken = token;
}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}
/** Se llama con cada respuesta correcta (lo usa el almacén para actualizar el saldo de bono). */
export function setDataHandler(fn: (data: any) => void) {
  onData = fn;
}

export async function api<T = any>(path: string, opts: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT'; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (method !== 'GET') {
    headers['content-type'] = 'application/json';
    headers['x-requested-with'] = 'vices-bets';
    if (csrfToken) headers['x-csrf-token'] = csrfToken;
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: method === 'GET' ? undefined : JSON.stringify(opts.body ?? {}),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'sin_conexion', 'No hay conexión con el servidor.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Ocurrió un error.', data);
  }
  if (onData && data && typeof data === 'object') onData(data);
  return data as T;
}

export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });

/** Sube una imagen tal cual (el servidor la valida y la re-codifica). */
export async function uploadImage<T = any>(path: string, file: File, maxMb = 6): Promise<T> {
  const ok = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (!ok.includes(file.type)) throw new ApiError(400, 'imagen_invalida', 'Usá una imagen JPG, PNG, WebP o GIF.');
  if (file.size > maxMb * 1024 * 1024) throw new ApiError(400, 'imagen_grande', `La imagen pesa demasiado (máximo ${maxMb} MB).`);
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': file.type, 'x-requested-with': 'vices-bets', ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}) },
      body: file,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'sin_conexion', 'No hay conexión con el servidor.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Ocurrió un error.', data);
  return data as T;
}
