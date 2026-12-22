import { useEffect, useMemo, useRef, useState } from 'react';
import { api, uploadImage } from '../lib/api';
import { catalog, refreshSession, session, toast, useStore } from '../lib/store';
import { money } from '../lib/format';
import { Link } from '../lib/router';
import { Avatar, OwnerBadge, VipBadge, accentColor, lookBackground, lookVars } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { DiscordLink } from '../components/DiscordLink';
import { showError } from '../games/shell';
import {
  ACCENTS, BIO_MAX, EMBLEMS, FAVORITES_MAX, FRAMES, GRADIENT_LEVEL, PROFILE_RULES, STATUS_MAX, STATUS_TTL, TAG_MAX, TAG_SUGGESTIONS, vipName, type Cosmetic,
} from '../../../shared/profile';

interface ProfileView {
  tag: string | null; bio: string | null; accent: string; accent2: string | null; emblem: string; frame: string;
  avatarUrl: string | null; bannerUrl: string | null; status: string | null; statusRaw: string | null; statusUntil: number | null;
  hideName: boolean; private: boolean; favorites: string[]; vip: number;
}
interface ProfileData {
  profile: ProfileView;
  rulesAccepted: boolean;
  rulesVersion: number;
  vip: { level: number; fromPlay: number; wagered: number; next: { level: number; name: string; wagered: number } | null; grant: { level: number; expiresAt: number } | null };
  stats: { bets: number; favorite: string | null; memberSince: number | null };
}
interface Draft {
  tag: string; bio: string; status: string; statusTtl: number; accent: string; accent2: string | null; emblem: string; frame: string; favorites: string[]; hideName: boolean; isPrivate: boolean;
}
type Look = { accent: string; accent2: string | null; emblem: string; frame: string; avatarUrl: string | null; bannerUrl: string | null };

const toDraft = (p: ProfileView): Draft => ({
  tag: p.tag ?? '', bio: p.bio ?? '', status: p.statusRaw ?? '', statusTtl: 0,
  accent: p.accent, accent2: p.accent2, emblem: p.emblem, frame: p.frame, favorites: p.favorites, hideName: p.hideName, isPrivate: p.private,
});

function Lock({ level }: { level: number }) {
  return <span className="pchoice-lock"><Icon name="lock" size={11} />{vipName(level)}</span>;
}

function Choice({ item, active, level, onPick, children }: { item: Cosmetic; active: boolean; level: number; onPick: () => void; children: React.ReactNode }) {
  const locked = item.level > level;
  return (
    <button type="button" className={`pchoice ${active ? 'on' : ''} ${locked ? 'locked' : ''}`} onClick={() => !locked && onPick()} aria-pressed={active} disabled={locked}
      title={locked ? `Se desbloquea en el nivel ${vipName(item.level)}` : item.name}>
      {active && <span className="pchoice-check"><Icon name="check" size={11} /></span>}
      {children}
      <span className="pchoice-name">{item.name}</span>
      {locked && <Lock level={item.level} />}
    </button>
  );
}

/** Bloque del editor: ícono, título, descripción y contenido. */
function Block({ icon, title, desc, aside, children }: { icon: string; title: string; desc: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="pe-block">
      <header className="pe-block-head">
        <span className="pe-block-icon"><Icon name={icon} size={18} /></span>
        <div className="pe-block-title"><h2>{title}</h2><p>{desc}</p></div>
        {aside}
      </header>
      <div className="pe-block-body">{children}</div>
    </section>
  );
}

/** Fila con etiqueta a la izquierda y el control a la derecha. */
function Row({ label, help, count, children }: { label: string; help?: string; count?: string; children: React.ReactNode }) {
  return (
    <div className="pe-row">
      <div className="pe-row-label">
        <span>{label}</span>
        {help && <small>{help}</small>}
      </div>
      <div className="pe-row-control">
        {children}
        {count && <span className="pe-count num">{count}</span>}
      </div>
    </div>
  );
}

