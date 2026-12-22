import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { refreshSession, setBalance, session, toast, useStore } from '../lib/store';
import { dateTime, money } from '../lib/format';
import { Icon } from '../components/Icon';
import { Avatar, VipBadge } from '../components/Avatar';
import { Link } from '../lib/router';
import { showError } from '../games/shell';
import { ACCENTS, EMBLEMS, FAVORITES_MAX, FRAMES, GRADIENT_LEVEL, VIP_LEVELS, vipName, type VipPrice } from '../../../shared/profile';

interface ShopData {
  prices: VipPrice[];
  vip: { level: number; fromPlay: number; wagered: number; grant: { level: number; expiresAt: number } | null };
  balance: number;
  /** Parte del saldo que es dinero depositado: lo único que paga pases. */
  deposited: number;
  vipGames: { id: string; name: string; minVip: number }[];
}

/** Lo que trae cada nivel (además de todo lo de los niveles anteriores). */
function perks(level: number, vipGames: ShopData['vipGames']): string[] {
  const out: string[] = [];
  const a = ACCENTS.filter((x) => x.level === level).map((x) => x.name);
  const e = EMBLEMS.filter((x) => x.level === level).map((x) => x.name);
  const f = FRAMES.filter((x) => x.level === level).map((x) => x.name);
  if (a.length) out.push(`Color${a.length > 1 ? 'es' : ''} ${a.join(' y ')}`);
  if (e.length) out.push(`Emblema ${e.join(' y ')}`);
  if (f.length) out.push(`Marco ${f.join(' y ')}`);
  if (level === GRADIENT_LEVEL) out.push('Degradado de dos colores');
  for (const g of vipGames.filter((x) => x.minVip === level)) out.push(`Juego exclusivo: ${g.name}`);
  if (level > 0) out.push(`Insignia ${vipName(level)} en tu perfil y en Jugadores`);
  return out;
}

