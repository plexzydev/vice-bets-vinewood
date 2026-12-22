import type { ReactNode } from 'react';
import { Link } from '../lib/router';
import { money, mult } from '../lib/format';
import { catalog, useStore, type GameEntry } from '../lib/store';
import { isGameId, type GameId } from '../../../shared/catalog';
import { rouletteMultiplier } from '../../../shared/games/roulette';
import { diceMultiplier } from '../../../shared/games/dice';
import { minesMaxMultiplier, minesMultiplier } from '../../../shared/games/mines';
import { POKER_LABELS } from '../../../shared/games/poker';
import { CRASH_MAX_M100 } from '../../../shared/games/crash';
import { plinkoTable } from '../../../shared/games/plinko';
import { CHICKEN_LEVELS, CHICKEN_LEVEL_IDS, type ChickenLevel } from '../../../shared/games/chicken';
import { DocsShell } from './Docs';

const Pay = ({ rows }: { rows: [string, string][] }) => (
  <div className="table-wrap" style={{ maxWidth: 520 }}>
    <table className="table"><tbody>{rows.map(([a, b]) => <tr key={a}><td>{a}</td><td className="num"><b>{b}</b></td></tr>)}</tbody></table>
  </div>
);

const Sec = ({ win, lose, children }: { win: ReactNode; lose: ReactNode; children: ReactNode }) => (
  <>
    <h2>Cómo se juega</h2>
    {children}
    <h2>Cuándo ganás</h2>
    {win}
    <h2>Cuándo perdés</h2>
    {lose}
  </>
);

/** Cuánto cobrás con un monto y un multiplicador (centésimas), redondeado hacia abajo como en el servidor. */
const pays = (amount: number, m100: number) => money(Math.floor((amount * m100) / 100));

