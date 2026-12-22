import { money } from '../lib/format';
import { WITHDRAW_REVIEW_DAYS, WITHDRAW_REVIEW_OVER } from '../../../shared/withdrawals';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, post } from '../lib/api';
import { dateTime } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { session, toast, useStore } from '../lib/store';
import { refreshSupportBadge } from '../lib/support';
import { Icon } from '../components/Icon';
import { showError } from '../games/shell';
import {
  SUPPORT_BODY_MAX, SUPPORT_CATEGORIES, SUPPORT_CATEGORY_IDS, SUPPORT_OPEN_MAX, SUPPORT_STATUS_NAMES, SUPPORT_SUBJECT_MAX,
  cleanSubject, cleanSupportBody, type SupportCategory, type SupportMessage, type SupportStatus, type SupportTicket, type SupportTicketSummary,
} from '../../../shared/support';

export function StatusPill({ status }: { status: SupportStatus }) {
  return <span className={`sup-status ${status}`}>{SUPPORT_STATUS_NAMES[status]}</span>;
}

/** La conversación de una consulta. El staff ve además las notas internas. */
export function Thread({ messages, staffView }: { messages: SupportMessage[]; staffView?: boolean }) {
  return (
    <ol className="sup-thread">
      {messages.map((m) => (
        <li key={m.id} className={`sup-msg ${m.fromStaff ? 'staff' : 'player'} ${m.internal ? 'internal' : ''} ${staffView ? 'mirror' : ''}`}>
          <div className="sup-msg-head">
            <b>{m.author}</b>
            {m.fromStaff && !staffView && <span className="sup-staff-tag">Staff</span>}
            {m.internal && <span className="sup-internal-tag">Nota interna · el jugador no la ve</span>}
            <span className="faint">{dateTime(m.createdAt)}</span>
          </div>
          <div className="sup-msg-body">{m.body.split('\n').map((l, k) => <span key={k}>{k > 0 && <br />}{l}</span>)}</div>
        </li>
      ))}
    </ol>
  );
}

/** Caja para escribir una respuesta. */
export function ReplyBox({ onSend, busy, placeholder, extra, disabledReason }: {
  onSend: (text: string) => Promise<boolean>; busy: boolean; placeholder: string; extra?: ReactNode; disabledReason?: string | null;
}) {
  const [text, setText] = useState('');
  const check = text.trim() ? cleanSupportBody(text) : null;
  if (disabledReason) return <div className="sup-closed">{disabledReason}</div>;
  return (
    <form className="sup-reply" onSubmit={async (e) => { e.preventDefault(); if (check?.ok && (await onSend(text))) setText(''); }}>
      <textarea className="input" rows={4} value={text} maxLength={SUPPORT_BODY_MAX} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) (e.currentTarget.form as HTMLFormElement).requestSubmit(); }} />
      <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <span className="faint" style={{ fontSize: 12 }}>{check && !check.ok ? <span style={{ color: 'var(--loss)' }}>{check.error}</span> : `${text.length} / ${SUPPORT_BODY_MAX} · Ctrl + Enter para enviar`}</span>
        <div className="row-gap">
          {extra}
          <button className="btn btn-primary btn-sm" disabled={busy || !check?.ok}>{busy ? 'Enviando…' : 'Enviar'}</button>
        </div>
      </div>
    </form>
  );
}

