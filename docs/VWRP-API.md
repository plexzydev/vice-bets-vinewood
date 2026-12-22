# Integración con VW-RP

La API OAuth2 del panel de VW-RP (https://ucp.vw-rp.com, sección **Desarrolladores**), tal como la usa el casino. El código está en `server/vwrp/http.ts` y los tests, contra un servidor falso con los mismos endpoints, en `tests/vwrp.test.ts`.

## Ingreso (Authorization Code + PKCE S256)

1. `GET /api/auth/oauth/start` genera `state` y `code_verifier` (48 bytes aleatorios en base64url, unos 64 caracteres). Los guarda en una cookie firmada con HMAC, `httpOnly`, que vence a los 10 minutos y solo viaja a `/api/auth`. Después redirige a:

   ```
   https://ucp.vw-rp.com/autorizar?response_type=code&client_id=…&redirect_uri=<PUBLIC_ORIGIN>/api/auth/callback
     &scope=identify characters&state=…&code_challenge=BASE64URL(SHA256(verifier))&code_challenge_method=S256
   ```

2. `GET /api/auth/callback?code&state&iss`:
   - Sin la cookie, con la firma vencida o con un `state` distinto: `/ingresar?error=oauth`.
   - `?error=access_denied`: `/ingresar?error=cancelado`.
   - Si no, canjea el código desde el servidor: `POST /api/v1/oauth2/token`, form-urlencoded, con `grant_type=authorization_code`, `client_id`, `client_secret`, `code`, `redirect_uri` y `code_verifier`. El código dura 5 minutos y sirve una vez.
3. Con el access token lee `GET /api/v1/oauth2/@me` (usuario y número de cuenta) y `GET /api/v1/oauth2/characters`.
4. **Revoca enseguida** el refresh token y el access token (`POST /api/v1/oauth2/revoke`). El casino no guarda tokens: no los necesita después del ingreso, y así no hay nada que robar.
5. Crea la sesión propia del casino y redirige a `/lobby`.

El secreto nunca va al navegador. Las rutas OAuth de VW-RP no tienen CORS: todo pasa por el servidor.

## Depósitos (cobros)

Solo para aplicaciones verificadas por el staff.

- Crear: `POST /api/v1/oauth2/payments` con Basic `client_id:client_secret` y este cuerpo:

  ```json
  { "moneda": "dinero", "monto": 5000, "concepto": "Depósito en Vices Bets",
    "referencia": "<clave de idempotencia del casino>", "redirect_uri": "<PUBLIC_ORIGIN>/billetera",
    "cuenta": <número de cuenta del jugador> }
  ```

  Responde `{ id, url, vence }`. El casino solo acepta un `url` del mismo origen que el panel de VW-RP y manda al jugador ahí.

  Con `cuenta`, solo esa cuenta puede pagar. Repetir la `referencia` devuelve el mismo cobro, así que un doble clic no genera dos.
- El jugador confirma con su código de dos pasos y vuelve a `/billetera?pago&referencia&estado`. **Esa vuelta no se usa para acreditar.**
- Confirmar: `POST /api/v1/oauth2/payments/status {id}` devuelve `estado` (`pendiente`, `procesando`, `pagado` o `vencido`) y `cuenta`.
  - Se acredita solo con `pagado`, y si la cuenta que pagó es la del jugador.
  - El paso de `pending` a `completed` es un `UPDATE … WHERE status = 'pending'` atómico, así que se acredita una sola vez aunque lleguen dos consultas juntas.
  - La billetera consulta sola al volver; el servidor revisa los pendientes cada 20 s y los da por vencidos a los 30 minutos.

## Retiros

VW-RP no tiene un endpoint para que una aplicación le pague a un jugador, tampoco para las verificadas (revisado el 2026-12-22 en el código público del panel). "Payout" en el panel es solo la lista de cuentas donde entran los cobros, y la transferencia bancaria del panel pide la sesión personal del dueño: no se automatiza.

1. El retiro descuenta el saldo y espera al staff en **Admin → Dinero → Retiros**, con la cuenta Fleeca del jugador.
2. El staff aprueba o rechaza (rechazar devuelve el saldo). Más de $200.000, solo o sumado en 7 días, congela los retiros y abre una consulta.
3. Aprobado, el staff transfiere desde Fleeca y confirma con **Ya transferí**.

Si VW-RP suma una API de pagos, se implementa en `HttpVwrp.payout()` (hoy devuelve `manual`) y se quita `needsFleeca`: los retiros por debajo del límite se pagan solos y los que lo pasan, al aprobarlos. La clave de idempotencia es la del retiro, así que reintentar no paga dos veces.

## Reglas de VW-RP que el casino cumple

- **IPs.** No se guardan ni se comparten: no están en las sesiones, ni en la auditoría, ni en los registros. Al arrancar se borran las que hubieran quedado de versiones anteriores. El rate limit las usa solo en memoria.
- **Límites de pedidos.** Hay 300 por minuto en datos y 30 por minuto en el token endpoint. El casino llama una vez al token, otra a `@me`, otra a `characters` y dos a revoke por ingreso; los cobros, una vez al crearlos y después cada 20 s mientras estén pendientes.
- **Redirect URI.** Exacta y con https en producción.
- **Suspensiones.** Si la app se suspende o el jugador quita el acceso, el próximo ingreso falla con `/ingresar?error=vwrp`. Las sesiones abiertas vencen en un máximo de 12 h (o 1 h sin uso).

## Pendiente o no disponible en la API

- Saldo bancario del personaje: la API nunca expone dinero.
- Aviso de pago (webhook): no existe. El casino consulta el estado de cada cobro. Si algún día existe, el endpoint `/api/vwrp/webhook` ya valida firmas HMAC con `VWRP_WEBHOOK_SECRET`.
- Pagos al jugador: ver "Retiros".
- V Coins: la API los acepta (`moneda: "vcoins"`), pero el casino solo usa dinero.
