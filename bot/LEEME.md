# Bot de Discord de Vices Bets

El bot corre en el mismo servidor que la web, como proceso aparte. Habla con la web por `127.0.0.1`, usando una clave compartida. Si el bot se cae, el casino sigue funcionando: los avisos quedan guardados 7 días y se mandan cuando vuelve.

## Qué hace

**Canal personal.** Cuando alguien vincula su cuenta, el bot le crea un canal privado en la categoría de `PERSONAL_CATEGORY_ID`. Ese canal lo ven solo el jugador, el staff (`STAFF_ROLE_IDS`) y el bot.
- Ahí el jugador usa los comandos y los botones fijados (Saldo, Historial, Retiros, Menciones).
- Ahí le llegan todos los avisos.
- Ahí el staff le escribe directamente. Si el staff usa `/saldo`, `/historial` o `/retiro` en ese canal, ve los datos de ese jugador.
- Si el jugador usa un comando en otro canal, el bot le indica cuál es su canal.
- Al desvincular, el jugador deja de ver el canal y el nombre pasa a empezar con `cerrado-`. El staff conserva el historial, y si el jugador vuelve a vincular el canal se reabre.
- Discord permite 50 canales por categoría. Cuando se llena, el bot crea otra con el mismo nombre más un número ("Nombre 2") y los mismos permisos.

**Para los jugadores:**

| Comando | Qué hace |
| --- | --- |
| `/vincular CODIGO` | Se usa en cualquier canal. Vincula la cuenta con el código que se genera en Perfil → Discord y crea el canal personal. La primera vez da **$500 de bono** para apostar. |
| `/saldo` | Muestra el saldo, el bono y el nivel VIP. |
| `/historial` | Muestra las últimas 10 jugadas. |
| `/retiro` | Muestra cómo van los últimos retiros. |
| `/avisos activar` o `/avisos desactivar` | Activa o apaga la mención cuando llega un aviso (los avisos llegan igual al canal). |
| `/desvincular` | Desvincula la cuenta. |
| `/ayuda` | Explica los comandos. |

**Avisos en el canal personal** (si el jugador no tiene canal, por mensaje privado):
- cuando se acredita un depósito;
- cuando se paga o se rechaza un retiro (con el motivo);
- cuando el staff responde una consulta de soporte;
- cuando pide un retiro, cuando el staff lo aprueba y cuando queda congelado por el monto (con el enlace a la consulta).

**Soporte en hilos.** Cada consulta que un jugador abre en la web crea un hilo en el canal de soporte (`SUPPORT_CHANNEL_ID`).
- Arriba queda un resumen: jugador, personaje, su Discord y su canal personal, tema, estado, saldo y la apuesta si la adjuntó.
- Todo lo que se escribe en la consulta aparece en el hilo, se haga desde la web o desde Discord: mensajes del jugador, respuestas del staff y notas internas.
- Botones del resumen:
  - **Responder**: la respuesta queda en la web y el jugador recibe el texto en su canal personal.
  - **Nota interna**: el jugador no la ve.
  - **Cerrar** / **Reabrir**: el hilo se archiva al cerrar.
  - **Abrir en la web**.
- Responder, dejar notas y cerrar o reabrir queda registrado con el nombre de quien lo hizo. Por eso, igual que con los retiros, solo funciona para admins del casino que vincularon su Discord desde la web (o cuyo Discord informa VW-RP).
- Lo que el staff escribe en el hilo con mensajes comunes queda solo en Discord y el jugador no lo ve.
- Las consultas abiertas de antes del bot reciben su hilo al arrancar.

**Para el staff:**
- Cada retiro llega al canal del staff con dos botones: **Aprobar** y **Rechazar**. Aprobado, el mensaje muestra la cuenta Fleeca, el monto y el concepto, y el botón **Ya transferí**. Rechazar pide un motivo y le devuelve el saldo al jugador.
- Los de más de $200.000 (solos o sumados en 7 días) llegan como **congelados** y abren su consulta con hilo.
- Las alertas se prueban desde la web: Admin → Dinero → **Enviar alertas de prueba**. No mueven dinero.
- Solo funcionan para quien es admin del casino. Se lo reconoce por el Discord que vinculó desde la web, o por el que informa VW-RP.
- Si el retiro se resuelve desde la web, el mensaje del canal se cierra solo.
- `/retiros-pendientes` lista los que faltan aprobar o transferir.

**Para todos:**
- Canal de grandes premios: se publican las jugadas que pagan 10x o más y $10.000 o más. Si el jugador eligió ocultar su nombre, sale como "Un jugador".
- Roles VIP: se dan y se quitan solos según el nivel. Se revisan cada 10 minutos y al vincular.

## Reglas del bono por vincular

- Son $500, una sola vez por cuenta de VW-RP (vale para todos sus personajes) y una sola vez por cuenta de Discord.
- La cuenta de Discord tiene que tener al menos 30 días. Si es más nueva, se vincula igual pero sin bono. Puede volver a vincular cuando cumpla los 30 días.
- Si VW-RP informa una cuenta de Discord para esa cuenta, tiene que ser esa misma.
- El bono no se puede retirar ni usar en la tienda. Las apuestas lo usan primero, y todo lo que se gana va al saldo normal, que sí se retira.

## Puesta en marcha (una sola vez)

1. **Crear el bot.**
   - En https://discord.com/developers/applications tocá *New Application* y ponele "Vices Bets".
   - En *Bot*, tocá *Reset Token* y copiá el token. No lo pegues en ningún chat.
   - No hace falta activar ningún *Privileged Gateway Intent*.
2. **Invitar el bot al servidor.**
   - En *OAuth2 → URL Generator* marcá los scopes `bot` y `applications.commands`.
   - Marcá estos permisos: View Channels, Manage Channels, Manage Roles, Send Messages, Embed Links, Read Message History, Manage Messages, Create Public Threads, Send Messages in Threads y Manage Threads (en número: 326686043152).
   - Abrí el enlace que se genera y elegí el servidor.
3. **Ordenar los roles y la categoría.**
   - En el servidor, el rol del bot tiene que estar **por encima** de los roles VIP. Si no, Discord no lo deja darlos.
   - En la categoría de los canales personales, el bot tiene que poder ver y administrar canales. Si la categoría es privada, agregale el rol del bot con esos permisos.
4. **Crear la configuración en el servidor.**
   - Copiá `bot.env.example` como `bot.env` y completalo: token, ID del servidor, categoría de los canales personales, roles del staff, canales y roles VIP.
   - `BOT_API_SECRET` tiene que ser el mismo valor en `bot.env` y en el `.env` de la web.
   - Para generar un valor al azar: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
5. **Arrancarlo.** Compilá con `npm run build`, reiniciá la web y corré `node dist/server/bot/index.js` (como servicio, para que arranque solo).
6. **Probar.**
   - En la web, entrá a Perfil → Discord → *Vincular Discord*.
   - En Discord, escribí `/vincular` con el código.

El bot se puede apagar sin tocar la web. En la web, la tarjeta de Discord se esconde sola cuando el `.env` de la web no tiene `BOT_API_SECRET`.
