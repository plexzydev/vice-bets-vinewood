import { useEffect, useRef, useState } from 'react';
import { api, post, uploadImage } from '../lib/api';
import { toast } from '../lib/store';
import { dateTime } from '../lib/format';
import { Link } from '../lib/router';
import { Icon } from '../components/Icon';
import { showError } from '../games/shell';
import { loadSponsors } from '../lib/sponsors';
import { SponsorLockup, SponsorView, imageSide } from './Sponsors';
import {
  SLUG_MAX, SPONSOR_IMAGES_MAX, SPONSOR_LOCATION_MAX, SPONSOR_LINK_MAX, SPONSOR_LINK_TEXT_MAX, SPONSOR_NAME_MAX, SPONSOR_SECTIONS_MAX, SPONSOR_SECTION_BODY_MAX, SPONSOR_SECTION_TITLE_MAX, SPONSOR_TAGLINE_MAX, cleanSponsorLink, slugify, type SponsorAdmin, type SponsorSection,
} from '../../../shared/sponsors';

interface Draft { name: string; slug: string; tagline: string; location: string; link: string; linkText: string; visible: boolean }
const draftOf = (s: SponsorAdmin): Draft => ({ name: s.name, slug: s.slug, tagline: s.tagline ?? '', location: s.location ?? '', link: s.link ?? '', linkText: s.linkText ?? '', visible: s.visible });
const IMG_MB = 8;