function NewTicket({ onCreated }: { onCreated: (t: SupportTicket) => void }) {
  const { search } = { search: new URLSearchParams(location.search) };
  const [category, setCategory] = useState<SupportCategory | ''>(() => (search.get('apuesta') ? 'apuesta' : ''));
  const [subject, setSubject] = useState('');
  const [bet, setBet] = useState(() => search.get('apuesta')?.replace(/\D/g, '').slice(0, 9) ?? '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const subj = subject.trim() ? cleanSubject(subject) : null;
  const msg = text.trim() ? cleanSupportBody(text) : null;
  const ready = category && subj?.ok && msg?.ok && !busy;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      const r = await post<{ ticket: SupportTicket }>('/api/support/tickets', { category, subject, body: text, betId: bet ? Number(bet) : null });
      toast('Recibimos tu consulta. Te avisamos acá cuando te respondamos.', 'info');
      onCreated(r.ticket);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card sup-card sup-new" onSubmit={send}>
      <div className="card-head"><h2>Nueva consulta</h2><Link to="/soporte" className="btn btn-sm btn-ghost">Cancelar</Link></div>
      <div className="sup-new-body">
        <div className="field">
          <span className="label">¿Sobre qué es?</span>
          <div className="sup-cats" role="radiogroup" aria-label="Tema">
            {SUPPORT_CATEGORY_IDS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={category === c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>{SUPPORT_CATEGORIES[c]}</button>
            ))}
          </div>
        </div>
        <label className="field"><span className="label">Asunto</span>
          <input className="input" value={subject} maxLength={SUPPORT_SUBJECT_MAX} placeholder="En pocas palabras, qué pasó" onChange={(e) => setSubject(e.target.value)} />
          {subj && !subj.ok && <span className="field-help" style={{ color: 'var(--loss)' }}>{subj.error}</span>}
        </label>
        {(category === 'apuesta' || category === 'billetera' || bet) && (
          <label className="field"><span className="label">Número de apuesta <span className="faint">(opcional · lo ves en Mi cuenta → Historial, por ejemplo #1234)</span></span>
            <input className="input" inputMode="numeric" value={bet} placeholder="#" onChange={(e) => setBet(e.target.value.replace(/\D/g, '').slice(0, 9))} />
          </label>
        )}
        <label className="field"><span className="label">Contanos qué pasó <span className="faint">({text.length} / {SUPPORT_BODY_MAX})</span></span>
          <textarea className="input" rows={7} value={text} maxLength={SUPPORT_BODY_MAX} placeholder="Qué estabas haciendo, qué esperabas que pasara y qué pasó. Si es un depósito o un retiro, el monto y la hora aproximada." onChange={(e) => setText(e.target.value)} />
          {msg && !msg.ok && <span className="field-help" style={{ color: 'var(--loss)' }}>{msg.error}</span>}
        </label>
        <p className="faint" style={{ fontSize: 12, margin: 0 }}>No compartas contraseñas ni códigos: el staff nunca te los va a pedir. Podés tener hasta {SUPPORT_OPEN_MAX} consultas abiertas a la vez.</p>
        <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
          <button className="btn btn-primary" disabled={!ready}>{busy ? 'Enviando…' : 'Enviar consulta'}</button>
        </div>
      </div>
    </form>
  );
}

