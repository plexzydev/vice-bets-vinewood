import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Link } from '../lib/router';
import { Icon } from '../components/Icon';
import { useSponsors } from '../lib/sponsors';
import type { SponsorPage } from '../../../shared/sponsors';

/** Encabezado "Vices Bets × logo del patrocinio". */
export function SponsorLockup({ name, logoUrl, size = 'lg' }: { name: string; logoUrl: string | null; size?: 'lg' | 'sm' }) {
  return (
    <div className={`sp-lockup sp-lockup-${size}`}>
      <img className="sp-lockup-vb" src="/assets/textures/logo_wordmark.png" alt="Vices Bets" />
      <span className="sp-lockup-x" aria-hidden="true">×</span>
      {logoUrl ? <img className="sp-lockup-logo" src={logoUrl} alt={name} /> : <span className="sp-lockup-name">{name}</span>}
    </div>
  );
}

/** Párrafos separados por una línea en blanco; dentro de cada uno se respetan los saltos de línea. */
function Paragraphs({ text }: { text: string | null }) {
  if (!text) return null;
  return <>{text.split(/\n{2,}/).map((para, k) => <p key={k}>{para.split('\n').map((l, j) => <span key={j}>{j > 0 && <br />}{l}</span>)}</p>)}</>;
}

/** Foto en grande, con flechas y teclado. */
function Lightbox({ images, index, name, onClose, onMove }: { images: string[]; index: number; name: string; onClose: () => void; onMove: (i: number) => void }) {
  const n = images.length;
  const go = (d: number) => onMove((index + d + n) % n);
  const touch = useRef<number | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && n > 1) go(-1);
      if (e.key === 'ArrowRight' && n > 1) go(1);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  });
  return (
    <div className="sp-lb" role="dialog" aria-modal="true" aria-label={`Imagen ${index + 1} de ${n} de ${name}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => { if (touch.current === null) return; const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 40 && n > 1) go(dx < 0 ? 1 : -1); touch.current = null; }}>
      <img src={images[index]} alt={`${name}, imagen ${index + 1} de ${n}`} />
      <button className="sp-lb-close" onClick={onClose} aria-label="Cerrar" autoFocus><Icon name="close" size={20} /></button>
      {n > 1 && (
        <>
          <button className="sp-lb-btn prev" onClick={() => go(-1)} aria-label="Imagen anterior"><Icon name="back" size={22} /></button>
          <button className="sp-lb-btn next" onClick={() => go(1)} aria-label="Imagen siguiente"><Icon name="chevron" size={22} /></button>
          <span className="sp-lb-count">{index + 1} / {n}</span>
        </>
      )}
    </div>
  );
}

/** Tira de fotos que se desliza de costado, con una línea de puntos que marca por dónde vas. */
function Gallery({ images, name }: { images: string[]; name: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const cards = () => Array.from(track.current?.children ?? []) as HTMLElement[];

  const sync = () => {
    const el = track.current;
    if (!el) return;
    const x = el.scrollLeft;
    let k = 0;
    cards().forEach((c, i) => { if (c.offsetLeft - el.offsetLeft <= x + 24) k = i; });
    if (x + el.clientWidth >= el.scrollWidth - 4) k = images.length - 1;
    setActive(k);
    setEdges({ start: x <= 4, end: x + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(() => { sync(); }, [images]);
  useEffect(() => {
    const onResize = () => sync();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const goTo = (k: number) => {
    const el = track.current, c = cards()[k];
    if (el && c) el.scrollTo({ left: c.offsetLeft - el.offsetLeft, behavior: 'smooth' });
  };
  const page = (d: number) => { const el = track.current; if (el) el.scrollBy({ left: d * el.clientWidth * 0.8, behavior: 'smooth' }); };

  if (!images.length) return null;
  return (
    <section className="sp-gal" aria-label={`Fotos de ${name}`}>
      {images.length > 1 && (
        <div className="sp-gal-line" role="tablist" aria-label="Ir a la foto">
          {images.map((src, k) => (
            <button key={src} role="tab" className={k <= active ? 'on' : ''} aria-selected={k === active} aria-label={`Ir a la foto ${k + 1}`} onClick={() => goTo(k)} />
          ))}
        </div>
      )}
      <div className="sp-gal-wrap">
        {!edges.start && <button className="sp-gal-btn prev" onClick={() => page(-1)} aria-label="Ver fotos anteriores"><Icon name="back" size={18} /></button>}
        <div className="sp-gal-track" ref={track} onScroll={sync}>
          {images.map((src, k) => (
            <button key={src} className="sp-gal-card" onClick={() => setOpen(k)} aria-label={`Ver la foto ${k + 1} en grande`}>
              <img src={src} alt={`${name}, foto ${k + 1}`} loading={k < 4 ? 'eager' : 'lazy'} onLoad={k === 0 ? sync : undefined} />
            </button>
          ))}
        </div>
        {!edges.end && <button className="sp-gal-btn next" onClick={() => page(1)} aria-label="Ver más fotos"><Icon name="chevron" size={18} /></button>}
      </div>
      {open !== null && <Lightbox images={images} index={open} name={name} onClose={() => setOpen(null)} onMove={setOpen} />}
    </section>
  );
}

export function SponsorDetail({ slug }: { slug: string }) {
  const [s, setS] = useState<SponsorPage | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setS(null);
    setMissing(false);
    api<{ sponsor: SponsorPage }>(`/api/sponsors/${encodeURIComponent(slug)}`).then((r) => setS(r.sponsor)).catch(() => setMissing(true));
  }, [slug]);
  if (missing) {
    return (
      <div className="card vip-gate">
        <Icon name="heart" size={28} />
        <h1>Ese patrocinio no existe</h1>
        <p className="muted">Puede que lo hayan sacado o que la dirección esté mal.</p>
        <div className="vip-gate-actions"><Link to="/patrocinios" className="btn btn-primary">Ver patrocinios</Link></div>
      </div>
    );
  }
  if (!s) return <div className="skeleton" style={{ height: 520 }} />;
  return <SponsorView s={s} />;
}

/** Dominio del link, para que se vea a dónde lleva antes de hacer clic. */
function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** De qué lado va la imagen de una sección: se alterna contando solo las que tienen imagen (la primera, a la izquierda). */
export function imageSide(secs: { imageUrl: string | null }[], k: number): 'left' | 'right' {
  const n = secs.slice(0, k).filter((x) => x.imageUrl).length;
  return n % 2 ? 'right' : 'left';
}

/** La página de un patrocinio. También la usa Administración como vista previa. */
export function SponsorView({ s }: { s: SponsorPage }) {
  const sections = s.sections.filter((x) => x.title || x.body || x.imageUrl); // una sección vacía no deja un hueco
  return (
    <article className="sp-page">
      <header className="sp-hero">
        <SponsorLockup name={s.name} logoUrl={s.logoUrl} />
      </header>
      <div className="sp-head">
        <div className="sp-head-text">
          <h1>{s.name}</h1>
          {s.tagline && <p className="sp-tagline">{s.tagline}</p>}
          {s.location && <p className="sp-loc"><Icon name="pin" size={15} /> {s.location}</p>}
        </div>
        {s.link && (
          <div className="sp-link">
            {s.linkText && <p className="sp-link-text">{s.linkText}</p>}
            <a className="btn btn-primary" href={s.link} target="_blank" rel="noopener noreferrer nofollow">Visitar {s.name}</a>
            <span className="faint">{hostOf(s.link)} · se abre en otra pestaña</span>
          </div>
        )}
      </div>
      <Gallery images={s.images} name={s.name} />
      {s.body && <div className="sp-body"><Paragraphs text={s.body} /></div>}
      {sections.map((sec, k) => (
        <section key={sec.id} className={`sp-sec ${sec.imageUrl ? '' : 'no-img'} ${imageSide(sections, k) === 'right' ? 'sp-flip' : ''}`}>
          {sec.imageUrl && <div className="sp-sec-img"><img src={sec.imageUrl} alt={sec.title ?? s.name} loading="lazy" /></div>}
          {(sec.title || sec.body) && (
            <div className="sp-sec-text">
              {sec.title && <h2>{sec.title}</h2>}
              <Paragraphs text={sec.body} />
            </div>
          )}
        </section>
      ))}
    </article>
  );
}

export default function Sponsors() {
  const { list, loaded } = useSponsors();
  return (
    <div className="sp-list-page">
      <div className="page-banner">
        <div>
          <h1>Patrocinios</h1>
          <p className="muted">Negocios y personajes de VW-RP que acompañan a Vices Bets.</p>
        </div>
      </div>
      {!loaded ? <div className="skeleton" style={{ height: 240 }} /> : list.length === 0 ? (
        <div className="empty">Todavía no hay patrocinios.</div>
      ) : (
        <div className="sp-grid">
          {list.map((s) => (
            <Link key={s.slug} to={`/patrocinios/${s.slug}`} className="sp-card">
              <div className="sp-card-logo">{s.logoUrl ? <img src={s.logoUrl} alt="" /> : <span>{s.name}</span>}</div>
              <div className="sp-card-text">
                <b>{s.name}</b>
                {s.tagline && <span className="muted">{s.tagline}</span>}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