/** Administración de patrocinios: crear, editar, ordenar, ocultar y borrar; logo e imágenes del carrusel. */
export default function AdminSponsors() {
  const [list, setList] = useState<SponsorAdmin[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api<{ sponsors: SponsorAdmin[] }>('/api/admin/sponsors').then((r) => setList(r.sponsors)).catch(showError);
  useEffect(() => { load(); }, []);
  const changed = (s: SponsorAdmin) => { setList((l) => l?.map((x) => (x.id === s.id ? s : x)) ?? null); loadSponsors(true); };

  async function create() {
    if (!newName.trim()) return;
    setBusy(true);
    try {
      const r = await post<{ sponsor: SponsorAdmin }>('/api/admin/sponsors', { name: newName });
      setList((l) => [...(l ?? []), r.sponsor]);
      setSel(r.sponsor.id);
      setNewName('');
      toast('Patrocinio creado. Está oculto hasta que lo publiques.', 'info');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function move(id: number, d: -1 | 1) {
    if (!list) return;
    const i = list.findIndex((x) => x.id === id);
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
    try {
      await post('/api/admin/sponsors/order', { ids: next.map((x) => x.id) });
      loadSponsors(true);
    } catch (e) {
      showError(e);
      load();
    }
  }

  const current = list?.find((x) => x.id === sel) ?? null;
  return (
    <div className="stack">
      <div className="card card-pad">
        <div className="between" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ fontSize: 17 }}>Patrocinios</h2>
            <p className="muted" style={{ fontSize: 13 }}>Negocios y personajes de VW-RP. Aparecen en el menú lateral y cada uno tiene su página con el encabezado “Vices Bets × logo”.</p>
          </div>
          <form className="adm-sp-new" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <input className="input" placeholder="Nombre del patrocinio" value={newName} maxLength={SPONSOR_NAME_MAX} onChange={(e) => setNewName(e.target.value)} aria-label="Nombre del nuevo patrocinio" />
            <button className="btn btn-primary" disabled={busy || !newName.trim()}>Agregar</button>
          </form>
        </div>
      </div>

      <div className="adm-sp">
        <div className="card adm-sp-list">
          {!list ? <div className="skeleton" style={{ height: 200, margin: 16 }} /> : list.length === 0 ? <div className="empty">Todavía no hay patrocinios.</div> : list.map((s, i) => (
            <div key={s.id} className={`adm-sp-row ${s.id === sel ? 'on' : ''}`}>
              <button className="adm-sp-pick" onClick={() => setSel(s.id)}>
                <span className="adm-sp-logo">{s.logoUrl ? <img src={s.logoUrl} alt="" /> : <Icon name="handshake" size={16} />}</span>
                <span className="adm-sp-name"><b>{s.name}</b><span className="faint">/{s.slug}</span></span>
                <span className={`badge ${s.visible ? 'win' : ''}`}>{s.visible ? 'Publicado' : 'Oculto'}</span>
              </button>
              <div className="adm-sp-move">
                <button className="icon-btn" disabled={i === 0} onClick={() => move(s.id, -1)} aria-label={`Subir ${s.name}`}><Icon name="chevdown" size={14} className="flip" /></button>
                <button className="icon-btn" disabled={i === list.length - 1} onClick={() => move(s.id, 1)} aria-label={`Bajar ${s.name}`}><Icon name="chevdown" size={14} /></button>
              </div>
            </div>
          ))}
        </div>
        {current ? (
          <Editor key={current.id} s={current} onChange={changed} onDeleted={() => { setSel(null); load(); loadSponsors(true); }} />
        ) : (
          <div className="card empty">Elegí un patrocinio de la lista para editarlo, o agregá uno nuevo.</div>
        )}
      </div>
    </div>
  );
}

type Run = (label: string, fn: () => Promise<{ sponsor: SponsorAdmin }>, ok?: string) => Promise<SponsorAdmin | null>;

/** Una sección de la página: título, texto e imagen. */
function SectionItem({ s, sec, k, total, busy, run }: { s: SponsorAdmin; sec: SponsorSection; k: number; total: number; busy: string | null; run: Run }) {
  const [title, setTitle] = useState(sec.title ?? '');
  const [text, setText] = useState(sec.body ?? '');
  const fileIn = useRef<HTMLInputElement>(null);
  useEffect(() => { setTitle(sec.title ?? ''); setText(sec.body ?? ''); }, [sec.id, sec.title, sec.body]);
  const dirty = title !== (sec.title ?? '') || text !== (sec.body ?? '');
  const base = `/api/admin/sponsors/${s.id}/sections/${sec.id}`;
  const move = (dir: -1 | 1) => {
    const ids = s.sections.map((x) => x.id);
    const j = k + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[k], ids[j]] = [ids[j], ids[k]];
    run('secorder', () => post(`/api/admin/sponsors/${s.id}/sections-order`, { ids }));
  };
  async function upload(files: FileList | null) {
    const f = files?.[0];
    if (f) await run(`secimg${sec.id}`, () => uploadImage(`${base}/image`, f, IMG_MB));
    if (fileIn.current) fileIn.current.value = '';
  }
  return (
    <div className="adm-sp-section">
      <div className="adm-sp-section-head">
        <b>Sección {k + 1}</b>
        <span className="faint" style={{ fontSize: 12 }}>{sec.imageUrl ? (imageSide(s.sections, k) === 'right' ? 'imagen a la derecha' : 'imagen a la izquierda') : 'solo texto'}</span>
        <div className="row-gap" style={{ marginLeft: 'auto', gap: 2 }}>
          <button className="icon-btn" disabled={k === 0 || busy !== null} onClick={() => move(-1)} aria-label="Subir sección"><Icon name="back" size={14} className="rot90" /></button>
          <button className="icon-btn" disabled={k === total - 1 || busy !== null} onClick={() => move(1)} aria-label="Bajar sección"><Icon name="chevron" size={14} className="rot90" /></button>
          <button className="icon-btn danger" disabled={busy !== null} onClick={() => { if (confirm(`¿Borrar la sección ${k + 1}${sec.title ? ` “${sec.title}”` : ''}?`)) run('secdel', () => post(`${base}/delete`), 'Sección borrada.'); }} aria-label={`Borrar sección ${k + 1}`}><Icon name="close" size={14} /></button>
        </div>
      </div>
      <div className="adm-sp-section-body">
        <div className="adm-sp-section-img">
          {sec.imageUrl ? <img src={sec.imageUrl} alt="" /> : <span className="faint">Sin imagen</span>}
          <div className="row-gap" style={{ gap: 6 }}>
            <input ref={fileIn} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => upload(e.target.files)} />
            <button className="btn btn-sm" disabled={busy !== null} onClick={() => fileIn.current?.click()}>{busy === `secimg${sec.id}` ? 'Subiendo…' : sec.imageUrl ? 'Cambiar' : 'Subir imagen'}</button>
            {sec.imageUrl && <button className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => run('secimgdel', () => post(`${base}/image/remove`))}>Quitar</button>}
          </div>
        </div>
        <div className="adm-sp-section-text">
          <label className="field"><span className="label">Título</span>
            <input className="input" value={title} maxLength={SPONSOR_SECTION_TITLE_MAX} placeholder="Por ejemplo: Nuestra historia" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field"><span className="label">Texto <span className="faint">({text.length} / {SPONSOR_SECTION_BODY_MAX})</span></span>
            <textarea className="input" rows={5} value={text} maxLength={SPONSOR_SECTION_BODY_MAX} onChange={(e) => setText(e.target.value)} />
          </label>
          {dirty && (
            <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-sm btn-ghost" onClick={() => { setTitle(sec.title ?? ''); setText(sec.body ?? ''); }}>Descartar</button>
              <button className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => run('secsave', () => post(base, { title: title || null, body: text || null }), 'Sección guardada.')}>Guardar sección</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SectionsEditor({ s, busy, run }: { s: SponsorAdmin; busy: string | null; run: Run }) {
  return (
    <section className="adm-sp-sec">
      <h3>Secciones <span className="faint">({s.sections.length} de {SPONSOR_SECTIONS_MAX})</span></h3>
      <p className="faint">Son el texto de la página y van debajo de las fotos. Cada una lleva título, texto e imagen (los tres opcionales). La imagen se alterna de lado (izquierda, derecha, izquierda…). Por ejemplo: “Quiénes somos”, “Qué ofrecemos”, “Dónde encontrarnos”.</p>
      {s.sections.map((sec, k) => <SectionItem key={sec.id} s={s} sec={sec} k={k} total={s.sections.length} busy={busy} run={run} />)}
      {s.sections.length < SPONSOR_SECTIONS_MAX && (
        <button className="adm-sp-add adm-sp-add-wide" disabled={busy !== null} onClick={() => run('secadd', () => post(`/api/admin/sponsors/${s.id}/sections`, { title: null, body: null }))}>
          <Icon name="plus" size={18} /> Agregar sección
        </button>
      )}
    </section>
  );
}

function Editor({ s, onChange, onDeleted }: { s: SponsorAdmin; onChange: (s: SponsorAdmin) => void; onDeleted: () => void }) {
  const [d, setD] = useState<Draft>(() => draftOf(s));
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const logoIn = useRef<HTMLInputElement>(null);
  const imgIn = useRef<HTMLInputElement>(null);
  const base = draftOf(s);
  const dirty = (Object.keys(d) as (keyof Draft)[]).some((k) => d[k] !== base[k]);
  const linkCheck = cleanSponsorLink(d.link);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  async function run(label: string, fn: () => Promise<{ sponsor: SponsorAdmin }>, ok?: string) {
    setBusy(label);
    try {
      const r = await fn();
      onChange(r.sponsor);
      if (ok) toast(ok, 'info');
      return r.sponsor;
    } catch (e) {
      showError(e);
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const r = await run('save', () => post(`/api/admin/sponsors/${s.id}`, { ...d, tagline: d.tagline || null, location: d.location || null, link: d.link.trim() || null, linkText: d.linkText || null }), 'Cambios guardados.');
    if (r) setD(draftOf(r));
  }
  async function toggleVisible() {
    const r = await run('vis', () => post(`/api/admin/sponsors/${s.id}`, { visible: !s.visible }), s.visible ? 'Patrocinio oculto.' : 'Patrocinio publicado.');
    if (r) setD((x) => ({ ...x, visible: r.visible }));
  }
  async function upload(kind: 'logo' | 'images', files: FileList | null) {
    if (!files?.length) return;
    for (const f of Array.from(files)) {
      const r = await run(kind, () => uploadImage(`/api/admin/sponsors/${s.id}/${kind}`, f, IMG_MB));
      if (!r) break;
    }
    if (logoIn.current) logoIn.current.value = '';
    if (imgIn.current) imgIn.current.value = '';
  }
  async function moveImage(id: string, dir: -1 | 1) {
    const ids = [...s.imageIds];
    const i = ids.indexOf(id), j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await run('order', () => post(`/api/admin/sponsors/${s.id}/images/order`, { ids }));
  }
  async function remove() {
    if (!confirm(`¿Borrar el patrocinio “${s.name}” con su logo y sus imágenes? No se puede deshacer.`)) return;
    setBusy('del');
    try {
      await post(`/api/admin/sponsors/${s.id}/delete`);
      toast('Patrocinio borrado.', 'info');
      onDeleted();
    } catch (e) {
      showError(e);
      setBusy(null);
    }
  }

  if (preview) {
    return (
      <div className="stack">
        <div className="between"><b>Vista previa{dirty ? ' (con los cambios sin guardar)' : ''}</b><button className="btn btn-sm" onClick={() => setPreview(false)}>Volver a editar</button></div>
        <SponsorView s={{ ...s, name: d.name || s.name, tagline: d.tagline || null, location: d.location || null, link: linkCheck.ok ? linkCheck.value : null, linkText: d.linkText || null }} />
      </div>
    );
  }

  return (
    <div className="card card-pad adm-sp-edit">
      <div className="between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <SponsorLockup name={d.name || s.name} logoUrl={s.logoUrl} size="sm" />
        <div className="row-gap">
          <button className="btn btn-sm btn-ghost" onClick={() => setPreview(true)}>Vista previa</button>
          {s.visible && <Link to={`/patrocinios/${s.slug}`} className="btn btn-sm btn-ghost">Ver página</Link>}
          <button className={`btn btn-sm ${s.visible ? '' : 'btn-primary'}`} disabled={busy !== null} onClick={toggleVisible}>{s.visible ? 'Ocultar' : 'Publicar'}</button>
        </div>
      </div>

      <section className="adm-sp-sec">
        <h3>Logo</h3>
        <p className="faint">Se muestra al lado del logo de Vices Bets. Ideal: PNG con fondo transparente. Entra entero, sin recortar.</p>
        <div className="row-gap">
          <div className="adm-sp-logo-big">{s.logoUrl ? <img src={s.logoUrl} alt="Logo actual" /> : <span className="faint">Sin logo</span>}</div>
          <input ref={logoIn} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => upload('logo', e.target.files)} />
          <button className="btn btn-sm" disabled={busy !== null} onClick={() => logoIn.current?.click()}>{busy === 'logo' ? 'Subiendo…' : s.logoUrl ? 'Cambiar logo' : 'Subir logo'}</button>
          {s.logoUrl && <button className="btn btn-sm btn-ghost" disabled={busy !== null} onClick={() => run('logo', () => post(`/api/admin/sponsors/${s.id}/logo/remove`))}>Quitar</button>}
        </div>
      </section>

      <section className="adm-sp-sec">
        <h3>Fotos de la galería <span className="faint">({s.imageIds.length} de {SPONSOR_IMAGES_MAX})</span></h3>
        <p className="faint">Se muestran en una tira que se desliza de costado y se pueden ver en grande. Entran enteras, sin recortar: verticales (tipo historia) u horizontales. JPG, PNG, WebP o GIF de hasta 4 MB. Podés elegir varias a la vez.</p>
        <div className="adm-sp-imgs">
          {s.images.map((src, k) => {
            const id = s.imageIds[k];
            return (
              <figure key={id} className="adm-sp-img">
                <img src={src} alt={`Imagen ${k + 1}`} />
                <figcaption>
                  <button className="icon-btn" disabled={k === 0 || busy !== null} onClick={() => moveImage(id, -1)} aria-label="Mover a la izquierda"><Icon name="back" size={14} /></button>
                  <span>{k + 1}</span>
                  <button className="icon-btn" disabled={k === s.images.length - 1 || busy !== null} onClick={() => moveImage(id, 1)} aria-label="Mover a la derecha"><Icon name="chevron" size={14} /></button>
                  <button className="icon-btn danger" disabled={busy !== null} onClick={() => run('img', () => post(`/api/admin/sponsors/${s.id}/images/remove`, { image: id }))} aria-label={`Quitar imagen ${k + 1}`}><Icon name="close" size={14} /></button>
                </figcaption>
              </figure>
            );
          })}
          {s.imageIds.length < SPONSOR_IMAGES_MAX && (
            <button className="adm-sp-add" disabled={busy !== null} onClick={() => imgIn.current?.click()}>
              <Icon name="plus" size={20} />{busy === 'images' ? 'Subiendo…' : 'Agregar imágenes'}
            </button>
          )}
          <input ref={imgIn} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => upload('images', e.target.files)} />
        </div>
      </section>

      <section className="adm-sp-sec adm-sp-form">
        <h3>Datos del patrocinio</h3>
        <label className="field"><span className="label">Nombre</span>
          <input className="input" value={d.name} maxLength={SPONSOR_NAME_MAX} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="field"><span className="label">Dirección de la página</span>
          <div className="adm-sp-slug"><span className="faint">/patrocinios/</span>
            <input className="input" value={d.slug} maxLength={SLUG_MAX} onChange={(e) => set({ slug: slugify(e.target.value) || e.target.value.toLowerCase() })} />
          </div>
        </label>
        <label className="field"><span className="label">Bajada <span className="faint">(una línea debajo del nombre)</span></span>
          <input className="input" value={d.tagline} maxLength={SPONSOR_TAGLINE_MAX} onChange={(e) => set({ tagline: e.target.value })} />
        </label>
        <label className="field"><span className="label">Dónde encontrarlos <span className="faint">(en la ciudad)</span></span>
          <input className="input" value={d.location} maxLength={SPONSOR_LOCATION_MAX} placeholder="Por ejemplo: Vinewood Blvd y Alta St" onChange={(e) => set({ location: e.target.value })} />
        </label>
        <label className="field"><span className="label">Link <span className="faint">(opcional · su página, Instagram, Discord, etc. Tiene que empezar con https://)</span></span>
          <input className="input" type="url" inputMode="url" value={d.link} maxLength={SPONSOR_LINK_MAX} placeholder="https://" aria-invalid={!linkCheck.ok} onChange={(e) => set({ link: e.target.value })} />
          {!linkCheck.ok && <span className="field-help" style={{ color: 'var(--loss)' }}>{linkCheck.error}</span>}
        </label>
        <label className="field"><span className="label">Descripción del link <span className="faint">({d.linkText.length} / {SPONSOR_LINK_TEXT_MAX}) · aparece arriba del botón; por ejemplo: Mirá el catálogo completo en nuestro Instagram</span></span>
          <input className="input" value={d.linkText} maxLength={SPONSOR_LINK_TEXT_MAX} disabled={!d.link.trim()} placeholder={d.link.trim() ? 'Qué van a encontrar en el link' : 'Primero cargá el link'} onChange={(e) => set({ linkText: e.target.value })} />
        </label>
        <p className="faint" style={{ fontSize: 12.5, margin: 0 }}>El texto de la página se arma abajo, en <b>Secciones</b>: cada una lleva título, texto e imagen.</p>
        <div className="between" style={{ gap: 10 }}>
          <span className="faint" style={{ fontSize: 12 }}>Última modificación: {dateTime(s.updatedAt)}</span>
          <div className="row-gap">
            {dirty && <button className="btn btn-sm btn-ghost" onClick={() => setD(base)}>Descartar</button>}
            <button className="btn btn-sm btn-primary" disabled={!dirty || busy !== null || !d.name.trim() || !linkCheck.ok} onClick={save}>{busy === 'save' ? 'Guardando…' : 'Guardar datos'}</button>
          </div>
        </div>
      </section>

      <SectionsEditor s={s} busy={busy} run={run} />

      <section className="adm-sp-sec">
        <button className="btn btn-sm btn-danger" disabled={busy !== null} onClick={remove}>Borrar patrocinio</button>
      </section>
    </div>
  );
}
