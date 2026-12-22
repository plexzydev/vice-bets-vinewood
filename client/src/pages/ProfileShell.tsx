import type { ReactNode } from 'react';
import { Link } from '../lib/router';

const TABS = [
  { id: 'perfil', to: '/perfil', label: 'Perfil' },
  { id: 'billetera', to: '/perfil/billetera', label: 'Billetera' },
  { id: 'historial', to: '/perfil/historial', label: 'Historial' },
] as const;

/** Perfil reúne todo lo de la cuenta: el perfil, la billetera y el historial de apuestas. */
export function ProfileShell({ tab, children }: { tab: (typeof TABS)[number]['id']; children: ReactNode }) {
  return (
    <div className="pshell">
      <div className="pshell-head">
        <h1>Perfil</h1>
        <nav className="tabs" aria-label="Secciones del perfil">
          {TABS.map((t) => (
            <Link key={t.id} to={t.to} className="tab" aria-current={t.id === tab ? 'page' : undefined}>{t.label}</Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}