function body(id: GameId, e: GameEntry): ReactNode {
  const r = e.rtpBps;
  const pt = e.paytable;
  switch (id) {
    case 'ruleta': {
      const pleno = rouletteMultiplier('n0', r), doc = rouletteMultiplier('dozen1', r), par = rouletteMultiplier('red', r);
      return (
        <Sec
          win={<><p>Ganás con cada ficha que esté en una casilla que incluya el número que sale. El pago ya incluye tu ficha.</p>
            <Pay rows={[['Pleno (un número)', mult(pleno)], ['Docena o columna (12 números)', mult(doc)], ['Rojo/negro, par/impar, 1–18 / 19–36', mult(par)]]} /></>}
          lose={<p>Las fichas que estén en casillas que no incluyen el número se pierden. Si sale el 0, pierden todas las apuestas de afuera (rojo/negro, par/impar, mitades, docenas y columnas); solo gana quien tenga fichas en el 0.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Tocá <b>Comprar o vender fichas</b> (o <b>Caja</b>, sobre la mesa). En <b>Comprar fichas</b> elegí cuántas querés de cada valor: con $50.000 podés llevar una ficha de $50.000 o cincuenta de $1.000. Lo que no cambies queda como efectivo.</li>
            <li>Elegí una ficha de las que flotan sobre la mesa (la elegida sube y brilla).</li>
            <li>Tocá una casilla del paño. Cada toque pone otra ficha de ese valor; podés mezclar valores y casillas.</li>
            <li>¿Te arrepentiste? Antes de girar podés sacar una ficha: clic derecho sobre la casilla, o tocá <b>Sacar fichas</b> y después la casilla. La ficha vuelve a tus fichas.</li>
            <li>Tocá <b>Girar</b>. La cámara va a la rueda, la bola cae en un número del 0 al 36 y la cámara vuelve al paño.</li>
            <li>Cuando quieras irte, en la caja entrá a <b>Vender fichas</b>: te devuelve en efectivo exactamente lo que valen.</li>
          </ol>
          <h3>Tipos de apuesta</h3>
          <ul>
            <li><b>Pleno:</b> un solo número (0 a 36). Con $1.000 al 17, si sale el 17 cobrás {pays(1000, pleno)}.</li>
            <li><b>Docena:</b> 1 a 12, 13 a 24 o 25 a 36. Con $1.000 a la 2.ª docena, si sale cualquier número del 13 al 24 cobrás {pays(1000, doc)}.</li>
            <li><b>Columna:</b> una de las tres filas largas del paño (marcadas 2:1). Paga igual que la docena.</li>
            <li><b>Rojo o negro, par o impar, 1–18 o 19–36:</b> casi la mitad de los números. Con $1.000 a rojo, si sale rojo cobrás {pays(1000, par)}.</li>
          </ul>
          <h3>Apuestas entre números</h3>
          <p>Poniendo la ficha sobre una línea o una esquina del paño cubrís varios números a la vez. Al pasar el mouse se iluminan los números que cubre y el panel muestra cuánto paga.</p>
          <ul>
            <li><b>Caballo:</b> sobre la línea entre dos números vecinos (por ejemplo 17 y 20, o 0 y 2). Con $1.000, si sale cualquiera de los dos cobrás {pays(1000, rouletteMultiplier('s17_20', r))}.</li>
            <li><b>Transversal:</b> en el borde de abajo de una columna del paño: los tres números de esa fila (13, 14 y 15). Cobrás {pays(1000, rouletteMultiplier('t13', r))}. Con el 0 están los tríos 0-1-2 y 0-2-3.</li>
            <li><b>Cuadro:</b> en la esquina donde se juntan cuatro números (17, 18, 20 y 21). Cobrás {pays(1000, rouletteMultiplier('q17', r))}. En la esquina del 0 y el 1 están los primeros cuatro (0, 1, 2 y 3).</li>
            <li><b>Seisena:</b> en el borde de abajo, entre dos columnas: seis números (13 al 18). Cobrás {pays(1000, rouletteMultiplier('l13', r))}.</li>
          </ul>
          <p>Al pasar el mouse por una casilla, en el panel de abajo ves cuánto tenés apostado ahí.</p>
          <h3>Ejemplo con varias fichas</h3>
          <p>Ponés $1.000 al 17 y $1.000 a rojo ($2.000 en total). Sale el 17 (rojo): cobrás {pays(1000, pleno)} por el pleno y {pays(1000, par)} por el rojo. Si sale el 22 (negro), perdés las dos fichas. Si sale el 3 (rojo), cobrás solo el rojo: {pays(1000, par)}.</p>
          <h3>Botones</h3>
          <ul>
            <li><b>Deshacer</b> saca la última ficha que pusiste y la devuelve a tu pila.</li>
            <li><b>Limpiar</b> devuelve todas las fichas del paño a tu pila.</li>
            <li><b>Repetir</b> vuelve a poner las mismas fichas de la jugada anterior (si tenés las fichas).</li>
          </ul>
          <p>Lo que ganás vuelve a tu pila como fichas. Las fichas que no usás siguen siendo parte de tu saldo: con <b>Cambiar fichas → Devolver todas</b> las pasás de nuevo a saldo.</p>
        </Sec>
      );
    }
    case 'blackjack':
      return (
        <Sec
          win={<><p>Ganás si tu mano suma más que la del crupier sin pasarte de 21, o si el crupier se pasa de 21.</p>
            <Pay rows={[['Blackjack (As + 10 o figura con las dos primeras cartas)', pt ? mult(pt.blackjack) : '—'], ['Mano ganadora', pt ? mult(pt.win) : '—'], ['Empate con el crupier', 'Se devuelve la apuesta']]} /></>}
          lose={<p>Perdés si te pasás de 21 (aunque después el crupier también se pase), o si el crupier termina más cerca de 21 que vos. Si el crupier tiene blackjack, solo empatás si vos también tenés blackjack.</p>}>
          <h3>Valor de las cartas</h3>
          <ul>
            <li>Del 2 al 10: su número. J, Q y K: 10.</li>
            <li>El As vale 11, salvo que te pases de 21: ahí vale 1. Una mano con un As que vale 11 se llama <b>blanda</b> (por ejemplo, As + 6 = 17 blando: si pedís y viene un 9, pasa a valer 16 y no te pasás).</li>
          </ul>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y tocá <b>Repartir</b>. Recibís dos cartas boca arriba; el crupier, una boca arriba y otra boca abajo.</li>
            <li>Si tenés blackjack, se paga en el momento (salvo que el crupier también tenga).</li>
            <li>Si no, decidís qué hacer con tu mano (ver abajo). Cuando te plantás o te pasás, juega el crupier.</li>
            <li>El crupier da vuelta su carta y pide hasta sumar 17 o más. Con 17 se planta siempre.</li>
          </ol>
          <h3>Qué podés hacer</h3>
          <ul>
            <li><b>Pedir:</b> te dan una carta más. Podés pedir las veces que quieras mientras no te pases de 21.</li>
            <li><b>Plantarse:</b> te quedás con lo que tenés y juega el crupier.</li>
            <li><b>Doblar:</b> solo con tus dos primeras cartas. Duplicás la apuesta y recibís <b>una sola</b> carta más. Ejemplo: apostaste $1.000, tenés 11 y doblás: ahora apostás $2.000 y te llega una carta; si terminás con 21 y el crupier con 19, cobrás {pt ? pays(2000, pt.win) : '—'}.</li>
            <li><b>Dividir:</b> solo si tus dos primeras cartas tienen el mismo valor. Se separan en dos manos, cada una con una apuesta igual a la original, y se juegan por separado. Se puede dividir una vez.</li>
          </ul>
          <h3>Guía rápida</h3>
          <ul>
            <li>Con 11 o menos, pedir nunca te hace pasar: conviene pedir (o doblar con 10 u 11 si el crupier muestra una carta baja).</li>
            <li>Con 17 o más (duro), plantarse.</li>
            <li>Con 12 a 16, plantarse si el crupier muestra de 2 a 6 (es probable que se pase) y pedir si muestra 7 o más.</li>
            <li>Dividir siempre los Ases y los 8. Nunca dividir los 10 ni los 5.</li>
          </ul>
          <p>Se juega con mazo infinito: las cartas que ya salieron no cambian las probabilidades de la próxima.</p>
        </Sec>
      );
    case 'poker':
      return (
        <Sec
          win={<><p>Ganás si tu mano final es un par de J o mejor. El pago incluye tu apuesta.</p>
            <Pay rows={pt ? (Object.keys(POKER_LABELS) as (keyof typeof POKER_LABELS)[]).map((k) => [POKER_LABELS[k], mult(pt[k])]) : []} /></>}
          lose={<p>Si después del cambio no tenés al menos un par de J, Q, K o A, perdés la apuesta. Un par de 10 o menos no paga.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y tocá <b>Repartir</b>: recibís cinco cartas.</li>
            <li>Tocá las cartas que querés <b>guardar</b> (quedan marcadas). Las demás se cambian.</li>
            <li>Tocá <b>Cambiar</b>: las cartas sin marcar se reemplazan una sola vez y se paga la mano final.</li>
          </ol>
          <h3>Las manos, de mayor a menor</h3>
          <ul>
            <li><b>Escalera real:</b> 10, J, Q, K y A del mismo palo.</li>
            <li><b>Escalera de color:</b> cinco cartas seguidas del mismo palo (por ejemplo 5-6-7-8-9 de corazones).</li>
            <li><b>Póker:</b> cuatro cartas del mismo número.</li>
            <li><b>Full:</b> tres de un número y dos de otro (por ejemplo K-K-K-4-4).</li>
            <li><b>Color:</b> cinco cartas del mismo palo, no seguidas.</li>
            <li><b>Escalera:</b> cinco cartas seguidas de distintos palos. El As puede ir al principio (A-2-3-4-5) o al final (10-J-Q-K-A).</li>
            <li><b>Pierna:</b> tres cartas del mismo número.</li>
            <li><b>Doble par:</b> dos pares distintos.</li>
            <li><b>Par de J o más:</b> un par de J, Q, K o A.</li>
          </ul>
          <h3>Ejemplos</h3>
          <ul>
            <li>Te sale K♠ K♦ 7♣ 4♥ 2♠. Guardás los dos K y cambiás tres cartas. Si llega otro K tenés pierna; si no llega nada, igual cobrás el par de K: con $1.000, {pt ? pays(1000, pt.JACKS_OR_BETTER) : '—'}.</li>
            <li>Te salen cuatro cartas de corazones y una de trébol: guardás las cuatro de corazones y cambiás la otra buscando color.</li>
            <li>Si ya tenés una mano que paga (por ejemplo una escalera), guardá las cinco cartas.</li>
          </ul>
        </Sec>
      );
    case 'baccarat':
      return (
        <Sec
          win={<><p>Ganás si acertás qué mano termina más cerca de 9.</p>
            <Pay rows={pt ? [['Punto', mult(pt.player)], ['Banca', mult(pt.banker)], ['Empate', mult(pt.tie)]] : []} /></>}
          lose={<p>Perdés lo apostado a los lados que no ganan. Si sale empate, lo apostado a Punto y Banca se devuelve (no se pierde).</p>}>
          <h3>Valor de las cartas</h3>
          <p>Los 10 y las figuras valen 0, el As vale 1 y el resto su número. Solo cuenta la última cifra de la suma: 7 + 8 = 15 vale <b>5</b>; 9 + 9 = 18 vale <b>8</b>. Ninguna mano se pasa nunca.</p>
          <h3>Paso a paso</h3>
          <ol>
            <li>Repartí tu apuesta entre <b>Punto</b>, <b>Banca</b> y <b>Empate</b>. Podés usar uno solo o varios a la vez.</li>
            <li>Tocá <b>Repartir</b>: se dan dos cartas a Punto y dos a Banca.</li>
            <li>Según las reglas de abajo, cada mano puede recibir una tercera carta. Vos no decidís nada: las reglas son fijas.</li>
          </ol>
          <h3>Cuándo sale una tercera carta</h3>
          <ul>
            <li>Si Punto o Banca suman 8 o 9 con las dos primeras (<b>natural</b>), no se reparte más y se compara.</li>
            <li><b>Punto</b> pide con 0 a 5 y se planta con 6 o 7.</li>
            <li><b>Banca</b>, si Punto se plantó, pide con 0 a 5 y se planta con 6 o 7.</li>
            <li>Si Punto pidió, Banca decide según su total y la tercera carta de Punto: con 0–2 pide siempre; con 3 pide salvo que esa carta sea un 8; con 4 pide si es de 2 a 7; con 5 pide si es de 4 a 7; con 6 pide si es 6 o 7; con 7 se planta.</li>
          </ul>
          <h3>Ejemplos</h3>
          <ul>
            <li>Apostás $1.000 a Banca. Punto: 4 + K = 4, pide y recibe un 3 (total 7). Banca: 6 + Q = 6; como la tercera carta de Punto fue un 3 (no un 6 ni un 7), Banca se planta. Gana Punto 7 a 6 y perdés tu apuesta.</li>
            <li>Apostás $1.000 a Punto y $500 a Empate. Sale 9 a 9: el empate paga {pt ? pays(500, pt.tie) : '—'} y se te devuelven los $1.000 de Punto.</li>
          </ul>
        </Sec>
      );
    case 'dados': {
      const rows: [string, string, string][] = [
        ['Menos de 7', 'La suma da 2, 3, 4, 5 o 6', mult(diceMultiplier({ type: 'under7' }, r))],
        ['Más de 7', 'La suma da 8, 9, 10, 11 o 12', mult(diceMultiplier({ type: 'over7' }, r))],
        ['Exactamente 7', 'La suma da 7', mult(diceMultiplier({ type: 'seven' }, r))],
        ['Dobles', 'Los dos dados muestran el mismo número', mult(diceMultiplier({ type: 'doubles' }, r))],
      ];
      return (
        <Sec
          win={<><p>Ganás si los dos dados cumplen lo que apostaste.</p>
            <div className="table-wrap" style={{ maxWidth: 640 }}><table className="table"><tbody>{rows.map(([a, b, c]) => <tr key={a}><td><b>{a}</b></td><td className="muted">{b}</td><td className="num"><b>{c}</b></td></tr>)}</tbody></table></div>
            <h3>Suma exacta</h3>
            <Pay rows={[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((v) => [`Suma ${v}`, mult(diceMultiplier({ type: 'sum', value: v }, r))] as [string, string])} /></>}
          lose={<p>Si la suma no cumple lo que elegiste, perdés la apuesta. Ojo: con <b>Menos de 7</b> o <b>Más de 7</b>, si sale exactamente 7, perdés.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el tipo de apuesta (y el número, si es suma exacta).</li>
            <li>Elegí el monto y tocá <b>Tirar</b>. Los dados ruedan y se suma lo que muestran.</li>
          </ol>
          <h3>Por qué pagan distinto</h3>
          <p>Con dos dados hay 36 combinaciones. El 7 sale de 6 formas (1+6, 2+5, 3+4, 4+3, 5+2, 6+1); el 2 y el 12, de una sola. Por eso la suma 2 paga mucho más que el 7.</p>
          <h3>Ejemplos</h3>
          <ul>
            <li>$1.000 a <b>Más de 7</b>. Sale 5 y 4 (9): cobrás {pays(1000, diceMultiplier({ type: 'over7' }, r))}. Sale 3 y 4 (7): perdés.</li>
            <li>$1.000 a <b>Dobles</b>. Sale 3 y 3: cobrás {pays(1000, diceMultiplier({ type: 'doubles' }, r))}.</li>
            <li>$1.000 a <b>Suma 11</b>. Sale 6 y 5: cobrás {pays(1000, diceMultiplier({ type: 'sum', value: 11 }, r))}.</li>
          </ul>
        </Sec>
      );
    }
    case 'plinko': {
      const t8 = plinkoTable(8, 'medium', r), t16l = plinkoTable(16, 'low', r), t16h = plinkoTable(16, 'high', r);
      const row = (t: number[]) => t.map((m) => mult(m)).join(' · ');
      return (
        <Sec
          win={<p>Cobrás tu apuesta por el multiplicador del casillero donde cae la bola. Los casilleros de las puntas pagan más; los del centro, menos.</p>}
          lose={<p>En Plinko siempre cobrás algo, pero los casilleros del centro pagan menos de 1x: ahí recuperás solo una parte. Con $1.000 en un casillero de 0,5x cobrás $500.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto.</li>
            <li>Elegí el <b>riesgo</b> (bajo, medio o alto) y la cantidad de <b>filas</b> (de 8 a 16).</li>
            <li>Tocá <b>Tirar bola</b>. En cada clavo rebota a la izquierda o a la derecha hasta caer en un casillero. Podés tirar varias bolas seguidas (hasta 5 a la vez).</li>
          </ol>
          <h3>Filas</h3>
          <p>Con más filas la bola rebota más veces, así que es más difícil que llegue a las puntas, pero las puntas pagan mucho más. La bola casi siempre termina cerca del centro.</p>
          <h3>Riesgo</h3>
          <ul>
            <li><b>Bajo:</b> el centro paga cerca de 1x y las puntas poco. Resultados parejos.</li>
            <li><b>Medio:</b> el centro paga menos de 1x y las puntas bastante más.</li>
            <li><b>Alto:</b> el centro paga muy poco y las puntas, muchísimo. Mucha variación.</li>
          </ul>
          <h3>Tablas de ejemplo (de izquierda a derecha)</h3>
          <ul>
            <li>8 filas, riesgo medio: {row(t8)}</li>
            <li>16 filas, riesgo bajo: {row(t16l)}</li>
            <li>16 filas, riesgo alto: {row(t16h)}</li>
          </ul>
          <p>En la mesa, cada casillero muestra su multiplicador y su color va de verde (paga poco) a dorado (paga mucho).</p>
        </Sec>
      );
    }
    case 'tragamonedas':
      return (
        <Sec
          win={<><p>Ganás si en la línea del centro (la que marca el marco dorado) queda una de estas combinaciones:</p>
            <Pay rows={pt ? Object.entries(pt.labels as Record<string, string>).map(([k, label]) => [label, mult(pt.prizes[k])]) : []} /></>}
          lose={<p>Cualquier otra combinación no paga. Los símbolos que quedan arriba y abajo de la línea no cuentan.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto.</li>
            <li>Tocá <b>Girar</b>, o agarrá la palanca del costado de la máquina y arrastrala hacia abajo (hacia vos) hasta el fondo.</li>
            <li>Los tres rodillos frenan de a uno, de izquierda a derecha.</li>
          </ol>
          <h3>Cómo se leen las combinaciones</h3>
          <ul>
            <li><b>3 × símbolo:</b> los tres rodillos muestran el mismo símbolo en la línea. El de Vices (la pica) es el que más paga.</li>
            <li><b>2 × Cereza:</b> dos cerezas en la línea, en cualquier posición, y el tercer símbolo es otro.</li>
          </ul>
          <h3>Ejemplo</h3>
          <p>Apostás $1.000 y la línea queda Bar · Bar · Bar: cobrás {pt ? pays(1000, pt.prizes['BAR-3']) : '—'}. Si queda Bar · Bar · Campana, no paga.</p>
        </Sec>
      );
    case 'huerta': {
      const t = pt as { table: Record<string, number[]>; symbols: { code: string; name: string }[]; cap: number; freeSpins: number; retrigger: { min: number; spins: number }; multValues: number[] } | null;
      const sym = (i: number) => t?.symbols[i];
      return (
        <Sec
          win={<><p>Ganás con cada símbolo que aparezca <b>8 o más veces en cualquier lugar del tablero</b>, no hace falta que estén juntos ni en línea. Cuantos más y más valioso el símbolo, más paga. Algunos premios:</p>
            <Pay rows={t ? [
              [`8 × ${sym(0)!.name}`, mult(t.table[sym(0)!.code][0])], [`10 × ${sym(3)!.name}`, mult(t.table[sym(3)!.code][1])], [`8 × ${sym(7)!.name}`, mult(t.table[sym(7)!.code][0])],
              [`12 o más × ${sym(8)!.name}`, mult(Math.min(t.table[sym(8)!.code][2], t.cap))], ['Sol × 4 · 5 · 6', t.table.Z.map((v) => mult(v)).join(' · ')],
            ] : []} /></>}
          lose={<p>Si ningún símbolo llega a 8 en el tablero, la tirada no paga. 7 iguales no alcanzan.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y tocá <b>Girar</b>. Cae un tablero nuevo de 6 columnas por 5 filas.</li>
            <li>Los símbolos ganadores se iluminan y se muestra lo que paga cada uno.</li>
            <li>Desaparecen, los de arriba caen y entran símbolos nuevos. Si vuelve a haber 8 o más iguales, paga otra vez. Sigue hasta que no haya más.</li>
            <li>Todo lo que se juntó en esa tirada se cobra junto.</li>
          </ol>
          <h3>El sol y las tiradas gratis</h3>
          <p>Con 4 o más soles en el tablero cobrás su premio y ganás <b>{t?.freeSpins ?? 10} tiradas gratis</b>. Durante las tiradas gratis, {t?.retrigger.min ?? 3} o más soles suman {t?.retrigger.spins ?? 5} tiradas más.</p>
          <h3>Semillas multiplicadoras</h3>
          <p>Solo aparecen en las tiradas gratis y valen de 2x a 100x. Si la tirada tiene premio, se suman todas las semillas que quedaron en el tablero y el premio se multiplica por ese total. Si la tirada no tiene premio, las semillas no hacen nada.</p>
          <h3>Tope</h3>
          <p>Una jugada (tirada más tiradas gratis) paga como máximo {t ? mult(t.cap) : '5000x'} la apuesta. Si llega, se cobra el tope y la jugada termina.</p>
          <h3>Ejemplo</h3>
          <p>Apostás $1.000 y caen 9 {sym(0)?.name.toLowerCase() ?? ''}: cobrás {t ? pays(1000, t.table[sym(0)!.code][0]) : '—'}. Si además hay semillas de 2x y 5x (en tiradas gratis), ese premio se multiplica por 7.</p>
        </Sec>
      );
    }
    case 'boveda': {
      const t = pt as { table: Record<string, number[]>; symbols: { code: string; name: string }[]; cap: number; freeSpins: number; retrigger: { min: number; spins: number }; multValues: number[] } | null;
      const sym = (i: number) => t?.symbols[i];
      return (
        <Sec
          win={<><p>Ganás con cada símbolo que aparezca <b>8 o más veces en cualquier lugar del tablero</b>, no hace falta que estén juntos ni en línea. Cuantos más y más valioso el símbolo, más paga. Algunos premios:</p>
            <Pay rows={t ? [
              [`8 × ${sym(0)!.name}`, mult(t.table[sym(0)!.code][0])], [`10 × ${sym(3)!.name}`, mult(t.table[sym(3)!.code][1])], [`8 × ${sym(7)!.name}`, mult(t.table[sym(7)!.code][0])],
              [`12 o más × ${sym(8)!.name}`, mult(Math.min(t.table[sym(8)!.code][2], t.cap))], ['Caja fuerte × 4 · 5 · 6', t.table.Z.map((v) => mult(v)).join(' · ')],
            ] : []} /></>}
          lose={<p>Si ningún símbolo llega a 8 en el tablero, la tirada no paga. 7 iguales no alcanzan.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y tocá <b>Girar</b>. Cae un tablero nuevo de 6 columnas por 5 filas.</li>
            <li>Los símbolos ganadores se iluminan y se muestra lo que paga cada uno.</li>
            <li>Desaparecen, los de arriba caen y entran símbolos nuevos. Si vuelve a haber 8 o más iguales, paga otra vez. Sigue hasta que no haya más.</li>
            <li>Todo lo que se juntó en esa tirada se cobra junto.</li>
          </ol>
          <h3>La caja fuerte y las tiradas gratis</h3>
          <p>Con 4 o más cajas fuertes en el tablero cobrás su premio y ganás <b>{t?.freeSpins ?? 15} tiradas gratis</b>. Durante las tiradas gratis, {t?.retrigger.min ?? 3} o más cajas fuertes suman {t?.retrigger.spins ?? 5} tiradas más.</p>
          <h3>Fichas doradas</h3>
          <p>Pueden aparecer en cualquier tirada y valen de 2x a 100x. Si la tirada tiene premio, se suman todas las fichas doradas del tablero y el premio se multiplica por ese total. En las tiradas gratis, además, cada ficha que cae se suma a un <b>multiplicador acumulado</b> que no se borra hasta que terminan.</p>
          <h3>Tope</h3>
          <p>Una jugada (tirada más tiradas gratis) paga como máximo {t ? mult(t.cap) : '5000x'} la apuesta. Si llega, se cobra el tope y la jugada termina.</p>
          <h3>Ejemplo</h3>
          <p>Apostás $1.000 y caen 9 {sym(0)?.name.toLowerCase() ?? ''}: cobrás {t ? pays(1000, t.table[sym(0)!.code][0]) : '—'}. Si además hay fichas doradas de 2x y 5x, ese premio se multiplica por 7.</p>
        </Sec>
      );
    }
    case 'pollito': {
      const t = pt as Record<ChickenLevel, number[]> | null;
      return (
        <Sec
          win={<><p>Cada carril que cruzás sube el multiplicador. Cuando tocás <b>Retirar</b>, cobrás tu apuesta por el multiplicador del último carril que cruzaste.</p>
            <Pay rows={t ? CHICKEN_LEVEL_IDS.map((l) => [`${CHICKEN_LEVELS[l].name}: 1 · 5 · ${CHICKEN_LEVELS[l].lanes} carriles`, `${mult(t[l][0])} · ${mult(t[l][4])} · ${mult(t[l][t[l].length - 1])}`]) : []} /></>}
          lose={<p>Si un auto agarra al pollito, la partida termina y perdés toda la apuesta, aunque ya hayas cruzado carriles. Por eso conviene retirarse a tiempo.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y la dificultad.</li>
            <li>Tocá <b>Empezar</b>. Desde ese momento ya está decidido en qué carril pasa el auto.</li>
            <li>Tocá <b>Cruzar</b> (o la barra espaciadora) para avanzar un carril. Si pasa, el multiplicador sube.</li>
            <li>Tocá <b>Retirar</b> cuando quieras. Si llegás a la vereda de enfrente, se cobra solo.</li>
          </ol>
          <h3>Dificultades</h3>
          <ul>
            {CHICKEN_LEVEL_IDS.map((l) => <li key={l}><b>{CHICKEN_LEVELS[l].name}:</b> {CHICKEN_LEVELS[l].lanes} carriles. En cada uno, el auto agarra al pollito {Math.round(CHICKEN_LEVELS[l].p * 100)} de cada 100 veces.</li>)}
          </ul>
          <h3>Ejemplo</h3>
          <p>Apostás $1.000 en Medio. Cruzás 5 carriles y el multiplicador queda en {t ? mult(t.medio[4]) : '—'}: si retirás, cobrás {t ? pays(1000, t.medio[4]) : '—'}. Si cruzás uno más y pasa el auto, perdés los $1.000.</p>
        </Sec>
      );
    }
    case 'cascada': {
      const t = pt as { table: Record<string, number[]>; labels: Record<string, string>; cap: number } | null;
      return (
        <Sec
          win={<><p>Ganás con cada <b>grupo de 5 o más símbolos iguales</b> que se tocan por los lados (arriba, abajo, izquierda o derecha; en diagonal no cuenta). Cuanto más grande el grupo y más valioso el símbolo, más paga. Algunos premios:</p>
            <Pay rows={t ? [
              ['5 × Topacio', mult(t.table.TOPAZ[0])], ['8 × Esmeralda', mult(t.table.EMERALD[3])], ['5 × Diamante', mult(t.table.DIAMOND[0])],
              ['10 × Rubí', mult(t.table.RUBY[5])], ['5 × Corona', mult(t.table.CROWN[0])], ['15 o más × Corona', mult(Math.min(t.table.CROWN[10], t.cap))],
            ] : []} /></>}
          lose={<p>Si en el tablero no hay ningún grupo de 5 o más iguales, la tirada no paga. Un grupo de 4 no alcanza.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y tocá <b>Girar</b>. Cae un tablero nuevo de 5 × 5.</li>
            <li>Los grupos ganadores se iluminan y se muestra lo que paga cada uno.</li>
            <li>Los símbolos ganadores desaparecen, los de arriba caen y entran símbolos nuevos desde arriba.</li>
            <li>Si se forma otro grupo, vuelve a pagar y a caer. Sigue hasta que no queda ninguno: todo lo que se juntó en esa tirada se cobra junto.</li>
          </ol>
          <h3>Los símbolos</h3>
          <p>De menor a mayor premio: Topacio, Amatista, Zafiro, Esmeralda, Rubí, Diamante y Corona. Los de menor premio aparecen más seguido. La tabla completa está al costado del tablero.</p>
          <h3>Tope</h3>
          <p>Una tirada paga como máximo {t ? mult(t.cap) : '500x'} la apuesta, sumando todas sus caídas.</p>
          <h3>Ejemplo</h3>
          <p>Apostás $1.000 y aparece un grupo de 5 topacios: cobrás {t ? pays(1000, t.table.TOPAZ[0]) : '—'}. Caen nuevos símbolos y se arma un grupo de 6 zafiros: se suman {t ? pays(1000, t.table.SAPPHIRE[1]) : '—'} más.</p>
        </Sec>
      );
    }
    case 'rodillos': {
      const t = pt as { table: Record<string, number[]>; labels: Record<string, string>; cap: number } | null;
      const line = (v: number) => mult(Math.floor(v / 20));
      return (
        <Sec
          win={<><p>Hay 20 líneas fijas. Cada línea paga si muestra <b>3, 4 o 5 símbolos iguales seguidos desde el rodillo de la izquierda</b>. Se cobran todas las líneas ganadoras juntas. Premio de una línea, sobre tu apuesta total:</p>
            <Pay rows={t ? Object.entries(t.labels).map(([k, label]) => [label, `${line(t.table[k][0])} · ${line(t.table[k][1])} · ${line(t.table[k][2])}`]) : []} />
            <p className="faint">Los tres valores son para 3, 4 y 5 iguales.</p></>}
          lose={<p>Si ninguna línea tiene al menos 3 iguales desde la izquierda, la tirada no paga. Tres iguales que no empiezan en el primer rodillo no cuentan.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto. Se reparte en partes iguales entre las 20 líneas.</li>
            <li>Tocá <b>Girar</b>. Los cinco rodillos frenan de a uno, de izquierda a derecha.</li>
            <li>Si hay premio, se dibujan las líneas ganadoras y después se muestran de a una con lo que paga cada una.</li>
          </ol>
          <h3>El comodín</h3>
          <p>La pica de Vices reemplaza a cualquier símbolo para completar una línea. Cinco comodines en una línea dan el premio más alto del juego.</p>
          <h3>Ganancias menores a la apuesta</h3>
          <p>Como la apuesta se reparte entre 20 líneas, una línea chica puede pagar menos de lo que apostaste en total. En ese caso el resultado dice <b>Cobrás</b> y no <b>Ganaste</b>.</p>
          <h3>Tope</h3>
          <p>Una tirada paga como máximo {t ? mult(t.cap) : '500x'} la apuesta.</p>
        </Sec>
      );
    }
    case 'minas':
      return (
        <Sec
          win={<><p>Cada casilla segura que destapás sube el multiplicador. Cuando tocás <b>Retirar</b>, cobrás tu apuesta por el multiplicador de ese momento.</p>
            <Pay rows={[['1 mina, 5 casillas seguras', mult(minesMultiplier(1, 5, r))], ['3 minas, 1 casilla', mult(minesMultiplier(3, 1, r))], ['3 minas, 5 casillas', mult(minesMultiplier(3, 5, r))], ['5 minas, 5 casillas', mult(minesMultiplier(5, 5, r))], ['10 minas, 3 casillas', mult(minesMultiplier(10, 3, r))], ['24 minas, la única casilla segura', mult(minesMaxMultiplier(24, r))]]} /></>}
          lose={<p>Si destapás una mina, la partida termina y perdés toda la apuesta, aunque ya hayas destapado casillas seguras. Por eso conviene retirar a tiempo.</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto y cuántas minas hay escondidas en el tablero de 5 × 5 (de 1 a 24).</li>
            <li>Tocá <b>Empezar</b>. Las minas quedan fijas desde ese momento.</li>
            <li>Destapá casillas de a una. Cada casilla segura muestra un diamante y sube el multiplicador.</li>
            <li>Tocá <b>Retirar</b> cuando quieras para cobrar. Si destapás todas las casillas seguras, se cobra solo.</li>
          </ol>
          <h3>Cuántas minas elegir</h3>
          <ul>
            <li><b>Pocas minas (1 a 3):</b> es difícil perder, pero cada casilla sube poco el multiplicador.</li>
            <li><b>Muchas minas (10 o más):</b> cada casilla segura paga mucho, pero la chance de pisar una mina es alta desde el primer toque.</li>
          </ul>
          <h3>Ejemplo</h3>
          <p>Apostás $1.000 con 3 minas. Destapás 5 casillas seguras y el multiplicador queda en {mult(minesMultiplier(3, 5, r))}: si retirás, cobrás {pays(1000, minesMultiplier(3, 5, r))}. Si en vez de retirar tocás otra casilla y es una mina, perdés los $1.000.</p>
        </Sec>
      );
    case 'crash':
      return (
        <Sec
          win={<p>Cobrás tu apuesta por el multiplicador del momento en que retirás. Si el multiplicador llega al tope de {mult(CRASH_MAX_M100)}, se cobra solo a ese valor.</p>}
          lose={<p>Si el multiplicador explota antes de que retires, perdés la apuesta. Puede explotar en cualquier momento, incluso apenas arranca (en 1,00x).</p>}>
          <h3>Paso a paso</h3>
          <ol>
            <li>Elegí el monto.</li>
            <li>Si querés, poné un <b>retiro automático</b> (por ejemplo, 2,00x): si el multiplicador llega a ese valor, se retira solo.</li>
            <li>Tocá <b>Apostar</b>. El multiplicador arranca en 1,00x y sube cada vez más rápido.</li>
            <li>Tocá <b>Retirar</b> antes de que explote.</li>
          </ol>
          <h3>Retiro automático</h3>
          <p>Sirve para no depender de tu reacción ni de tu conexión: lo controla el servidor. Si ponés 2,00x y el multiplicador explota en 1,80x, perdés; si llega a 2,00x, cobrás el doble aunque después siga subiendo. Podés retirar a mano antes de llegar al automático.</p>
          <h3>Ejemplos</h3>
          <ul>
            <li>Apostás $1.000 y retirás en 1,50x: cobrás $1.500.</li>
            <li>Apostás $1.000 con retiro automático en 3,00x y explota en 7,20x: cobrás $3.000.</li>
            <li>Apostás $1.000 sin retiro automático y explota en 1,20x antes de que toques Retirar: perdés los $1.000.</li>
          </ul>
          <p>El momento del retiro lo toma el servidor cuando le llega tu pedido, no lo que muestra tu pantalla: con mala conexión, retirá con margen.</p>
        </Sec>
      );
  }
}

export function GameDocsPage({ path }: { path: string }) {
  const { games } = useStore(catalog);
  const id = path.slice('/docs/juegos/'.length);
  const e = isGameId(id) ? games.find((g) => g.id === id) : undefined;
  if (!e) {
    return (
      <DocsShell path="/docs/juegos" title="Cómo se juega">
        <p>Reglas, pagos y qué pasa cuando ganás o perdés en cada juego.</p>
        <div className="docs-games">
          {games.map((g) => <Link key={g.id} to={`/docs/juegos/${g.id}`} className="card card-pad"><b>{g.name}</b><span className="muted">{g.tagline}</span></Link>)}
        </div>
      </DocsShell>
    );
  }
  return (
    <DocsShell path={path} title={e.name}>
      <p className="muted">{e.tagline}. Apuesta de {`$${e.minBet.toLocaleString('es-AR')}`} a {`$${e.maxBet.toLocaleString('es-AR')}`}.</p>
      {body(e.id, e)}
      <p style={{ marginTop: 24 }}><Link to={`/juego/${e.id}`} className="btn btn-primary">Jugar a {e.name}</Link></p>
    </DocsShell>
  );
}
