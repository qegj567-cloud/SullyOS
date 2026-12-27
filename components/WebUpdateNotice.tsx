import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { UPDATE_READY_MESSAGE, webUpdateSession } from '../utils/webUpdateSession';
import { RELEASE_CHANNEL } from '../utils/releaseChannel';
import { isDateLostOnReload } from '../utils/dateCloudScene';
import { CanaryBird } from './CanaryBird';
import './WebUpdateNotice.css';

export default function WebUpdateNotice() {
  const state = useSyncExternalStore(webUpdateSession.subscribe, webUpdateSession.getSnapshot, webUpdateSession.getSnapshot);
  const { suspendedCall, suspendedDate, activeApp } = useOS();
  const sysBusy = useOSStatus(s => s.sysOperation.status === 'processing');
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    webUpdateSession.setBlocked(sysBusy || Boolean(suspendedCall) || isDateLostOnReload(suspendedDate) || activeApp === 'call');
    return () => webUpdateSession.setBlocked(false);
  }, [sysBusy, suspendedCall, suspendedDate, activeApp]);
  if (!state.available || state.dismissed) return null;
  return createPortal(
    <aside className="sully-web-update" data-channel={RELEASE_CHANNEL} role="region" aria-label="网页更新">
      {RELEASE_CHANNEL === 'canary' && <CanaryBird size={34} mode={state.working ? 'fly' : 'idle'} className="sully-web-update-bird" />}
      <strong>{confirming ? '更新并刷新页面？' : '新版本已准备好'}</strong>
      <p>{confirming ? '请先保存正在编辑的内容。聊天记录和角色数据会保留。' : '可立即更新，也可稍后前往「设置」点击「检查网页更新」。'}</p>
      {state.message && state.message !== UPDATE_READY_MESSAGE && <p role="status">{state.message}</p>}
      <div>
        <button type="button" disabled={state.working} onClick={() => confirming ? void webUpdateSession.apply() : setConfirming(true)}>{state.working ? '正在更新…' : confirming ? '确认已保存，立即刷新' : '立即更新'}</button>
        <button type="button" disabled={state.working} onClick={() => { setConfirming(false); webUpdateSession.dismiss(); }}>稍后</button>
      </div>
    </aside>, document.body,
  );
}
