import { useEffect, useState } from 'react';
import { api, post } from '../lib/api';
import { GAME_NAMES, dateTime } from '../lib/format';
import { session, toast, useStore } from '../lib/store';
import { GAME_IDS, type GameId } from '../../../shared/catalog';
import { showError } from '../games/shell';
import { verifyBet } from '../lib/verify';
import { SCATTER_VERSION } from '../../../shared/games/scatter';

interface FairInfo {
  current: { serverSeedHash: string; clientSeed: string; nonce: number } | null;
  previous: { serverSeed: string; serverSeedHash: string; clientSeed: string; nonces: number; revealedAt: number } | null;
}

function randomSeed() {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export default function Fair() {
  const { user } = useStore(session);
  const [info, setInfo] = useState<FairInfo | null>(null);
  const [seed, setSeed] = useState(randomSeed());
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState({ game: 'dados' as GameId, serverSeed: '', clientSeed: '', nonce: '0', rows: '12', mines: '3', rtp: '97,00' });
  const [out, setOut] = useState<{ hash: string; lines: string[] } | null>(null);

  useEffect(() => {
    if (user) api<FairInfo>('/api/fair').then(setInfo).catch(showError);
  }, [user]);

  async function rotate() {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(seed)) return toast('La semilla puede tener hasta 64 letras, números, punto, guion o guion bajo.', 'error');
    setBusy(true);
    try {
      setInfo(await post<FairInfo>('/api/fair/rotate', { clientSeed: seed }));
      setSeed(randomSeed());
      toast('Listo: se reveló la semilla anterior y empezó un par nuevo.', 'win');
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    const nonce = Number(v.nonce);
    if (!v.serverSeed || !v.clientSeed || !Number.isInteger(nonce) || nonce < 0) return toast('Completá semilla del servidor, del cliente y nonce.', 'error');
    const rtpBps = Math.round(Number(v.rtp.replace(',', '.')) * 100);
    setOut(await verifyBet({ game: v.game, serverSeed: v.serverSeed.trim(), clientSeed: v.clientSeed.trim(), nonce, params: { rows: Number(v.rows), mines: Number(v.mines), v: SCATTER_VERSION }, rtpBps }));
  }

  const usePrevious = () => info?.previous && setV({ ...v, serverSeed: info.previous.serverSeed, clientSeed: info.previous.clientSeed });

  return (
    <>
      <div className="page-head photo-band" style={{ ['--photo' as string]: 'url(/img/maquinas.webp)', ['--photo-pos' as string]: 'right center' }}>
        <div>
          <p>Cada resultado sale de tus semillas. Nadie, ni siquiera el casino, puede cambiarlo después de que apostás.</p>
        </div>
      </div>
      <div className="grid-2">
        <div className="stack">
          <div className="card card-pad stack">
            <h2>Cómo funciona</h2>
            <ol className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6, fontSize: 13.5 }}>
              <li>Antes de jugar te mostramos el <b>hash SHA-256</b> de la semilla del servidor. La semilla queda guardada y no cambia.</li>
              <li>Vos elegís la <b>semilla del cliente</b>. Cada apuesta suma 1 al <b>nonce</b>.</li>
              <li>El resultado es HMAC-SHA256(semilla del servidor, «semilla del cliente:nonce:ronda»), convertido en números entre 0 y 1.</li>
              <li>Cuando cambiás de semilla, se revela la anterior: comprobá que su hash coincide y recalculá cualquier apuesta.</li>
            </ol>
            <p className="faint" style={{ fontSize: 12 }}>El número que sale es siempre el mismo para las mismas semillas.</p>
          </div>
          {user ? (
            <div className="card card-pad stack">
              <h2>Tus semillas</h2>
              {!info ? <div className="skeleton" style={{ height: 120 }} /> : (
                <>
                  <div className="stack-sm">
                    <span className="label">Hash de la semilla del servidor (actual)</span>
                    <div className="mono" style={{ fontSize: 12 }}>{info.current?.serverSeedHash}</div>
                    <div className="kv"><span>Semilla del cliente</span><b className="mono">{info.current?.clientSeed}</b></div>
                    <div className="kv"><span>Próximo nonce</span><b>{info.current?.nonce}</b></div>
                  </div>
                  <div className="field">
                    <label htmlFor="cs">Nueva semilla del cliente</label>
                    <div className="input-group">
                      <input id="cs" value={seed} maxLength={64} onChange={(e) => setSeed(e.target.value)} style={{ paddingLeft: 12 }} />
                      <button type="button" onClick={() => setSeed(randomSeed())}>Al azar</button>
                    </div>
                  </div>
                  <button className="btn btn-primary" disabled={busy} onClick={rotate}>Cambiar semillas y revelar la actual</button>
                  {info.previous && (
                    <div className="stack-sm">
                      <div className="divider" />
                      <span className="label">Semilla anterior (revelada el {dateTime(info.previous.revealedAt)})</span>
                      <div className="mono" style={{ fontSize: 12 }}>{info.previous.serverSeed}</div>
                      <div className="kv"><span>Semilla del cliente</span><b className="mono">{info.previous.clientSeed}</b></div>
                      <div className="kv"><span>Apuestas con ese par</span><b>{info.previous.nonces}</b></div>
                      <button className="btn btn-sm" onClick={usePrevious}>Usar en el verificador</button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : <div className="notice">Ingresá para ver y cambiar tus semillas.</div>}
        </div>
        <div className="card card-pad stack">
          <h2>Verificador</h2>
          <p className="muted" style={{ fontSize: 13 }}>Se calcula en tu navegador, con el mismo código que usa el servidor.</p>
          <div className="field">
            <label htmlFor="vg">Juego</label>
            <select id="vg" className="select" value={v.game} onChange={(e) => setV({ ...v, game: e.target.value as GameId })}>
              {GAME_IDS.map((g) => <option key={g} value={g}>{GAME_NAMES[g]}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="vs">Semilla del servidor</label><input id="vs" className="input mono" value={v.serverSeed} onChange={(e) => setV({ ...v, serverSeed: e.target.value })} /></div>
          <div className="field"><label htmlFor="vc">Semilla del cliente</label><input id="vc" className="input mono" value={v.clientSeed} onChange={(e) => setV({ ...v, clientSeed: e.target.value })} /></div>
          <div className="field"><label htmlFor="vn">Nonce</label><input id="vn" className="input" inputMode="numeric" value={v.nonce} onChange={(e) => setV({ ...v, nonce: e.target.value.replace(/\D/g, '') })} /></div>
          {v.game === 'plinko' && <div className="field"><label htmlFor="vr">Filas</label><input id="vr" className="input" inputMode="numeric" value={v.rows} onChange={(e) => setV({ ...v, rows: e.target.value.replace(/\D/g, '') })} /></div>}
          {v.game === 'minas' && <div className="field"><label htmlFor="vm">Minas</label><input id="vm" className="input" inputMode="numeric" value={v.mines} onChange={(e) => setV({ ...v, mines: e.target.value.replace(/\D/g, '') })} /></div>}
          {v.game === 'crash' && <div className="field"><label htmlFor="vt">RTP de la apuesta (%)</label><input id="vt" className="input" value={v.rtp} onChange={(e) => setV({ ...v, rtp: e.target.value })} /></div>}
          <button className="btn btn-gold" onClick={verify}>Calcular</button>
          {out && (
            <div className="notice" style={{ display: 'block' }}>
              <div className="eyebrow" style={{ marginBottom: 4 }}>Hash de la semilla</div>
              <div className="mono" style={{ fontSize: 12, marginBottom: 8 }}>{out.hash}</div>
              {out.lines.map((l, i) => <div key={i}>{l}</div>)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