/** Comparación completa: qué tiene cada nivel, con muestras de lo que se desbloquea. */
function LevelTable({ vipGames, current, name }: { vipGames: ShopData['vipGames']; current: number; name: string }) {
  const upTo = <T extends { level: number }>(list: readonly T[], l: number) => list.filter((x) => x.level <= l);
  const isNew = (x: { level: number }, l: number) => x.level === l && l > 0;
  return (
    <section className="card card-pad vipt">
      <div className="vipt-head">
        <h2>Qué incluye cada nivel</h2>
        <p className="muted">Cada nivel trae todo lo del anterior. Lo nuevo de cada nivel está resaltado.</p>
      </div>
      <div className="table-wrap">
        <table className="vipt-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Beneficio</span></th>
              {VIP_LEVELS.map((v) => (
                <th key={v.level} scope="col" className={v.level === current ? 'is-me' : ''}>
                  <span className={`vipt-lvl vip-${v.level}`}>{v.name}</span>
                  {v.level === current && <span className="vipt-me">Tu nivel</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Cómo se consigue</th>
              {VIP_LEVELS.map((v) => <td key={v.level} className="faint">{v.level === 0 ? 'Al entrar' : <>Jugando {money(v.wagered)} o con un pase</>}</td>)}
            </tr>
            <tr>
              <th scope="row">Juegos exclusivos</th>
              {VIP_LEVELS.map((v) => {
                const list = vipGames.filter((g) => g.minVip <= v.level);
                return (
                  <td key={v.level}>
                    {list.length ? list.map((g) => <Link key={g.id} to={`/juego/${g.id}`} className={`vipt-game ${g.minVip === v.level ? 'new' : ''}`}>{g.name}</Link>) : <span className="faint">—</span>}
                  </td>
                );
              })}
            </tr>
            <tr>
              <th scope="row">Colores de perfil</th>
              {VIP_LEVELS.map((v) => (
                <td key={v.level}>
                  <div className="vipt-swatches">
                    {upTo(ACCENTS, v.level).map((a) => <i key={a.id} title={a.name} className={isNew(a, v.level) ? 'new' : ''} style={{ background: a.color }} />)}
                  </div>
                  <span className="vipt-count">{upTo(ACCENTS, v.level).length} colores</span>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Degradado de dos colores</th>
              {VIP_LEVELS.map((v) => <td key={v.level}>{v.level >= GRADIENT_LEVEL ? <Check isNew={v.level === GRADIENT_LEVEL} /> : <span className="faint">—</span>}</td>)}
            </tr>
            <tr>
              <th scope="row">Emblemas</th>
              {VIP_LEVELS.map((v) => (
                <td key={v.level}>
                  <div className="vipt-avatars">
                    {upTo(EMBLEMS, v.level).filter((e) => e.id !== 'iniciales').map((e) => (
                      <span key={e.id} title={e.name} className={isNew(e, v.level) ? 'new' : ''}><Avatar name={name} look={{ emblem: e.id, accent: 'pizarra' }} size={26} /></span>
                    ))}
                  </div>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Marcos de foto</th>
              {VIP_LEVELS.map((v) => (
                <td key={v.level}>
                  <div className="vipt-avatars">
                    {upTo(FRAMES, v.level).filter((f) => f.id !== 'ninguno').map((f) => (
                      <span key={f.id} title={f.name} className={isNew(f, v.level) ? 'new' : ''}><Avatar name={name} look={{ frame: f.id }} size={30} /></span>
                    ))}
                  </div>
                  <span className="vipt-count">{upTo(FRAMES, v.level).length - 1} marcos</span>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Insignia de nivel</th>
              {VIP_LEVELS.map((v) => <td key={v.level}>{v.level > 0 ? <VipBadge level={v.level} name={v.name} /> : <span className="faint">—</span>}</td>)}
            </tr>
            <tr>
              <th scope="row">Perfil público</th>
              {VIP_LEVELS.map((v) => <td key={v.level} className="faint">{v.level === 0 ? <>Foto, portada, título, presentación, estado y {FAVORITES_MAX} juegos favoritos</> : 'Igual'}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="faint vipt-foot">Los niveles cambian lo que se ve y a qué juegos entrás. Las probabilidades, los pagos y los límites de apuesta son los mismos para todos.</p>
    </section>
  );
}

function Check({ isNew }: { isNew?: boolean }) {
  return <span className={`vipt-check ${isNew ? 'new' : ''}`} aria-label="Incluido"><Icon name="check" size={14} /></span>;
}

export default function Shop() {
  const { user } = useStore(session);
  const [data, setData] = useState<ShopData | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = () => api<ShopData>('/api/shop').then(setData).catch(showError);
  useEffect(() => { load(); }, []);
  if (!user) return null;

  async function buy(p: VipPrice) {
    if (!data) return;
    const g = data.vip.grant;
    const extra = g && g.level === p.level ? ` Se suman ${p.days} días al pase que ya tenés.` : g && g.level < p.level ? ` Reemplaza tu pase ${vipName(g.level)} actual.` : '';
    if (!confirm(`¿Comprar el pase VIP ${vipName(p.level)} por ${money(p.price)}? Dura ${p.days} días.${extra} Se descuenta de tu saldo, del dinero que depositaste.`)) return;
    setBusy(p.level);
    try {
      const r = await api<{ balance: number; expiresAt: number }>('/api/shop/vip', { method: 'POST', body: { level: p.level } });
      setBalance(r.balance);
      await Promise.all([load(), refreshSession()]);
      toast(`Listo: sos VIP ${vipName(p.level)} hasta el ${dateTime(r.expiresAt)}.`, 'info');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="shop">
      <div className="page-head photo-band" style={{ ['--photo' as string]: 'url(/img/jackpot.webp)', ['--photo-pos' as string]: 'right 30%' }}>
        <div>
          <h1>Tienda</h1>
          <p>Pases VIP que se pagan con el dinero que depositaste. No cambian las probabilidades ni los pagos de ningún juego.</p>
        </div>
      </div>

      {!data ? <div className="skeleton" style={{ height: 360 }} /> : (
        <>
          <section className="card shop-now">
            <Avatar name={user.displayName} look={user.profile} size={52} />
            <div className="shop-now-main">
              <div className="shop-now-title">Sos <b>{vipName(data.vip.level)}</b> <VipBadge level={data.vip.level} name={vipName(data.vip.level)} /></div>
              <div className="faint">
                Por lo que jugaste: {vipName(data.vip.fromPlay)} ({money(data.vip.wagered)} apostados)
                {data.vip.grant && <> · Pase {vipName(data.vip.grant.level)} hasta el {dateTime(data.vip.grant.expiresAt)}</>}
              </div>
            </div>
            <div className="shop-now-bal"><span className="eyebrow">Depositado disponible</span><b className="num">{money(data.deposited)}</b><span className="faint num">de {money(data.balance)} de saldo</span></div>
          </section>

          <div className="shop-grid">
            {data.prices.map((p) => {
              const lv = VIP_LEVELS[p.level];
              const g = data.vip.grant;
              const byPlay = data.vip.fromPlay >= p.level;
              const higher = g && g.level > p.level;
              const same = g && g.level === p.level;
              const poor = data.deposited < p.price;
              const disabled = byPlay || !!higher || poor || busy !== null;
              return (
                <section key={p.level} className={`card shop-card vip-tier-${p.level} ${data.vip.level >= p.level ? 'owned' : ''}`}>
                  <div className="shop-card-head">
                    <span className={`shop-gem vip-${p.level}`}><Icon name="shield" size={18} /></span>
                    <div>
                      <h2>VIP {lv.name}</h2>
                      <div className="faint">o jugando {money(lv.wagered)}</div>
                    </div>
                  </div>
                  <div className="shop-price"><b className="num">{money(p.price)}</b><span className="faint"> / {p.days} días</span></div>
                  <ul className="shop-perks">
                    {p.level > 1 && <li>Todo lo de {vipName(p.level - 1)}</li>}
                    {perks(p.level, data.vipGames).map((x) => <li key={x}>{x}</li>)}
                  </ul>
                  <button className={`btn ${disabled ? '' : 'btn-primary'} btn-block`} disabled={disabled} onClick={() => buy(p)}>
                    {byPlay ? 'Ya lo tenés por jugar' : higher ? `Tenés ${vipName(g!.level)}` : busy === p.level ? 'Comprando…' : same ? `Sumar ${p.days} días` : poor ? 'Te falta depositar' : 'Comprar pase'}
                  </button>
                </section>
              );
            })}
          </div>

          <LevelTable vipGames={data.vipGames} current={data.vip.level} name={user.displayName} />

          <section className="card card-pad shop-notes">
            <h2>Cómo funciona</h2>
            <ul>
              <li>Tu nivel es el más alto entre lo que ganaste jugando y el pase que tengas vigente.</li>
              <li>Si comprás el mismo pase que ya tenés, se suman los días. Si comprás uno más alto, reemplaza al actual.</li>
              <li>Cuando el pase vence, volvés a tu nivel por juego. Lo que hayas elegido y ya no corresponda se muestra con lo básico, sin perder nada.</li>
              <li>Los pases se descuentan de tu saldo y se pagan solo con dinero depositado: las ganancias y el bono no sirven para comprarlos. Al jugar o retirar se usan primero las ganancias. No tienen reembolso.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
