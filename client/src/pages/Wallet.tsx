import { useEffect, useState } from 'react';
import { Link } from '../lib/router';
import { api, post } from '../lib/api';
import { dateTime, money, parseAmount } from '../lib/format';
import { setBalance, toast } from '../lib/store';
import { showError } from '../games/shell';
import { FLEECA_DIGITS, cleanFleeca } from '../../../shared/withdrawals';

interface Transfer { id: number; kind: 'deposit' | 'withdraw'; amount: number; status: 'pending' | 'completed' | 'failed'; approvalUrl: string | null; createdAt: number; manual?: boolean; review?: boolean; approved?: boolean; ticketId?: number | null }
interface WalletInfo { balance: number; bonus?: number; bankBalance: number | null; characterName: string; limits: { min: number; max: number }; review: { over: number; days: number }; needsFleeca: boolean; fleeca: string | null; frozen: { ticketId: number | null; amount: number } | null; transfers: Transfer[] }

const STATUS: Record<Transfer['status'], [string, string]> = { pending: ['Pendiente', 'gold'], completed: ['Completada', 'win'], failed: ['Rechazada', 'loss'] };
const QUICK = [10_000, 50_000, 100_000, 500_000];

const statusText = (t: Transfer): string =>
  t.kind !== 'withdraw' || t.status !== 'pending' ? STATUS[t.status][0] : t.approved ? 'Aprobado' : t.review ? 'Congelado' : t.manual ? 'En revisión' : STATUS.pending[0];

/** Solo se muestran enlaces de aprobación https (nunca javascript: ni otros esquemas). */
const safeUrl = (u: string | null) => {
  if (!u) return null;
  try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; }
};

