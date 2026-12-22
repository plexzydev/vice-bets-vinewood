# Vices Bets: web

Casino online de VW-RP (Vinewood Roleplay). Se juega con el dinero del personaje, nunca con dinero real.

> Este repositorio es una versión pública del código. No incluye toda la administración ni la configuración del sitio en producción, así que los pagos y límites de fábrica pueden no ser los del sitio. Los que valen son los que muestra cada juego en el casino.

## Arrancar

Necesitás Node 22 o más nuevo.

```powershell
npm install
npm run dev
```

La primera vez, `npm run dev` crea `.env` con secretos aleatorios y dos cuentas de prueba (`demo` y `admin`). Las contraseñas aparecen una sola vez en la consola. Después abrí http://localhost:5174.

Otros comandos:

| Comando | Qué hace |
| --- | --- |
| `npm test` | Corre todos los tests (API, juegos, seguridad, VW-RP). |
| `npm run build` | Compila el cliente (Vite) y el servidor (tsc) en `dist/`. |
| `npm start` | Sirve lo compilado, para producción. |
| `npx tsx scripts/simulate-games.ts [rondas] [juegos]` | Juega N rondas de cada juego contra el servidor real (en memoria) y muestra % de rondas ganadas, retorno y ganancia del casino. |

Los modelos 3D no están en este repositorio: se leen de `../assets` (`ASSETS_DIR`), con `models/`, `thumbs/` y `textures/`. Si existe `assets/models/sd/`, los celulares y equipos con poca memoria cargan esas versiones livianas.

## Estructura

```
bot/      Bot de Discord (ver bot/LEEME.md)
client/   React 19 + Three.js (escenas 3D en client/src/three/scenes)
server/   Fastify 5 + SQLite (node:sqlite)
shared/   Reglas y tablas de pago de cada juego, usadas por cliente y servidor
tests/    vitest
docs/     VWRP-API.md (integración con el panel de VW-RP)
```

## Cómo se decide cada resultado

- El servidor decide todo. El cliente solo anima lo que ya se decidió.
- Esquema verificable (semilla del servidor con hash publicado, semilla del cliente y nonce). El jugador puede rotar la semilla y comprobar las jugadas pasadas en **Docs → Verificación** (`/docs/verificacion`).
- Crash: el punto de explosión queda fijo al apostar. El retiro automático lo cumple el servidor. Tope de 1000x, que se cobra solo.
- Una sola apuesta abierta por jugador y juego.

## Límites

En **Admin → Juegos** se activa o desactiva cada juego y se configuran la apuesta mínima, la máxima, la ganancia máxima y el nivel VIP. Cada cambio queda en la auditoría con el valor anterior y el nuevo. Hay topes duros en el código (apuesta máxima de 100 millones, premio de 10.000 millones) que el panel no puede superar.

Para simular con montos y estrategias variadas: `npx tsx scripts/simulate-games.ts 20000`.

## Seguridad

- Contraseñas con scrypt (solo en el modo de prueba; con VW-RP el casino nunca ve contraseñas).
- Sesión en cookie `httpOnly`, `SameSite=Strict` y `Secure` en producción. Vence a las 12 h, o tras 1 h sin uso.
- CSRF: token firmado más cabecera propia y validación del `Origin`.
- CSP estricta (`script-src 'self' 'wasm-unsafe-eval'`; el wasm es el decodificador Meshopt de los modelos), más HSTS, `frame-ancestors 'none'` y `nosniff`.
- Rate limit general, por apuesta y por intento de ingreso, con bloqueo por usuario tras varios fallos.
- Billetera atómica: cada apuesta y cada pago es una transacción. El saldo nunca queda negativo y los depósitos se acreditan una sola vez.
- Los errores no muestran detalles internos.
- **No se guardan IPs** (lo exigen las reglas de VW-RP). Ni las sesiones, ni la auditoría, ni los registros las incluyen. El rate limit las usa solo en memoria.
- Los tokens de VW-RP se revocan apenas se leen los datos del jugador. El casino no guarda ninguno.
- Un admin no puede ajustar el saldo ni aprobar o rechazar retiros de su propia cuenta: lo tiene que hacer otro admin. Todo queda auditado.
- La suspensión es de la cuenta de VW-RP entera: con otro personaje tampoco se entra, y se cierran todas sus sesiones.
- Como mucho 3 sesiones abiertas por personaje (las más viejas se cierran).
- Detrás de un proxy se confía solo en la cantidad de saltos indicada (`TRUST_PROXY=1`) o en las IPs del proxy, nunca en cualquier `X-Forwarded-For`: así nadie esquiva los límites inventando su IP.
- Las cookies del ingreso usan el prefijo `__Host-` con HTTPS (un subdominio no puede plantarlas).
- El aviso de pago de VW-RP no acredita por sí solo: se consulta el cobro (estado y cuenta que pagó) antes de mover plata.
- Lo que se escribe fuera de una transacción espera a que termine la que está abierta (una sola conexión a la base).
- Un pedido tiene 30 s para llegar entero; el regreso después de ingresar acepta solo rutas de este sitio.
- Pruebas de cada punto en `tests/security.test.ts`.

