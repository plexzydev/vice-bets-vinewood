import { Link } from '../lib/router';
import { money } from '../lib/format';
import { WITHDRAW_REVIEW_DAYS, WITHDRAW_REVIEW_OVER } from '../../../shared/withdrawals';

/** Fecha de la versión vigente de los términos. Cambiarla cada vez que se modifique el texto. */
export const TERMS_VERSION = '22 de diciembre de 2026';

/**
 * Términos OOC: las reglas reales del sitio, entre la persona que juega y quienes administran Vices Bets.
 * Se apoyan en las Normativas OOC de VW-RP y nunca las contradicen.
 */
export function TermsOOC() {
  return (
    <>
      <p className="faint">Versión del {TERMS_VERSION}. Para el contrato dentro del rol, mirá los <Link to="/legal/terminos-ic">Términos IC</Link>.</p>
      <p>Estos términos regulan el uso de Vices Bets por parte de la persona que juega (fuera del personaje). Al ingresar con tu cuenta de VW-RP, o al hacer cualquier apuesta, depósito, retiro o compra en el sitio, aceptás estos términos y los <Link to="/legal/terminos-ic">Términos IC</Link>. Si no estás de acuerdo, no uses el sitio.</p>

      <h2>1. Qué es Vices Bets</h2>
      <ol>
        <li>Vices Bets es un casino de entretenimiento que funciona dentro del servidor de rol VW-RP (Vinewood Roleplay). Todo lo que pasa en el sitio es parte de un juego.</li>
        <li>Se juega <strong>únicamente con dinero del juego</strong>: el dinero de tu personaje en VW-RP. No es dinero real, no tiene valor fuera del juego y no se compra, vende ni canjea por dinero real, criptomonedas, bienes o servicios de la vida real.</li>
        <li>En Vices Bets no se acepta ni se paga dinero real, en ninguna forma. Cualquier oferta de comprar o vender saldo del casino por dinero real es ajena a Vices Bets, está prohibida y se sanciona según el punto 6.</li>
        <li>Las normas de VW-RP (Normativas OOC e IC y sus normativas específicas) se aplican también dentro de Vices Bets. Si algo de estos términos llegara a contradecirlas, valen las normas de VW-RP.</li>
      </ol>

      <h2>2. Requisitos y cuenta</h2>
      <ol>
        <li>Para jugar tenés que tener una cuenta válida en VW-RP y cumplir los requisitos que VW-RP exige para jugar en su servidor, incluida la edad mínima.</li>
        <li>Ingresás con tu cuenta de VW-RP. Sos responsable de todo lo que se haga desde ella. No compartas tu sesión ni tu cuenta con nadie.</li>
        <li>Está prohibido compartir, vender, transferir o ceder cuentas, y usar cuentas alternativas para evadir sanciones, multiplicar beneficios o manipular el sitio (Normativas OOC de VW-RP, 2.1 y 2.2).</li>
        <li>Cada personaje mantiene su propia economía. Está prohibido usar el casino para pasar dinero entre personajes propios, directamente o con intermediarios, por ejemplo perdiendo a propósito contra otro jugador o usando el saldo como puente (Normativas OOC de VW-RP, 2.3).</li>
      </ol>

      <h2>3. Saldo, depósitos y retiros</h2>
      <ol>
        <li>Tu saldo en el casino es dinero de tu personaje que depositaste desde VW-RP. Los depósitos se hacen con el sistema de pagos de VW-RP y se acreditan cuando VW-RP los confirma.</li>
        <li>Al pedir un retiro, el monto se descuenta de tu saldo. El staff lo revisa y lo transfiere a la cuenta Fleeca que indiques, que tiene que ser del mismo personaje. Si el número que diste es incorrecto, la responsabilidad es tuya. Si el retiro se rechaza, el monto vuelve a tu saldo.</li>
        <li><strong>Los retiros de más de {money(WITHDRAW_REVIEW_OVER)} necesitan la aprobación previa del staff.</strong> Hasta que se resuelvan, esos fondos quedan congelados.</li>
        <li><strong>Lo mismo se aplica si retirás en partes.</strong> Se suman los retiros de los últimos {WITHDRAW_REVIEW_DAYS} días de tu cuenta de VW-RP, con todos sus personajes. Si el total pasa los {money(WITHDRAW_REVIEW_OVER)}, se congelan el retiro nuevo y los que estén pendientes de aprobación. Cuando el staff aprueba un retiro en revisión, la suma empieza de nuevo.</li>
        <li>Mientras tengas retiros congelados no podés pedir otros. En esos casos se abre automáticamente una consulta de soporte para que hables con el staff, que puede pedirte información antes de aprobar o rechazar.</li>
        <li>Vices Bets no presta dinero ni da crédito. Solo se puede apostar el saldo que ya tenés acreditado.</li>
        <li>Si recibís un saldo, premio o devolución por un error del sistema o de un tercero, no te pertenece: el staff puede corregirlo y descontarlo, aunque ya lo hayas usado o retirado.</li>
      </ol>

      <h2>4. Apuestas y resultados</h2>
      <ol>
        <li>Una apuesta queda hecha cuando el servidor la confirma. Desde ese momento no se puede cancelar.</li>
        <li>El resultado lo decide el servidor antes de cualquier animación, con un sistema verificable: podés comprobar cada jugada en <Link to="/docs/verificacion">Verificación de resultados</Link>. La animación solo muestra un resultado ya decidido.</li>
        <li>Cada juego tiene apuesta mínima, apuesta máxima y ganancia máxima por jugada (ver <Link to="/legal/especificaciones">Especificaciones</Link>). Si un premio supera la ganancia máxima, cobrás tu apuesta más la ganancia máxima, y nada más.</li>
        <li>Si se te corta la conexión, la apuesta se resuelve igual en el servidor y queda en tu historial.</li>
        <li>El registro del servidor es la constancia de cada apuesta, depósito, retiro y saldo. Ante cualquier diferencia entre lo que viste en pantalla y ese registro, vale el registro del servidor.</li>
        <li>Si un juego falla y paga un resultado que no corresponde según sus reglas publicadas, la jugada se anula: se te devuelve lo apostado y se descuenta lo cobrado de más.</li>
      </ol>

      <h2>5. Membresías y compras en la tienda</h2>
      <ol>
        <li>Las membresías VIP y demás artículos de la tienda se descuentan de tu saldo y se pagan solo con dinero del juego que hayas depositado: las ganancias y el bono no sirven para comprarlos. Nunca se pagan con dinero real.</li>
        <li>Cada compra es definitiva desde que se confirma y no se reintegra, salvo que haya sido por un error del sistema.</li>
        <li>Los beneficios, precios y duraciones pueden cambiar. Una membresía ya comprada se respeta hasta que venza.</li>
      </ol>

      <h2>6. Conductas prohibidas</h2>
      <p>Está prohibido:</p>
      <ul>
        <li>Aprovechar errores del sitio para generar dinero, duplicar saldos o evitar límites, en lugar de reportarlos (Normativas OOC de VW-RP, 3.2).</li>
        <li>Usar programas, scripts, bots, macros o cualquier automatización que juegue por vos o te dé ventaja (Normativas OOC de VW-RP, 3.1 y 3.3).</li>
        <li>Intentar acceder a cuentas ajenas, a partes del sitio que no te corresponden, o alterar, atacar o sobrecargar el sitio.</li>
        <li>Comprar, vender o intercambiar saldo, apuestas o cuentas por dinero real o por cualquier cosa fuera del juego.</li>
        <li>Ponerse de acuerdo con otros jugadores para manipular resultados, rankings o promociones.</li>
        <li>Presentar capturas, registros o pruebas falsificadas o editadas en reclamos o reportes (Normativas OOC de VW-RP, 3.4).</li>
        <li>Acosar, amenazar o insultar a otros jugadores o al staff, dentro o fuera del sitio (Normativas OOC de VW-RP, 1.1).</li>
      </ul>

      <h2>7. Medidas que puede tomar el staff</h2>
      <ol>
        <li>Si se detecta una conducta prohibida o un error de sistema, el staff de Vices Bets puede, en proporción a lo ocurrido: anular apuestas, corregir o retener saldos, quitar beneficios, suspender o cerrar la cuenta en el casino, y avisar al staff de VW-RP para que aplique sus propias sanciones.</li>
        <li>Mientras se revisa un caso, el saldo involucrado puede quedar retenido. La retención no es una sanción: se libera si se comprueba que no hubo irregularidad.</li>
        <li>Las medidas se basan en los registros del servidor y en las pruebas disponibles, y se informan a la persona afectada.</li>
      </ol>

      <h2>8. Reclamos</h2>
      <ol>
        <li>Si algo no te cierra (una apuesta, un saldo, un depósito o una medida del staff), reclamá al staff de Vices Bets con el número de apuesta o de movimiento y, si tenés, una captura.</li>
        <li>Antes de reclamar por un resultado, revisalo en <Link to="/docs/verificacion">Verificación de resultados</Link>: ahí se puede comprobar que no fue cambiado.</li>
        <li>Si la respuesta no te conforma, podés pedir revisión al staff de VW-RP por sus vías oficiales. La simple disconformidad con un resultado de juego no es motivo de reclamo.</li>
      </ol>

      <h2>9. Datos que guardamos</h2>
      <ol>
        <li>Guardamos lo necesario para que el casino funcione: tu identificador de cuenta de VW-RP, los nombres de tus personajes, tu saldo, tus apuestas, tus movimientos y lo que cargues en tu perfil.</li>
        <li><strong>No guardamos tu dirección IP</strong> ni datos de la vida real. Solo usamos las cookies necesarias para ingresar y mantener tu sesión abierta. No usamos cookies de publicidad ni de seguimiento.</li>
        <li>No vendemos ni compartimos tus datos. Solo los usamos para operar el casino y, si hace falta, para resolver reclamos o reportes con el staff de VW-RP.</li>
      </ol>

      <h2>10. Disponibilidad y responsabilidad</h2>
      <ol>
        <li>Vices Bets se ofrece tal como está, como entretenimiento. Puede haber cortes, mantenimiento, cambios en los juegos o cierre del servicio.</li>
        <li>Si el sitio cierra o cambia, el saldo de cada personaje se respeta según el registro del servidor y se informará cómo retirarlo.</li>
        <li>Como no hay dinero real en juego, Vices Bets no responde por pérdidas de dinero real, ni por pérdidas de dinero del juego que resulten del funcionamiento normal de los juegos.</li>
      </ol>

      <h2>11. Juego responsable</h2>
      <p>Aunque sea dinero del juego, apostar puede afectar tu rol y tu tiempo. Si querés que te bloqueemos el acceso por un tiempo, pedíselo al staff. Más información en <Link to="/legal/juego-responsable">Juego responsable</Link>.</p>

      <h2>12. Cambios</h2>
      <p>Estos términos pueden cambiar. La versión vigente es siempre la publicada en esta página, con su fecha. Los cambios no afectan apuestas ya resueltas.</p>
    </>
  );
}

