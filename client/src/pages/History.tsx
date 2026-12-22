import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { GAME_NAMES, dateTime, money, mult } from '../lib/format';
import { GAME_IDS, type GameId } from '../../../shared/catalog';
import { Icon } from '../components/Icon';
import { Link } from '../lib/router';
import { showError } from '../games/shell';
import { verifyBet } from '../lib/verify';

interface Row { id: number; game: GameId; amount: number; payout: number; status: 'open' | 'settled'; m100: number | null; createdAt: number; nonce: number }
interface Detail {
  id: number; game: GameId; amount: number; payout: number; status: string; createdAt: number; rtpBps: number; params: any; result: any;
  fair: { serverSeedHash: string; clientSeed: string; nonce: number; serverSeed: string | null };
}

export function BetModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; lines: string[] } | null>(null);
  useEffect(() => {
    api<{ bet: Detail }>(`/api/bets/${id}`).then((r) => setD(r.bet)).catch((e) => { showError(e); onClose(); });
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [id, onClose]);

  async function verify() {
    if (!d?.fair.serverSeed) return;
    const r = await verifyBet({ game: d.game, serverSeed: d.fair.serverSeed, clientSeed: d.fair.clientSeed, nonce: d.fair.nonce, params: d.params, rtpBps: d.rtpBps });
    setCheck({ ok: r.hash === d.fair.serverSeedHash, lines: r.lines });
  }

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Detalle de la apuesta">
        <div className="card-head">
          <h2>{d ? `${GAME_NAMES[d.game]} · apuesta #${d.id}` : 'Apuesta'}</h2>
          <div className="row-gap" style={{ gap: 6 }}>
            {d && <Link to={`/soporte/nueva?apuesta=${d.id}`} className="btn btn-sm btn-ghost" title="Abrir una consulta de soporte sobre esta apuesta"><Icon name="help" size={15} /> Consultar</Link>}
            <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
          </div>
        </div>
        {!d ? <div className="skeleton" style={{ height: 220, margin: 20 }} /> : (
          <div className="card-pad stack">
            <div className="grid-3" style={{ gap: 10 }}>
              <div><div className="eyebrow">Apuesta</div><div className="num" style={{ fontWeight: 600, marginTop: 4 }}>{money(d.amount)}</div></div>
              <div><div className="eyebrow">Pago</div><div className={`num ${d.payout > d.amount ? 'win' : ''}`} style={{ fontWeight: 600, marginTop: 4 }}>{d.status === 'settled' ? money(d.payout) : 'En curso'}</div></div>
              <div><div className="eyebrow">Fecha</div><div style={{ marginTop: 4 }}>{dateTime(d.createdAt)}</div></div>
            </div>
            <div className="stack-sm">
              <div className="kv"><span>Semilla del servidor (hash)</span></div>
              <div className="mono" style={{ fontSize: 12 }}>{d.fair.serverSeedHash}</div>
              <div className="kv"><span>Semilla del servidor</span></div>
              <div className="mono" style={{ fontSize: 12 }}>{d.fair.serverSeed ?? 'Se revela cuando cambies de semilla (en Docs › Verificación).'}</div>
              <div className="kv"><span>Semilla del cliente</span><b className="mono">{d.fair.clientSeed}</b></div>
              <div className="kv"><span>Nonce</span><b>{d.fair.nonce}</b></div>
            </div>
            {d.fair.serverSeed && <button className="btn" onClick={verify}>Verificar en este navegador</button>}
            {check && (
              <div className={`notice ${check.ok ? '' : 'warn'}`} style={{ display: 'block' }}>
                <b style={{ color: check.ok ? 'var(--win)' : 'var(--loss)' }}>{check.ok ? 'El hash coincide con la semilla revelada.' : 'El hash NO coincide.'}</b>
                {check.lines.map((l, i) => <div key={i} style={{ marginTop: 4 }}>{l}</div>)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface Page { bets: Row[]; page: number; pageSize: number; total: number; counts: Record<string, number> }

/** Números de página a mostrar: primera, última y las vecinas de la actual, con saltos. */
function pageList(cur: number, last: number): (number | '…')[] {
  const set = new Set([1, last, cur - 1, cur, cur + 1].filter((n) => n >= 1 && n <= last));
  const out: (number | '…')[] = [];
  let prev = 0;
  for (const n of [...set].sort((x, y) => x - y)) {
    if (n - prev > 1) out.push('…');
    out.push(n);
    prev = n;
  }
  return out;
}

export default function History() {
  const [data, setData] = useState<Page | null>(null);
  const [game, setGame] = useState<GameId | ''>('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    setData(null);
    const q = new URLSearchParams({ page: String(page) });
    if (game) q.set('game', game);
    api<Page>(`/api/bets/mine?${q}`).then((r) => { if (alive) { setData(r); setCounts(r.counts); } }).catch(showError);
    return () => { alive = false; };
  }, [game, page]);

  const all = Object.values(counts).reduce((x, y) => x + y, 0);
  const pick = (g: GameId | '') => { setGame(g); setPage(1); };
  const last = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <div className="page-head photo-band" style={{ ['--photo' as string]: 'url(/img/mesa.png)', ['--photo-pos' as string]: 'right 60%' }}>
        <div><h2 className="ph-title">Historial</h2><p>Tus apuestas, separadas por juego.</p></div>
      </div>
      <div className="tabs" role="tablist" aria-label="Juegos">
        <button role="tab" aria-selected={game === ''} onClick={() => pick('')}>Todos <span className="tab-n">{all}</span></button>
        {GAME_IDS.filter((g) => counts[g]).map((g) => (
          <button key={g} role="tab" aria-selected={game === g} onClick={() => pick(g)}>{GAME_NAMES[g]} <span className="tab-n">{counts[g]}</span></button>
        ))}
      </div>
      <div className="card">
        {!data ? <div className="skeleton" style={{ height: 300, margin: 20 }} /> : data.bets.length === 0 ? <div className="empty">No hay apuestas para mostrar.</div> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Juego</th><th className="hide-sm">Fecha</th><th className="r">Apuesta</th><th className="r hide-sm">Multiplicador</th><th className="r">Pago</th></tr></thead>
              <tbody>
                {data.bets.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => setOpen(r.id)}>
                    <td>{GAME_NAMES[r.game]} <span className="faint">#{r.id}</span></td>
                    <td className="muted hide-sm">{dateTime(r.createdAt)}</td>
                    <td className="r">{money(r.amount)}</td>
                    <td className="r hide-sm">{r.m100 === null ? '—' : mult(r.m100)}</td>
                    <td className={`r ${r.status === 'settled' && r.payout > r.amount ? 'win' : ''}`}>{r.status === 'open' ? <span className="badge gold">En curso</span> : money(r.payout)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && last > 1 && (
        <nav className="pager" aria-label="Páginas">
          <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
          {pageList(page, last).map((n, i) => n === '…'
            ? <span key={'g' + i} className="faint">…</span>
            : <button key={n} className="btn btn-sm" aria-current={n === page ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button>)}
          <button className="btn btn-sm" disabled={page >= last} onClick={() => setPage(page + 1)}>Siguiente</button>
        </nav>
      )}
      {open !== null && <BetModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