function Swatches({ value, level, onPick, label }: { value: string | null; level: number; onPick: (id: string) => void; label: string }) {
  return (
    <div className="pswatches" role="radiogroup" aria-label={label}>
      {ACCENTS.map((a) => {
        const locked = a.level > level;
        const on = value === a.id;
        return (
          <button key={a.id} type="button" role="radio" aria-checked={on} aria-label={a.name} disabled={locked} className={`pswatch-btn ${on ? 'on' : ''}`}
            onClick={() => onPick(a.id)} title={locked ? `${a.name}: se desbloquea en ${vipName(a.level)}` : a.name} style={{ background: accentColor(a.id) }}>
            {locked ? <Icon name="lock" size={12} /> : on ? <Icon name="check" size={14} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Tarjeta de cómo te ven los demás (se actualiza mientras editás). */
export function ProfileCard({ name, look, tag, status, bio, vip, favorites, memberSince, owner = false }: {
  name: string; look: Look; tag: string; status: string; bio: string; vip: number; favorites: string[]; memberSince: number | null; owner?: boolean;
}) {
  const { games } = useStore(catalog);
  return (
    <div className="pcard" style={lookVars(look)}>
      <div className="pcard-banner" style={{ background: look.bannerUrl ? undefined : lookBackground(look) }}>
        {look.bannerUrl && <img src={look.bannerUrl} alt="" />}
      </div>
      <div className="pcard-body">
        <div className="pcard-avatar"><Avatar name={name} look={look} size={84} /></div>
        <div className="pcard-name">{name}</div>
        {tag && <div className="pcard-tag">{tag}</div>}
        <div className="pcard-badges">{owner && <OwnerBadge />}<VipBadge level={vip} name={vipName(vip)} /></div>
        {status && <div className="pcard-status"><span className="pcard-status-dot" />{status}</div>}
        <p className={`pcard-bio ${bio ? '' : 'faint'}`}>{bio || 'Todavía sin presentación.'}</p>
        {favorites.length > 0 && (
          <div className="pcard-favs">
            {favorites.map((id) => {
              const g = games.find((x) => x.id === id);
              return g ? <Link key={id} to={`/juego/${id}`} className="pcard-fav" title={g.name}><Icon name={id} size={15} /><span>{g.name}</span></Link> : null;
            })}
          </div>
        )}
        <div className="pcard-foot">
          <span className="eyebrow">Miembro desde</span>
          <span>{memberSince ? new Date(memberSince).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</span>
        </div>
      </div>
    </div>
  );
}

/** Normas del perfil: se aceptan una vez (y de nuevo si cambian). */
function RulesBlock({ accepted, version, onAccepted }: { accepted: boolean; version: number; onAccepted: () => void }) {
  const [open, setOpen] = useState(!accepted);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  async function accept() {
    setBusy(true);
    try {
      await api('/api/profile/rules', { method: 'POST', body: { version } });
      toast('Normas aceptadas. Ya podés editar tu perfil.', 'info');
      onAccepted();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={`pe-block pe-rules ${accepted ? '' : 'pending'}`}>
      <header className="pe-block-head">
        <span className="pe-block-icon"><Icon name="rules" size={18} /></span>
        <div className="pe-block-title">
          <h2>Normas del perfil</h2>
          <p>{accepted ? 'Ya las aceptaste. Valen para tu foto, tu portada y todos tus textos.' : 'Antes de subir imágenes o escribir textos tenés que leerlas y aceptarlas.'}</p>
        </div>
        {accepted && <button type="button" className="link-btn" onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Ver normas'}</button>}
      </header>
      {open && (
        <div className="pe-block-body">
          <ol className="rules-list">
            {PROFILE_RULES.map((r) => <li key={r.title}><b>{r.title}.</b> {r.text}</li>)}
          </ol>
          <p className="field-help">Las normas completas están en <Link to="/legal/perfil">Legales › Normas del perfil</Link>. Si ves un perfil que no las respeta, avisale al staff de VW-RP.</p>
          {!accepted && (
            <div className="rules-accept">
              <label className="check">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                <span>Leí las normas y entiendo que el staff puede quitar lo que no las respete.</span>
              </label>
              <button className="btn btn-primary" disabled={!checked || busy} onClick={accept}>{busy ? 'Guardando…' : 'Aceptar normas'}</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function Profile() {
  const { user } = useStore(session);
  const { games } = useStore(catalog);
  const [data, setData] = useState<ProfileData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);
  const [colorMode, setColorMode] = useState<'uno' | 'degradado'>('uno');
  const fileAvatar = useRef<HTMLInputElement>(null);
  const fileBanner = useRef<HTMLInputElement>(null);

  const load = (keepDraft = false) => api<ProfileData>('/api/profile').then((d) => {
    setData(d);
    if (!keepDraft) {
      setDraft(toDraft(d.profile));
      setColorMode(d.profile.accent2 ? 'degradado' : 'uno');
    }
  }).catch(showError);
  useEffect(() => { load(); }, []);

  const changes = useMemo(() => {
    if (!data || !draft) return {} as Record<string, unknown>;
    const a = toDraft(data.profile);
    const body: Record<string, unknown> = {};
    if (a.tag !== draft.tag) body.tag = draft.tag;
    if (a.bio !== draft.bio) body.bio = draft.bio;
    if (a.status !== draft.status || (draft.status && draft.statusTtl !== 0)) { body.status = draft.status; body.statusTtl = draft.statusTtl; }
    for (const k of ['accent', 'emblem', 'frame', 'hideName'] as const) if (a[k] !== draft[k]) body[k] = draft[k];
    const accent2 = colorMode === 'degradado' ? draft.accent2 : null;
    if (a.accent2 !== accent2) body.accent2 = accent2;
    if (JSON.stringify(a.favorites) !== JSON.stringify(draft.favorites)) body.favorites = draft.favorites;
    if (a.isPrivate !== draft.isPrivate) body.private = draft.isPrivate;
    return body;
  }, [data, draft, colorMode]);
  const dirty = Object.keys(changes).length > 0;

  if (!user) return null;
  if (!data || !draft) return <div className="skeleton" style={{ height: 520 }} />;

  const level = data.vip.level;
  const p = data.profile;
  const canWrite = data.rulesAccepted;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const look: Look = { accent: draft.accent, accent2: colorMode === 'degradado' ? draft.accent2 : null, emblem: draft.emblem, frame: draft.frame, avatarUrl: p.avatarUrl, bannerUrl: p.bannerUrl };

  async function save() {
    if (!dirty) return;
    setSaving(true);
    try {
      await api('/api/profile', { method: 'PATCH', body: changes });
      await Promise.all([load(), refreshSession()]);
      toast('Perfil guardado.', 'info');
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  }

  async function pickFile(kind: 'avatar' | 'banner', f: File | undefined) {
    if (!f) return;
    setUploading(kind);
    try {
      await uploadImage(`/api/profile/media/${kind}`, f);
      await Promise.all([load(true), refreshSession()]);
      toast(kind === 'avatar' ? 'Foto actualizada.' : 'Portada actualizada.', 'info');
    } catch (e) {
      showError(e);
    } finally {
      setUploading(null);
      if (fileAvatar.current) fileAvatar.current.value = '';
      if (fileBanner.current) fileBanner.current.value = '';
    }
  }

  async function removeFile(kind: 'avatar' | 'banner') {
    setUploading(kind);
    try {
      await api(`/api/profile/media/${kind}/remove`, { method: 'POST' });
      await Promise.all([load(true), refreshSession()]);
    } catch (e) {
      showError(e);
    } finally {
      setUploading(null);
    }
  }

  const toggleFav = (id: string) => {
    const has = draft.favorites.includes(id);
    if (!has && draft.favorites.length >= FAVORITES_MAX) return toast(`Podés elegir hasta ${FAVORITES_MAX} juegos.`, 'error');
    set({ favorites: has ? draft.favorites.filter((x) => x !== id) : [...draft.favorites, id] });
  };
  const s = data.stats;
  const gradientLocked = level < GRADIENT_LEVEL;
  const busy = uploading !== null;
  const lockedHint = canWrite ? undefined : 'Aceptá las normas del perfil para usar esto.';

  return (
    <div className="pe" style={lookVars(look)}>
      <div className="pe-edit">
        {!canWrite && <RulesBlock accepted={false} version={data.rulesVersion} onAccepted={() => load(true)} />}

        {/* Foto y portada, como se ven en la tarjeta */}
        <section className="pe-block pe-hero">
          <div className="pe-hero-banner" style={{ background: p.bannerUrl ? undefined : lookBackground(look) }}>
            {p.bannerUrl && <img src={p.bannerUrl} alt="" />}
            <div className="pe-hero-actions">
              <button type="button" className="pe-glass" onClick={() => fileBanner.current?.click()} disabled={busy || !canWrite} title={lockedHint}>
                <Icon name="image" size={15} />{uploading === 'banner' ? 'Subiendo…' : p.bannerUrl ? 'Cambiar portada' : 'Subir portada'}
              </button>
              {p.bannerUrl && <button type="button" className="pe-glass" onClick={() => removeFile('banner')} disabled={busy}>Quitar</button>}
            </div>
          </div>
          <div className="pe-hero-row">
            <button type="button" className="pe-hero-photo" onClick={() => fileAvatar.current?.click()} disabled={busy || !canWrite} title={lockedHint ?? 'Cambiar foto'} aria-label="Cambiar foto">
              <Avatar name={user.displayName} look={look} size={104} />
              <span className="pe-hero-photo-cam"><Icon name="camera" size={16} /></span>
            </button>
            <div className="pe-hero-text">
              <div className="pe-hero-name">{user.displayName}</div>
              <div className="pe-hero-sub">
                {draft.tag.trim() ? <span className="pe-hero-tag">{draft.tag.trim()}</span> : <span className="faint">Sin título</span>}
                {user.owner && <OwnerBadge />}
                <VipBadge level={level} name={vipName(level)} />
              </div>
            </div>
            <div className="pe-hero-links">
              <button type="button" className="link-btn" onClick={() => fileAvatar.current?.click()} disabled={busy || !canWrite}>{uploading === 'avatar' ? 'Subiendo…' : p.avatarUrl ? 'Cambiar foto' : 'Subir foto'}</button>
              {p.avatarUrl && <button type="button" className="link-btn" onClick={() => removeFile('avatar')} disabled={busy}>Quitar foto</button>}
            </div>
          </div>
          <p className="pe-hero-help">Foto cuadrada y portada de 1200 × 400. JPG, PNG, WebP o GIF de hasta 6 MB. Se recortan solas y se les borran los datos ocultos, como la ubicación.</p>
          <input ref={fileAvatar} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => pickFile('avatar', e.target.files?.[0])} />
          <input ref={fileBanner} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => pickFile('banner', e.target.files?.[0])} />
        </section>

        <Block icon="palette" title="Apariencia" desc="El color tiñe tu tarjeta, el borde, tu título y tu lugar en la barra lateral.">
          <Row label="Color" help={gradientLocked ? `Degradado desde ${vipName(GRADIENT_LEVEL)}` : 'Un color o un degradado de dos'}>
            <div className="seg" role="group" aria-label="Tipo de color">
              <button type="button" aria-pressed={colorMode === 'uno'} onClick={() => setColorMode('uno')}>Un color</button>
              <button type="button" aria-pressed={colorMode === 'degradado'} disabled={gradientLocked}
                onClick={() => { setColorMode('degradado'); if (!draft.accent2) set({ accent2: draft.accent === 'salvia' ? 'verde' : 'salvia' }); }}
                title={gradientLocked ? `Se desbloquea en el nivel ${vipName(GRADIENT_LEVEL)}` : undefined}>
                Degradado {gradientLocked && <Icon name="lock" size={12} />}
              </button>
            </div>
            <Swatches label="Color principal" value={draft.accent} level={level} onPick={(id) => set({ accent: id })} />
            {colorMode === 'degradado' && !gradientLocked && (
              <>
                <span className="pe-sublabel">Segundo color</span>
                <Swatches label="Segundo color" value={draft.accent2} level={level} onPick={(id) => set({ accent2: id })} />
              </>
            )}
          </Row>
          <Row label="Marco" help="El borde de tu foto">
            <div className="pchoices">
              {FRAMES.map((f) => (
                <Choice key={f.id} item={f} level={level} active={draft.frame === f.id} onPick={() => set({ frame: f.id })}>
                  <Avatar name={user.displayName} look={{ ...look, frame: f.id }} size={44} />
                </Choice>
              ))}
            </div>
          </Row>
          {!p.avatarUrl && (
            <Row label="Emblema" help="Se ve mientras no tengas foto">
              <div className="pchoices">
                {EMBLEMS.map((e) => (
                  <Choice key={e.id} item={e} level={level} active={draft.emblem === e.id} onPick={() => set({ emblem: e.id })}>
                    <Avatar name={user.displayName} look={{ ...look, avatarUrl: null, emblem: e.id, frame: 'ninguno' }} size={36} />
                  </Choice>
                ))}
              </div>
            </Row>
          )}
          {level < 5 && (
            <Link to="/tienda" className="pe-unlock">
              <Icon name="shop" size={16} />
              <span>Más colores, marcos y el degradado se desbloquean subiendo de nivel o con un pase VIP.</span>
              <Icon name="chevron" size={15} />
            </Link>
          )}
        </Block>

        <Block icon="pen" title="Presentación" desc="Lo que leen los demás debajo de tu nombre.">
          <Row label="Título" help="Aparece debajo de tu nombre" count={`${draft.tag.length}/${TAG_MAX}`}>
            <input className="input" value={draft.tag} maxLength={TAG_MAX} placeholder="Escribí el tuyo o elegí uno" disabled={!canWrite} title={lockedHint} onChange={(e) => set({ tag: e.target.value })} />
            <div className="psuggest">
              {TAG_SUGGESTIONS.map((t) => <button key={t} type="button" disabled={!canWrite} className={draft.tag === t ? 'on' : ''} onClick={() => set({ tag: t })}>{t}</button>)}
            </div>
          </Row>
          <Row label="Estado" help="Qué estás haciendo ahora" count={`${draft.status.length}/${STATUS_MAX}`}>
            <div className="pe-status">
              <input className="input" value={draft.status} maxLength={STATUS_MAX} placeholder="Ej.: En la mesa de ruleta" disabled={!canWrite} title={lockedHint} onChange={(e) => set({ status: e.target.value })} />
              <label className="pe-status-ttl">
                <span>Borrar en</span>
                <select className="select" value={draft.statusTtl} disabled={!canWrite} onChange={(e) => set({ statusTtl: Number(e.target.value) })}>
                  {STATUS_TTL.map((t) => <option key={t.ms} value={t.ms}>{t.label}</option>)}
                </select>
              </label>
            </div>
            {p.statusUntil && p.status && <span className="field-help">Se borra el {new Date(p.statusUntil).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}.</span>}
          </Row>
          <Row label="Sobre mí" help="Sin enlaces ni datos de la vida real" count={`${draft.bio.length}/${BIO_MAX}`}>
            <textarea className="input textarea" rows={3} value={draft.bio} maxLength={BIO_MAX} placeholder="Unas palabras sobre tu personaje." disabled={!canWrite} title={lockedHint} onChange={(e) => set({ bio: e.target.value })} />
          </Row>
        </Block>

        <Block icon="star" title="Juegos favoritos" desc="Aparecen en tu tarjeta como accesos directos." aside={<span className="pe-count-pill num">{draft.favorites.length}/{FAVORITES_MAX}</span>}>
          <div className="pfavs">
            {games.map((g) => {
              const i = draft.favorites.indexOf(g.id);
              return (
                <button key={g.id} type="button" className={`pfav ${i >= 0 ? 'on' : ''}`} aria-pressed={i >= 0} onClick={() => toggleFav(g.id)}>
                  <span className="pfav-icon"><Icon name={g.id} size={20} /></span>
                  <span className="pfav-name">{g.name}</span>
                  {i >= 0 && <span className="pfav-n num">{i + 1}</span>}
                </button>
              );
            })}
          </div>
        </Block>

        <Block icon="eye" title="Privacidad" desc="Qué ven los demás de vos.">
          <label className="pe-switch">
            <span>
              <b>Perfil privado</b>
              <small>No aparecés en Jugadores y nadie puede abrir tu perfil. Tu saldo nunca se muestra a nadie.</small>
            </span>
            <input type="checkbox" role="switch" checked={draft.isPrivate} onChange={(e) => set({ isPrivate: e.target.checked })} />
            <i aria-hidden="true" />
          </label>
          <label className="pe-switch">
            <span>
              <b>Ocultar mi nombre en "Apuestas en vivo"</b>
              <small>Tus apuestas siguen apareciendo, pero como "Jugador".</small>
            </span>
            <input type="checkbox" role="switch" checked={draft.hideName} onChange={(e) => set({ hideName: e.target.checked })} />
            <i aria-hidden="true" />
          </label>
        </Block>

        {canWrite && <RulesBlock accepted version={data.rulesVersion} onAccepted={() => load(true)} />}

        <div className={`pe-savebar ${dirty ? 'dirty' : ''}`}>
          <span>{dirty ? 'Tenés cambios sin guardar.' : 'Todo guardado.'}</span>
          <button className="btn btn-ghost" disabled={!dirty || saving} onClick={() => { setDraft(toDraft(p)); setColorMode(p.accent2 ? 'degradado' : 'uno'); }}>Descartar</button>
          <button className="btn btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      </div>

      <aside className="pe-side">
        <div className="eyebrow pe-side-label">Así te ven</div>
        <ProfileCard name={user.displayName} look={look} tag={draft.tag.trim()} status={draft.status.trim()} bio={draft.bio.trim()} vip={level} favorites={draft.favorites} memberSince={s.memberSince} owner={!!user.owner} />
        <Link to={`/jugador/${user.id}`} className="btn btn-ghost btn-block pe-public"><Icon name="eye" size={15} />Ver mi perfil público</Link>
        <DiscordLink />
        <section className="card">
          <div className="card-head"><h2>Tu actividad</h2></div>
          <div className="card-pad profile-stats">
            <div><span>Jugadas</span><b className="num">{s.bets.toLocaleString('es-AR')}</b></div>
            <div><span>Juega más a</span><b>{s.favorite ?? '—'}</b></div>
          </div>
        </section>
        <Link to="/tienda" className="card pe-level">
          <span className="pe-level-main"><span className="eyebrow">Tu nivel</span><b>{vipName(level)}</b></span>
          <span className="faint">{data.vip.grant && data.vip.grant.level >= level ? `Pase hasta el ${new Date(data.vip.grant.expiresAt).toLocaleDateString('es-AR')}` : data.vip.next ? `${money(Math.max(0, data.vip.next.wagered - data.vip.wagered))} para ${data.vip.next.name}` : 'Nivel máximo'}</span>
          <Icon name="chevron" size={16} />
        </Link>
      </aside>
    </div>
  );
}