/**
 * Términos IC: el contrato, dentro del rol, entre la empresa Vices Bets y cada cliente (personaje),
 * basado en la Constitución y el Código Penal del Estado de San Andreas publicados en el foro de VW-RP.
 */
export function TermsIC() {
  return (
    <>
      <p className="faint">Versión del {TERMS_VERSION}. Documento dentro del rol (IC). Para las reglas del sitio fuera del rol, mirá los <Link to="/legal/terminos">Términos OOC</Link>.</p>
      <p>Estas condiciones forman el contrato entre <strong>Vices Bets</strong> (en adelante, «la Casa»), establecimiento de juegos de azar que opera en la ciudad de Los Santos, Estado de San Andreas, y toda persona que use sus servicios (en adelante, «el Cliente»). Al abrir una cuenta, depositar, apostar, retirar o comprar en la Casa, el Cliente declara haberlas leído y las acepta en su totalidad.</p>

      <h2>Artículo 1. Marco legal</h2>
      <ol>
        <li>La Casa actúa conforme a la Constitución del Estado de San Andreas y al Código Penal del Estado de San Andreas, y a las leyes, ordenanzas y resoluciones judiciales que se dicten conforme a ellos.</li>
        <li>La actividad de la Casa es lícita: ninguna ley del Estado prohíbe ni sanciona la explotación de juegos de azar, y nadie puede ser sancionado por una conducta que no esté prevista como infracción o delito (Código Penal, § 003, principio de legalidad). Las directivas, protocolos o normas técnicas no pueden crear delitos ni prohibiciones sin ley (Código Penal, § 017).</li>
        <li>La Casa ejerce su derecho a adquirir y proteger sus bienes y a desarrollar su actividad (Constitución, Art. I, § 1). Cualquier tributo sobre la actividad solo se aplicará si fue establecido por una ley u ordenanza que identifique al obligado, el hecho gravado, la base de cálculo y la tasa, y su liquidación podrá impugnarse (Constitución, Art. X, § 1).</li>
        <li>Si en el futuro se dicta una ley u ordenanza que regule los juegos de azar, la Casa la cumplirá desde su entrada en vigor, sin efecto retroactivo sobre las operaciones ya realizadas (Código Penal, § 004).</li>
        <li>Las referencias a la Constitución y al Código Penal se entienden hechas al texto vigente al momento de cada hecho.</li>
      </ol>

      <h2>Artículo 2. El Cliente</h2>
      <ol>
        <li>El Cliente declara ser mayor de edad según las leyes del Estado y actuar en nombre propio.</li>
        <li>El Cliente declara que los fondos que deposita le pertenecen y tienen origen lícito.</li>
        <li>Está prohibido operar con la identidad o los datos de otra persona. Hacerlo para obtener dinero, servicios o acceso a fondos constituye usurpación de identidad (Código Penal, § 076).</li>
        <li>La Casa puede pedir que el Cliente acredite su identidad antes de pagar un retiro o un premio importante.</li>
      </ol>

      <h2>Artículo 3. Fondos y pagos</h2>
      <ol>
        <li>El saldo del Cliente en la Casa corresponde a los fondos que depositó, más sus premios y menos sus apuestas y compras. La Casa no presta dinero ni concede crédito.</li>
        <li>Los registros electrónicos de la Casa (apuestas, depósitos, retiros y saldos) son documentos de la Casa y tienen el mismo valor que sus equivalentes en papel (Código Penal, § 016). Ante una diferencia entre lo que el Cliente vio y esos registros, valen los registros.</li>
        <li>Todo retiro superior a {money(WITHDRAW_REVIEW_OVER)} requiere la aprobación previa de la Casa. La misma regla rige para los retiros fraccionados: si los solicitados por el Cliente en un período de {WITHDRAW_REVIEW_DAYS} días superan en conjunto esa suma, la Casa congela los fondos pendientes de pago y se comunica con el Cliente antes de resolver.</li>
        <li>Los fondos congelados siguen siendo del Cliente. Si la Casa aprueba el retiro, los paga; si lo rechaza, los reintegra a su saldo, salvo lo previsto en este artículo para pagos erróneos y fondos de origen ilícito.</li>
        <li>Todo pago hecho por error de la Casa o de sus sistemas debe ser devuelto. El Cliente que, a sabiendas, retiene, usa o retira un pago erróneo ocultando el error para quedarse con ese dinero comete fraude patrimonial (Código Penal, § 074), además de quedar obligado a devolverlo.</li>
        <li>La Casa no aceptará fondos cuyo origen ilícito conozca, ni operaciones destinadas a ocultar el origen, la titularidad o el destino de ganancias de delitos (Código Penal, § 079, blanqueo de capitales). Si hay indicios concretos, la Casa puede rechazar la operación y retener los fondos mientras lo informa a las autoridades competentes. La Casa no pierde los fondos que recibió de buena fe (Código Penal, § 178).</li>
      </ol>

      <h2>Artículo 4. Apuestas y premios</h2>
      <ol>
        <li>Una apuesta es firme desde que la Casa la confirma y no puede cancelarse.</li>
        <li>Los resultados los determina un sistema verificable: el Cliente puede comprobar que ningún resultado fue cambiado después de su apuesta. La Casa garantiza que no manipula resultados.</li>
        <li>Cada juego tiene apuesta mínima, apuesta máxima y premio máximo por jugada, publicados en las Especificaciones. Si un premio supera el máximo, la Casa paga la apuesta más el premio máximo y queda liberada por el resto.</li>
        <li>Una jugada resuelta por una falla del sistema, contraria a las reglas publicadas del juego, es nula: la Casa devuelve lo apostado y recupera lo pagado de más.</li>
        <li>La Casa paga los premios exclusivamente al Cliente titular de la cuenta.</li>
      </ol>

      <h2>Artículo 5. Conductas prohibidas</h2>
      <p>Sin perjuicio de las acciones penales que correspondan, queda prohibido y faculta a la Casa a aplicar el Artículo 6:</p>
      <ul>
        <li>Obtener dinero de la Casa mediante engaño, información falsa u ocultando hechos relevantes (fraude patrimonial, Código Penal, § 074).</li>
        <li>Presentar comprobantes, recibos o documentos privados falsos o alterados (Código Penal, § 075), o documentos públicos falsos para acreditar identidad o fondos (Código Penal, § 034).</li>
        <li>Acceder sin autorización a los sistemas de la Casa, extraer sus datos o alterar su funcionamiento (intrusión informática, Código Penal, § 077).</li>
        <li>Exigir pagos, premios o ventajas a la Casa o a su personal bajo amenazas (extorsión, Código Penal, § 078).</li>
        <li>Usar la Casa para ocultar el origen de ganancias de delitos (blanqueo de capitales, Código Penal, § 079).</li>
        <li>Quedarse con fondos que la Casa entregó bajo obligación de devolverlos o darles un destino determinado (apropiación indebida, Código Penal, § 080).</li>
        <li>Dañar instalaciones, equipos o bienes de la Casa (Código Penal, § 070), entrar o permanecer en sus instalaciones sin autorización o negarse a salir tras ser requerido (Código Penal, § 069), o alterar el orden en ellas (Código Penal, § 094).</li>
        <li>Ofrecer dinero o ventajas al personal de la Casa para obtener un trato o resultado indebido.</li>
      </ul>

      <h2>Artículo 6. Medidas de la Casa</h2>
      <ol>
        <li>Ante una conducta prohibida, un error de sistema o indicios concretos de irregularidad, la Casa puede, de forma proporcionada: anular las jugadas afectadas, retener los fondos involucrados mientras se revisa el caso, cerrar la cuenta y reservarse el derecho de admisión.</li>
        <li>La retención de fondos es una medida de resguardo y no una pena. Si la revisión no confirma la irregularidad, la Casa libera los fondos.</li>
        <li>La Casa nunca negará el servicio por origen, raza, sexo, identidad, religión, discapacidad u opinión (Constitución, Art. I, § 1). El derecho de admisión se ejerce solo por las causas de estas condiciones.</li>
        <li>La Casa y su personal no detienen, registran ni interrogan a nadie: esas facultades son de las autoridades (Código Penal, § 166). Ante un posible delito, la Casa da aviso a la policía o a la fiscalía y aporta sus registros.</li>
        <li>La Casa puede reclamar la reparación civil de los daños que sufra, con independencia de cualquier proceso penal (Código Penal, § 180), y pedir la restitución de lo que se le haya quitado (Código Penal, § 177).</li>
      </ol>

      <h2>Artículo 7. Responsabilidad de la Casa</h2>
      <ol>
        <li>La Casa responde ante el Cliente por el saldo acreditado en su cuenta según sus registros.</li>
        <li>Los juegos de azar implican la posibilidad de perder lo apostado. Las pérdidas que resulten del funcionamiento normal de los juegos son un riesgo aceptado por el Cliente y no generan responsabilidad para la Casa.</li>
        <li>La Casa no responde por las interrupciones del servicio. Las apuestas confirmadas antes de una interrupción se resuelven igual.</li>
        <li>El Cliente es responsable de las operaciones hechas con su cuenta.</li>
      </ol>

      <h2>Artículo 8. Privacidad</h2>
      <ol>
        <li>La Casa protege la información de sus clientes. Sus registros, comunicaciones y datos están amparados frente a registros e incautaciones irrazonables (Constitución, Art. I, § 5).</li>
        <li>La Casa solo entregará información de un Cliente a las autoridades ante una orden judicial fundada que la describa con precisión, o con el consentimiento del Cliente, salvo cuando la propia Casa denuncie un delito cometido contra ella.</li>
        <li>Los registros que la Casa aporte como prueba se obtienen y conservan de forma lícita en el curso normal de su actividad (Código Penal, § 155).</li>
      </ol>

      <h2>Artículo 9. Reclamos y tribunales</h2>
      <ol>
        <li>El Cliente debe presentar primero su reclamo a la Casa, por escrito, con el número de la apuesta o del movimiento. La Casa responderá de forma fundada.</li>
        <li>Si el reclamo no se resuelve, cualquiera de las partes puede acudir al Tribunal Superior del Condado de Los Santos, competente en primera instancia para las causas civiles (Constitución, Art. VI, §§ 1 y 2), sin perjuicio del derecho de toda persona a pedir tutela judicial (Constitución, Art. I, § 14).</li>
        <li>Quien denuncie falsamente a la Casa o a su personal, o declare en falso en un proceso, responde según la ley (Código Penal, §§ 030 y 033).</li>
      </ol>

      <h2>Artículo 10. Disposiciones finales</h2>
      <ol>
        <li>Si alguna cláusula fuera declarada inválida, las demás siguen vigentes.</li>
        <li>Nada en estas condiciones limita los derechos que la Constitución reconoce a las personas.</li>
        <li>La Casa puede modificar estas condiciones. La versión vigente es la publicada, con su fecha, y los cambios no afectan operaciones ya realizadas.</li>
      </ol>
    </>
  );
}
