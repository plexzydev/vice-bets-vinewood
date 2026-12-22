import type { ReactNode } from 'react';
import { Link } from '../lib/router';
import { money } from '../lib/format';
import { catalog, useStore } from '../lib/store';
import { PROFILE_RULES } from '../../../shared/profile';
import { TermsIC, TermsOOC } from './Terms';

const PAGES = [
  ['/legal/terminos', 'Términos y condiciones (OOC)'],
  ['/legal/terminos-ic', 'Términos y condiciones (IC)'],
  ['/legal/juego-responsable', 'Juego responsable'],
  ['/legal/especificaciones', 'Especificaciones'],
  ['/legal/perfil', 'Normas del perfil'],
  ['/docs/verificacion', 'Verificación de resultados'],
] as const;

export function DocsShell({ path, title, children }: { path: string; title: string; children: ReactNode }) {
  const { games } = useStore(catalog);
  return (
    <div className="docs">
      <nav className="docs-nav" aria-label="Documentación">
        <div className="eyebrow">Legales</div>
        {PAGES.slice(0, 5).map(([to, label]) => <Link key={to} to={to} aria-current={to === path ? 'page' : undefined}>{label}</Link>)}
        <div className="eyebrow">Docs</div>
        <Link to="/docs/juegos" aria-current={path === '/docs/juegos' ? 'page' : undefined}>Cómo se juega</Link>
        {games.map((g) => <Link key={g.id} to={`/docs/juegos/${g.id}`} className="sub" aria-current={path === `/docs/juegos/${g.id}` ? 'page' : undefined}>{g.name}</Link>)}
        <Link to="/docs/verificacion" aria-current={path === '/docs/verificacion' ? 'page' : undefined}>Verificación de resultados</Link>
      </nav>
      <article className="docs-body">
        <div className="docs-head photo-band" style={{ ['--photo' as string]: 'url(/img/cartas.png)', ['--photo-pos' as string]: 'right center' }}><h1>{title}</h1></div>
        {children}
      </article>
    </div>
  );
}

function ProfileRulesPage() {
  return (
    <>
      <p>Tu perfil (foto, portada, título, estado y presentación) lo ven otros jugadores del casino. Para que siga siendo parte del rol de VW-RP, vale lo siguiente:</p>
      <ol className="rules-list">
        {PROFILE_RULES.map((r) => <li key={r.title}><b>{r.title}.</b> {r.text}</li>)}
      </ol>
      <h2>Ejemplos de lo que no se permite</h2>
      <ul>
        <li>"Vengan a jugar a [otro servidor]", su logo de portada o una invitación de Discord.</li>
        <li>"Staff de [otro servidor]", "aliados de [otra comunidad]" o rivalidades con otros servidores.</li>
        <li>El nombre real, la cuenta de redes o la pareja de otro jugador.</li>
        <li>Una foto que imita al staff, al casino o a otro jugador.</li>
      </ul>
      <h2>Qué pasa si no se respetan</h2>
      <p>El sitio rechaza solo los enlaces y las direcciones web. Lo demás lo revisa el staff, que puede quitar la foto, la portada o los textos sin aviso y, si se repite, suspender la cuenta del casino. Cada acción del staff queda registrada con su motivo.</p>
      <h2>Aceptación</h2>
      <p>Para subir imágenes o escribir textos en tu perfil tenés que aceptar estas normas desde la página de Perfil. Si cambian, se te van a pedir de nuevo.</p>
    </>
  );
}

function Responsible() {
  return (
    <>
      <p>Aunque sea dinero del juego, apostar puede afectar tu rol y tu tiempo. Algunas recomendaciones:</p>
      <ul>
        <li>Definí antes cuánto vas a jugar y no lo superes para recuperar pérdidas.</li>
        <li>Tomate pausas. Ninguna racha anterior cambia el próximo resultado.</li>
        <li>Si querés que te bloqueen el acceso por un tiempo, pedíselo al staff de VW-RP.</li>
      </ul>
    </>
  );
}

const RULES: Record<string, string> = {
  ruleta: 'Ruleta europea de 37 números (0 a 36).',
  blackjack: 'Mazo infinito. El crupier se planta con 17. Se puede doblar con dos cartas y dividir una vez.',
  poker: 'Jacks or Better: cinco cartas, cambiás las que quieras una vez. Pagan los pares de J o mejores.',
  baccarat: 'Reglas clásicas de tercera carta. Si hay empate, las apuestas a Punto y Banca se devuelven.',
  dados: 'Dos dados. Apostás a la suma, a alto/bajo o a dobles.',
  plinko: 'De 8 a 16 filas y tres niveles de riesgo. La bola cae en un casillero con su multiplicador.',
  tragamonedas: 'Tres rodillos y una línea de pago.',
  huerta: 'Tablero de 6×5. Paga cada fruta que aparezca 8 o más veces en cualquier lugar; los ganadores caen y entran nuevos. 4 soles dan 10 tiradas gratis con semillas multiplicadoras. Tope de 5000x.',
  boveda: 'Tablero de 6×5. Paga cada símbolo que aparezca 8 o más veces en cualquier lugar. Las fichas doradas multiplican el premio; 4 cajas fuertes dan 15 tiradas gratis donde el multiplicador se acumula. Tope de 5000x.',
  pollito: 'Cruzás la calle carril por carril; cada carril sube el multiplicador. Cuatro dificultades (de 15 a 24 carriles). Si te agarra un auto, perdés. Retirá cuando quieras.',
  cascada: '(Retirado) Tablero de 5×5. Pagan los grupos de 5 o más iguales unidos por los lados; los ganadores caen y entran nuevos. Tope de 500x.',
  rodillos: '(Retirado) 5 rodillos, 3 filas y 20 líneas fijas. Pagan 3, 4 o 5 iguales desde la izquierda; el comodín reemplaza. Tope de 500x.',
  minas: 'Tablero de 5×5. Elegís cuántas minas hay; cada casilla segura sube el multiplicador. Retirá cuando quieras.',
  crash: 'El multiplicador sube hasta explotar. Retirá antes. Tope de 1000x: si llega, se cobra solo.',
};

function Specs() {
  const { games } = useStore(catalog);
  return (
    <>
      <p>Los montos se redondean hacia abajo al peso entero. La <b>ganancia máxima</b> es lo máximo que podés ganar en una jugada además de lo que apostaste: si un premio la supera, cobrás tu apuesta más ese tope.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Juego</th><th>Reglas</th><th className="num">Mínima</th><th className="num">Máxima</th><th className="num">Ganancia máxima</th></tr></thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.id}><td>{g.name}</td><td className="muted wrap">{RULES[g.id]}</td><td className="num">{money(g.minBet)}</td><td className="num">{money(g.maxBet)}</td><td className="num">{money(g.maxPayout)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function LegalPage({ path }: { path: string }) {
  if (path === '/legal/juego-responsable') return <DocsShell path={path} title="Juego responsable"><Responsible /></DocsShell>;
  if (path === '/legal/perfil') return <DocsShell path={path} title="Normas del perfil"><ProfileRulesPage /></DocsShell>;
  if (path === '/legal/especificaciones') return <DocsShell path={path} title="Especificaciones"><Specs /></DocsShell>;
  if (path === '/legal/terminos-ic') return <DocsShell path={path} title="Términos y condiciones (IC)"><TermsIC /></DocsShell>;
  return <DocsShell path="/legal/terminos" title="Términos y condiciones (OOC)"><TermsOOC /></DocsShell>;
}
