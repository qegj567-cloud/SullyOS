import React from 'react';
import { CaretRight } from '@phosphor-icons/react';

/** Keep the destination visible while the disconnected page is non-interactive. */
export default function AmsgConnectionGate({ connected, onConnect, children }: {
  connected: boolean;
  onConnect: () => void;
  children: React.ReactNode;
}) {
  return <>
    {!connected && <div className="amsg-connect-notice" role="note">
      <div><strong>请先连接你的后台</strong></div>
      <button type="button" onClick={onConnect}>前往连接后台<CaretRight size={14} aria-hidden="true" /></button>
    </div>}
    <fieldset disabled={!connected} aria-disabled={!connected || undefined} {...(!connected ? { inert: '' } : {})} className="amsg-connection-gated">
      {children}
    </fieldset>
  </>;
}