export default function Wallet() {
  const [info, setInfo] = useState<WalletInfo | null>(null);
  const [tab, setTab] = useState<'deposit' | 'withdraw'>('deposit');
  const [amount, setAmount] = useState('');
  const [fleeca, setFleeca] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const account = fleeca ?? info?.fleeca ?? '';

  const load = () => api<WalletInfo>('/api/wallet').then((r) => { setInfo(r); setBalance(r.balance); }).catch(showError);
  useEffect(() => { load(); }, []);

  // Al volver de confirmar el pago en VW-RP (o mientras haya depósitos pendientes) se consulta solo.
  const pendingDeposits = info?.transfers.filter((t) => t.kind === 'deposit' && t.status === 'pending').map((t) => t.id).join(',') ?? '';
  useEffect(() => {
    if (!pendingDeposits) return;
    const ids = pendingDeposits.split(',').map(Number);
    let n = 0;
    const tick = async () => {
      n++;
      for (const id of ids) await post(`/api/wallet/transfers/${id}/refresh`, {}).catch(() => null);
      load();
    };
    tick();
    const timer = setInterval(() => (n < 40 ? tick() : clearInterval(timer)), 6000);
    return () => clearInterval(timer);
  }, [pendingDeposits]);

  async function submit() {
    const n = parseAmount(amount);
    if (!info) return;
    if (!Number.isSafeInteger(n) || n <= 0) return toast('Ingresá un monto entero y positivo.', 'error');
    if (n < info.limits.min || n > info.limits.max) return toast(`El monto va de ${money(info.limits.min)} a ${money(info.limits.max)}.`, 'error');
    if (tab === 'withdraw' && n > info.balance) return toast('No tenés ese saldo en el casino.', 'error');
    if (tab === 'withdraw' && info.needsFleeca && account.length !== FLEECA_DIGITS) return toast(`El número de cuenta Fleeca tiene ${FLEECA_DIGITS} dígitos.`, 'error');
    if (tab === 'deposit' && info.bankBalance !== null && n > info.bankBalance) return toast('Tu personaje no tiene ese dinero en el banco.', 'error');
    setBusy(true);
    try {
      const r = await post<{ transfer: Transfer; balance: number }>(`/api/wallet/${tab}`, tab === 'withdraw' && info.needsFleeca ? { amount: n, fleeca: account } : { amount: n });
      setBalance(r.balance);
      const st = r.transfer.status;
      if (st === 'completed') toast(tab === 'deposit' ? `Depositaste ${money(n)}.` : `Retiraste ${money(n)} a tu cuenta bancaria.`, 'win');
      else if (st === 'pending' && tab === 'deposit') {
        const url = safeUrl(r.transfer.approvalUrl);
        if (url) { toast('Te llevamos a VW-RP para que confirmes el pago.', 'info'); location.assign(url); return; }
        toast('El depósito quedó pendiente: confirmalo desde VW-RP.', 'info');
      } else if (st === 'pending') toast(r.transfer.review ? `Tu retiro quedó congelado hasta que lo apruebe el staff. Abrimos la consulta #${r.transfer.ticketId} para que hables con ellos.` : r.transfer.manual ? 'Listo. El staff lo revisa y te lo transfiere.' : 'El retiro está en proceso.', 'info');
      else toast('VW-RP rechazó la operación.', 'error');
      setAmount('');
      load();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function refresh(id: number) {
    try {
      const r = await post<{ transfer: Transfer; balance: number }>(`/api/wallet/transfers/${id}/refresh`, {});
      setBalance(r.balance);
      load();
    } catch (e) {
      showError(e);
    }
  }

  return (
    <>
      <div className="page-head photo-band" style={{ ['--photo' as string]: 'url(/img/fichas.png)', ['--photo-pos' as string]: 'right 40%' }}>
        <div>
          <h2 className="ph-title">Billetera</h2>
          <p>Jugás con <b>{info?.characterName ?? 'tu personaje'}</b>. Su saldo en el casino es solo de este personaje. <Link to="/elegir-personaje">Cambiar de personaje</Link></p>
        </div>
      </div>
      <div className={(info?.bonus ?? 0) > 0 ? 'grid-3 grid-4' : 'grid-3'} style={{ marginBottom: 20 }}>
        <div className="card stat"><div className="k">Saldo en el casino</div><div className="v">{info ? money(info.balance) : '—'}</div></div>
        {(info?.bonus ?? 0) > 0 && <div className="card stat stat-bonus"><div className="k">Bono para apostar</div><div className="v">{money(info!.bonus!)}</div><div className="stat-note">No se retira: se usa primero en tus apuestas y lo que ganes va a tu saldo.</div></div>}
        {info?.bankBalance !== null && <div className="card stat"><div className="k">Banco de {info?.characterName ?? 'tu personaje'}</div><div className="v">{info ? money(info.bankBalance!) : '—'}</div></div>}
        <div className="card stat"><div className="k">Límites por operación</div><div className="v" style={{ fontSize: 17, marginTop: 10 }}>{info ? `${money(info.limits.min)} – ${money(info.limits.max)}` : '—'}</div></div>
      </div>
      <div className="grid-2">
        <div className="card card-pad">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'deposit'} onClick={() => setTab('deposit')}>Depositar</button>
            <button role="tab" aria-selected={tab === 'withdraw'} onClick={() => setTab('withdraw')}>Retirar</button>
          </div>
          <div className="stack">
            <div className="field">
              <label htmlFor="w-amount">{tab === 'deposit' ? 'Monto a depositar' : 'Monto a retirar'}</label>
              <div className="input-group">
                <span className="prefix">$</span>
                <input id="w-amount" inputMode="numeric" autoComplete="off" value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, '').slice(0, 13))} />
                {tab === 'withdraw' && <button type="button" disabled={busy || !info?.balance} onClick={() => setAmount(String(Math.min(info!.balance, info!.limits.max)))}>Todo</button>}
              </div>
            </div>
            <div className="quick">
              {QUICK.map((q) => <button key={q} className="btn btn-sm" disabled={busy} onClick={() => setAmount(String(q))}>{money(q)}</button>)}
            </div>
            {tab === 'withdraw' && info?.needsFleeca && (
              <div className="field">
                <label htmlFor="w-fleeca">Cuenta Fleeca de {info.characterName}</label>
                <input id="w-fleeca" className="input mono" inputMode="numeric" autoComplete="off" placeholder={`${FLEECA_DIGITS} dígitos`} value={account} disabled={busy} onChange={(e) => setFleeca(cleanFleeca(e.target.value))} />
              </div>
            )}
            {tab === 'withdraw' && info?.frozen && (
              <div className="notice warn" role="status"><span>
                Tenés {money(info.frozen.amount)} en retiros congelados hasta que el staff los apruebe. Mientras tanto no podés pedir otro.{info.frozen.ticketId && <> <Link to={`/soporte/${info.frozen.ticketId}`}>Hablar con el staff</Link></>}
              </span>              </div>
            )}
            <button className="btn btn-gold btn-lg btn-block" disabled={busy || !amount || (tab === 'withdraw' && !!info?.frozen)} onClick={submit}>{busy ? 'Procesando…' : tab === 'deposit' ? 'Depositar' : 'Retirar'}</button>
            <div className="notice">
              {tab === 'deposit'
                ? `Te llevamos a VW-RP: pagá desde la cuenta Fleeca de ${info?.characterName ?? 'tu personaje'} y confirmá con tu código de verificación. Se acredita apenas lo confirmes.`
                : `Se descuenta de tu saldo al pedirlo y el staff lo aprueba y lo transfiere a esa cuenta. Si se rechaza, vuelve a tu saldo.${info ? ` Si pedís más de ${money(info.review.over)}, de una vez o sumando tus retiros de ${info.review.days} días, queda congelado hasta que lo revise el staff y se abre una consulta.` : ''}${(info?.bonus ?? 0) > 0 ? ' El bono no se puede retirar.' : ''}`}
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Movimientos</h2><button className="btn btn-sm btn-ghost" onClick={load}>Actualizar</button></div>
          {!info ? <div className="skeleton" style={{ height: 200, margin: 20 }} /> : info.transfers.length === 0 ? <div className="empty">Todavía no hiciste movimientos.</div> : (
            <div className="table-wrap">
              <table className="table table-tight">
                <thead><tr><th>Fecha</th><th>Tipo</th><th className="r">Monto</th><th>Estado</th><th /></tr></thead>
                <tbody>
                  {info.transfers.map((t) => {
                    const url = safeUrl(t.approvalUrl);
                    return (
                      <tr key={t.id}>
                        <td className="muted">{dateTime(t.createdAt)}</td>
                        <td>{t.kind === 'deposit' ? 'Depósito' : 'Retiro'}{t.ticketId && t.status === 'pending' && <> · <Link to={`/soporte/${t.ticketId}`}>consulta</Link></>}</td>
                        <td className="r">{money(t.amount)}</td>
                        <td><span className={`badge ${STATUS[t.status][1]}`}>{statusText(t)}</span></td>
                        <td className="r">
                          {t.status === 'pending' && (
                            <span className="row" style={{ justifyContent: 'flex-end' }}>
                              {url && <a className="btn btn-sm" href={url} rel="noopener noreferrer">Confirmar</a>}
                              {!t.manual && <button className="btn btn-sm btn-ghost" onClick={() => refresh(t.id)}>Revisar</button>}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
