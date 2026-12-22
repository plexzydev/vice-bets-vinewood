/** Reglas de los retiros. Las usan el servidor (las aplica), la billetera, el panel, el bot y los términos. */

/** Por encima de este monto (en un retiro o sumando varios) el retiro se congela hasta que lo apruebe el staff. */
export const WITHDRAW_REVIEW_OVER = 200_000;
/** Período en el que se suman los retiros de una misma cuenta de VW-RP (con todos sus personajes). */
export const WITHDRAW_REVIEW_DAYS = 7;

/** Número de cuenta Fleeca: 10 dígitos. */
export const FLEECA_DIGITS = 10;
export const cleanFleeca = (x: string) => x.replace(/\D/g, '').slice(0, FLEECA_DIGITS);

/** Banco del panel de VW-RP, desde donde el staff transfiere los retiros aprobados. */
export const FLEECA_URL = 'https://ucp.vw-rp.com/banco';
