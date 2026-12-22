/** Error con código y mensaje pensados para mostrar al usuario. Nunca lleva detalles internos. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const Errors = {
  badRequest: (code = 'datos_invalidos', msg = 'Los datos enviados no son válidos.') => new AppError(400, code, msg),
  unauthorized: () => new AppError(401, 'sin_sesion', 'Tenés que ingresar para hacer esto.'),
  forbidden: (msg = 'No tenés permiso para hacer esto.') => new AppError(403, 'prohibido', msg),
  notFound: () => new AppError(404, 'no_encontrado', 'No encontrado.'),
  conflict: (code: string, msg: string) => new AppError(409, code, msg),
  insufficient: () => new AppError(409, 'saldo_insuficiente', 'No tenés saldo suficiente.'),
  gameDisabled: () => new AppError(409, 'juego_desactivado', 'Este juego está desactivado por ahora.'),
  tooMany: () => new AppError(429, 'demasiados_pedidos', 'Demasiados pedidos. Esperá un momento.'),
  upstream: () => new AppError(502, 'servicio_no_disponible', 'El servicio de VW-RP no responde. Probá de nuevo en un rato.'),
};