function TicketView({ id }: { id: number }) {
  const [t, setT] = useState<SupportTicket | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setT(null);
    api<{ ticket: SupportTicket }>(`/api/support/tickets/${id}`).then((r) => { setT(r.ticket); refreshSupportBadge(); }).catch(() => setMissing(true));
  }, [id]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [t?.messages.length]);
  if (missing) return <div className="card sup-card empty">No encontramos esa consulta. <Link to="/soporte">Volver a soporte</Link></div>;
  if (!t) return <div className="skeleton" style={{ height: 360 }} />;

  async function reply(text: string) {
    setBusy(true);
    try {
      setT((await post<{ ticket: SupportTicket }>(`/api/support/tickets/${id}/messages`, { body: text })).ticket);
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function close() {
    if (!confirm('¿Cerrar la consulta? Si después necesitás algo, podés abrir otra.')) return;
    setBusy(true);
    try {
      setT((await post<{ ticket: SupportTicket }>(`/api/support/tickets/${id}/close`)).ticket);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card sup-card">
      <div className="card-head sup-ticket-head">
        <div>
          <div className="row-gap" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="faint">#{t.id}</span>
            <StatusPill status={t.status} />
            <span className="faint" style={{ fontSize: 12.5 }}>{SUPPORT_CATEGORIES[t.category]}{t.betId ? ` · apuesta #${t.betId}` : ''}</span>
          </div>
          <h2>{t.subject}</h2>
        </div>
        <Link to="/soporte" className="btn btn-sm btn-ghost"><Icon name="back" size={15} /> Mis consultas</Link>
      </div>
      <div className="sup-ticket-body">
        <Thread messages={t.messages} />
        <div ref={end} />
        {t.status === 'respondido' && <p className="sup-hint">Te respondimos. Si con esto se resolvió, podés cerrar la consulta; si no, contestá abajo.</p>}
        <ReplyBox
          busy={busy}
          onSend={reply}
          placeholder="Escribí tu respuesta…"
          disabledReason={t.status === 'cerrado' ? 'Esta consulta está cerrada. Si necesitás algo más, abrí una nueva.' : null}
          extra={t.status !== 'cerrado' && <button type="button" className="btn btn-sm" disabled={busy} onClick={close}>Ya está resuelto</button>}
        />
      </div>
    </div>
  );
}

function MyTickets() {
  const [list, setList] = useState<SupportTicketSummary[] | null>(null);
  useEffect(() => { api<{ tickets: SupportTicketSummary[] }>('/api/support/tickets').then((r) => setList(r.tickets)).catch(showError); }, []);
  const open = list?.filter((t) => t.status !== 'cerrado').length ?? 0;
  return (
    <div className="card sup-card">
      <div className="card-head">
        <h2>Mis consultas</h2>
        <Link to="/soporte/nueva" className={`btn btn-sm btn-primary ${open >= SUPPORT_OPEN_MAX ? 'disabled' : ''}`} aria-disabled={open >= SUPPORT_OPEN_MAX}
          onClick={(e) => { if (open >= SUPPORT_OPEN_MAX) { e.preventDefault(); toast(`Ya tenés ${SUPPORT_OPEN_MAX} consultas abiertas. Esperá la respuesta o cerrá alguna.`, 'error'); } }}>
          <Icon name="plus" size={15} /> Nueva consulta
        </Link>
      </div>
      {!list ? <div className="skeleton" style={{ height: 120, margin: 16 }} /> : list.length === 0 ? (
        <div className="empty">Todavía no escribiste ninguna consulta. Si algo no anda o tenés una duda, escribinos.</div>
      ) : (
        <ul className="sup-list">
          {list.map((t) => (
            <li key={t.id}>
              <Link to={`/soporte/${t.id}`} className={t.unread ? 'unread' : ''}>
                <span className="sup-list-main">
                  <b>{t.unread && <i className="sup-dot" aria-label="Respuesta nueva" />}{t.subject}</b>
                  <span className="faint">#{t.id} · {SUPPORT_CATEGORIES[t.category]} · {dateTime(t.updatedAt)}</span>
                </span>
                <StatusPill status={t.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const FAQ: [string, ReactNode][] = [
  ['¿Qué es Vices Bets?', 'Es el casino online de Vinewood Roleplay (VW-RP). Se juega solamente con el dinero de tu personaje dentro del servidor: no se usa ni se gana dinero real.'],
  ['¿Cómo entro?', 'Tocá "Ingresar" y entrá con tu cuenta de VW-RP. No hace falta crear otra cuenta ni inventar una contraseña nueva: el casino usa el inicio de sesión oficial del servidor.'],
  ['¿Cómo cargo saldo?', <>Desde la <Link to="/perfil/billetera">Billetera</Link> pasás plata de la cuenta bancaria de tu personaje a tu saldo del casino. Lo que no uses lo podés retirar a tu cuenta.</>],
  ['¿Cómo retiro y cuánto tarda?', <>Lo pedís en la <Link to="/perfil/billetera">Billetera</Link> con el número de tu cuenta Fleeca. El staff lo aprueba y te lo transfiere: depende de que haya alguien disponible. Si pedís más de {money(WITHDRAW_REVIEW_OVER)}, de una vez o sumando tus retiros de {WITHDRAW_REVIEW_DAYS} días, queda congelado hasta que lo revisen y se abre una consulta para que hables con ellos.</>],
  ['¿Puedo pasarle saldo a otro jugador o a otro personaje mío?', 'No. El saldo es personal: no se puede transferir entre jugadores ni entre personajes de una misma persona, como marcan las normativas de VW-RP.'],
  ['¿Cuánto puedo apostar?', <>Cada juego tiene una apuesta mínima, una máxima y una ganancia máxima por jugada. Están todas en <Link to="/legal/especificaciones">Especificaciones</Link>.</>],
  ['¿Qué pasa si gano más que la ganancia máxima?', 'Cobrás tu apuesta más el tope de ganancia de ese juego. Está aclarado en Especificaciones y en los Términos.'],
  ['¿Cómo sé que los juegos no están arreglados?', <>Cada jugada sale de una semilla que se fija antes de que apuestes. Cuando terminás, podés comprobar en <Link to="/docs/verificacion">Juego justo</Link> que el resultado salió de esa semilla y que nadie lo cambió después.</>],
  ['Se me cortó internet en medio de una jugada, ¿pierdo la apuesta?', 'No. El resultado queda guardado en el servidor. En los juegos de varios pasos, como el Pollito o Minas, cuando volvés a entrar retomás la jugada donde la dejaste.'],
  ['¿Una apuesta se puede cancelar?', 'No: una vez confirmada, la apuesta es definitiva. Si un juego falla por un error nuestro, la jugada se anula y se te devuelve lo apostado.'],
  ['¿Qué son los pases VIP?', <>Son membresías de 30 días que se compran con el dinero que depositaste en la <Link to="/tienda">Tienda VIP</Link>. Dan colores, marcos y algunos juegos exclusivos para tu perfil. No se reembolsan.</>],
  ['¿Qué son los patrocinios?', <>Son negocios y personajes de VW-RP que acompañan al casino. Cada uno tiene su página en <Link to="/patrocinios">Patrocinios</Link>.</>],
  ['¿Puedo ocultar mi perfil?', 'Sí. Desde tu perfil lo podés poner como privado y deja de aparecer en Jugadores.'],
  ['¿Qué datos guardan de mí?', 'Solo lo necesario para que tu cuenta funcione: tu usuario de VW-RP, tu personaje y tu historial de apuestas. No guardamos tu dirección IP y solo usamos las cookies necesarias para mantener tu sesión.'],
  ['Tengo un problema o un reclamo, ¿qué hago?', 'Abrí una consulta en esta página. Si es sobre una jugada, poné el número de la apuesta (lo ves en Mi cuenta → Historial). El staff revisa cada caso con el registro del servidor y te responde acá mismo.'],
  ['¿Qué pasa si hago trampa o aprovecho un error?', <>El staff puede anular jugadas, retener saldo o aplicar sanciones según los <Link to="/legal/terminos">Términos</Link> y las normativas de VW-RP. Si encontrás un error, avisanos por acá: no lo aproveches.</>],
  ['Siento que estoy jugando de más.', <>Pasá por <Link to="/legal/juego-responsable">Juego responsable</Link>. Es un juego dentro del rol y la idea es que sea divertido.</>],
];

function Faq() {
  return (
    <section className="card sup-card sup-faq" id="preguntas">
      <div className="card-head"><h2>Preguntas frecuentes</h2></div>
      <div className="sup-faq-list">
        {FAQ.map(([q, a]) => (
          <details key={q}>
            <summary>{q}<Icon name="chevdown" size={16} /></summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** /soporte, /soporte/nueva y /soporte/:id */
export default function Support({ path }: { path: string }) {
  const { user, loaded } = useStore(session);
  const sub = path.slice('/soporte'.length).replace(/^\//, '');
  const ticketId = /^[1-9][0-9]{0,9}$/.test(sub) ? Number(sub) : null;
  // Ir a las preguntas frecuentes también cuando ya estás en /soporte (el router no avisa los cambios de #).
  const lastHash = useRef('');
  useEffect(() => {
    if (location.hash === '#preguntas' && lastHash.current !== location.href) { lastHash.current = location.href; document.getElementById('preguntas')?.scrollIntoView({ behavior: 'smooth' }); }
    if (location.hash !== '#preguntas') lastHash.current = '';
  });

  let main: ReactNode;
  if (!loaded) main = <div className="skeleton" style={{ height: 240 }} />;
  else if (!user) {
    main = (
      <div className="card sup-card sup-guest">
        <Icon name="help" size={26} />
        <div>
          <h2>¿Necesitás ayuda con tu cuenta?</h2>
          <p className="muted">Ingresá con tu cuenta de VW-RP para escribirle al staff y seguir tus consultas. Mientras tanto, fijate si tu duda está en las preguntas frecuentes.</p>
        </div>
        <Link to="/ingresar?volver=%2Fsoporte" className="btn btn-primary">Ingresar</Link>
      </div>
    );
  } else if (sub === 'nueva') main = <NewTicket onCreated={(t) => navigate(`/soporte/${t.id}`, true)} />;
  else if (ticketId) main = <TicketView key={ticketId} id={ticketId} />;
  else main = <MyTickets />;

  return (
    <div className="sup-page">
      <div className="page-banner">
        <div>
          <h1>Soporte</h1>
          <p className="muted">¿Algo no anduvo o tenés una duda? Escribinos y te respondemos acá. El staff nunca te va a pedir tu contraseña.</p>
        </div>
        <Icon name="help" size={56} />
      </div>
      <div className="sup-grid">
        <div className="sup-main">{main}</div>
        <Faq />
      </div>
    </div>
  );
}
