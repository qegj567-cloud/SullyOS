import React from 'react';

/** Keep the destination visible while the disconnected page is non-interactive. */
export default function AmsgConnectionGate({ connected, onConnect, children }: {
  connected: boolean;
  onConnect: () => void;
  children: React.ReactNode;
}) {
  return <>
    {!connected && <div className="amsg-connect-notice" role="note">
      <div><strong>先连接你的后台</strong></div>
      <button type="button" onClick={onConnect}>去连接后台 <span aria-hidden="true">›</span></button>
    </div>}
    <fieldset disabled={!connected} aria-disabled={!connected || undefined} {...(!connected ? { inert: '' } : {})} className="amsg-connection-gated">
      {children}
    </fieldset>
  </>;
}
