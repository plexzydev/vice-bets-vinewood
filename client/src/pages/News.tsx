import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { loadNews, newsDate, newsExcerpt } from './Lobby';

interface NewsItem { id: number; title: string; html: string; author: string; date: string }

/** Novedades del servidor VW-RP en tarjetas; al tocar una se lee completa. */
export default function News() {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState<NewsItem | null>(null);
  useEffect(() => {
    loadNews()
      .then((r) => {
        setItems(r.items);
        const id = Number(location.hash.slice(1));
        if (id) setOpen(r.items.find((n) => n.id === id) ?? null);
      })
      .catch(() => setErr(true));
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className="home">
      <section className="page-banner">
        <div>
          <h1>Novedades de VW-RP</h1>
          <p className="muted">Lo último que publicó el staff del servidor.</p>
        </div>
        <img src="/assets/textures/logo_spade.png" alt="" />
      </section>
      {err && <div className="row-empty">No se pudieron cargar las novedades. Probá de nuevo en un rato.</div>}
      <div className="news-grid">
        {!items && !err && [0, 1, 2, 3, 4, 5, 6, 7].map((i) => <div key={i} className="skeleton" style={{ height: 140, borderRadius: 10 }} />)}
        {items?.map((n) => (
          <button key={n.id} className="news-tile" onClick={() => setOpen(n)}>
            <b>{n.title}</b>
            <span className="muted">{newsExcerpt(n.html, 120)}</span>
            <small className="faint">Publicado el <b>{newsDate(n.date)}</b></small>
          </button>
        ))}
      </div>
      {items?.length === 0 && <div className="row-empty">Todavía no hay novedades.</div>}
      {open && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label={open.title} onMouseDown={(e) => e.target === e.currentTarget && setOpen(null)}>
          <article className="modal news-modal">
            <div className="news-modal-head">
              <div>
                <h2>{open.title}</h2>
                <small className="faint">{newsDate(open.date)}{open.author ? ` · ${open.author}` : ''}</small>
              </div>
              <button className="hd-icon" onClick={() => setOpen(null)} aria-label="Cerrar"><Icon name="close" size={18} /></button>
            </div>
            {/* HTML saneado en el servidor con lista blanca estricta (server/vwrp/public.ts) y protegido además por la CSP */}
            <div className="news-body" dangerouslySetInnerHTML={{ __html: open.html }} />
          </article>
        </div>
      )}
    </div>
  );
}