## Ingresar con VW-RP (producción)

1. En el panel de VW-RP, entrá a **Desarrolladores** y creá una aplicación. Necesitás la verificación en dos pasos activada.
2. Registrá la redirect URI exacta: `https://<tu-dominio>/api/auth/callback`. Para desarrollo vale `http://localhost:5174/api/auth/callback`.
3. En `.env`:

   ```
   VWRP_PROVIDER=auto   # toma VW-RP solo apenas estén las dos claves
   VWRP_CLIENT_ID=...
   VWRP_CLIENT_SECRET=...
   PUBLIC_ORIGIN=https://<tu-dominio>
   ADMIN_ACCOUNT_IDS=<tu número de cuenta de VW-RP>
   ADMIN_DISCORD_IDS=<tu ID de Discord>
   COOKIE_SECURE=true
   TRUST_PROXY=1      # cantidad de proxies adelante (nginx/Caddy = 1), o las IPs del proxy separadas por coma
   ```

4. Reiniciá `npm run dev`. La pantalla de ingreso muestra **Continuar con VW-RP** en lugar del formulario.

Se piden los scopes `identify` y `characters`. Después de ingresar, el jugador **elige con qué personaje jugar** (y lo puede cambiar desde su menú). Cada personaje tiene su propia billetera en el casino: los depósitos se piden a nombre de ese personaje y los retiros se le pagan a ese personaje (el staff ve nombre y CID).

**Administradores.** Solo es admin quien figura en `ADMIN_ACCOUNT_IDS` o `ADMIN_DISCORD_IDS`. El rol se recalcula en cada ingreso y al arrancar el servidor: a cualquier otro se le quita. VW-RP no siempre manda el Discord por OAuth; por eso conviene poner también el número de cuenta.

### Depósitos

Usan los cobros de VW-RP, que solo están disponibles para **aplicaciones verificadas por el staff**. También hay que registrar en **Cobros** las cuentas Fleeca donde entra el dinero. El jugador confirma el pago en el panel con su código de dos pasos. El casino confirma cada cobro desde el servidor (nunca confía en el regreso del navegador) y lo acredita una sola vez. Los pendientes se revisan solos cada 20 segundos y vencen a los 30 minutos.

### Retiros

VW-RP **no tiene una API para pagarle a un jugador**. Al pedir un retiro, el saldo se descuenta y queda en **Admin → Dinero → Retiros** (y en el canal del staff de Discord), donde un administrador lo **aprueba** o lo **rechaza** (rechazarlo devuelve el saldo). Aprobado, el panel muestra la cuenta Fleeca, el monto y el concepto: el staff transfiere y toca **Ya transferí**.

Más de $200.000 (en un retiro o sumando los de 7 días de la misma cuenta de VW-RP) **congela** los retiros pendientes, no deja pedir otros y abre sola una consulta de soporte con su hilo. Las reglas están en `shared/withdrawals.ts` (también las usan los términos) y el código en `server/withdrawals.ts`. **Enviar alertas de prueba** crea movimientos marcados como prueba, que no tocan ningún saldo. Todo queda en la auditoría.

En **Admin → Jugadores** se busca a cualquier jugador, se le ajusta el saldo (con motivo obligatorio) y se lo suspende o reactiva.

### Lo que la API no da

- El saldo bancario del personaje (la API nunca expone dinero). Por eso la billetera no lo muestra.
- Avisos de pago (webhook). Los depósitos se consultan solos. `VWRP_WEBHOOK_SECRET` es opcional.
- Bans en tiempo real. Como no se guardan tokens, un ban en VW-RP no cierra la sesión del casino: la sesión vence sola (máximo 12 h, o 1 h sin uso) y el ingreso siguiente falla. Para cortar antes, marcá la cuenta como deshabilitada (`users.disabled = 1`): sus sesiones dejan de valer al instante.

Detalle de los endpoints en [docs/VWRP-API.md](docs/VWRP-API.md).

## Modo de prueba

Con `VWRP_PROVIDER=mock` las cuentas y el "banco" son locales (`MOCK_ACCOUNTS` en `.env`). Sirve para desarrollar sin credenciales de VW-RP. Nunca lo uses en producción: el servidor se niega a arrancar con `NODE_ENV=production` y el modo mock.
