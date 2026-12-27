import { ApiTextarea, ApiInput, ApiSecretInput } from './ApiInput';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ActiveMsg2GlobalConfig } from '../../types';
import { createAmsgConnectionCode, parseAmsgConnectionCode, verifyAmsgConnection, type AmsgConnection } from '../../utils/amsgConnectionCode';
import { discoverAmsgBackends, type ExistingAmsgBackend } from '../../utils/cfProvision';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { focusSettingsBackIfNeeded } from './SettingsDetailPage';
import BackButton from '../os/BackButton';
import { AmsgIcon, AmsgNavRow } from './AmsgArtwork';
import { CARD_CLASS, CARD_HEADER_CLASS, CARD_TITLE_CLASS, FIELD_CLASS } from '../os/fieldStyles';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';

export interface AmsgDiscoveryRequest { token: string; scriptName: string; }

export default function AmsgConnectionTransfer({ config, onApply, receive = false, initialToken = '', initialScriptName = 'sullyos-amsg', active = true, discoveryRequest, onDiscoveryStarted, onRestoreBackup, onRedeploy, intent = 'connect', part = 'all' }: {
  config: ActiveMsg2GlobalConfig; onApply: (connection: AmsgConnection) => Promise<void>; receive?: boolean; initialToken?: string; active?: boolean;
  discoveryRequest?: AmsgDiscoveryRequest | null; onDiscoveryStarted?: () => void;
  onRestoreBackup?: () => void;
  onRedeploy?: (token: string, backend: ExistingAmsgBackend) => Promise<void>;
  intent?: 'connect' | 'redeploy';
  initialScriptName?: string;
  /** 接收时只摆哪一块：code 只有连接码表单，token 只有 Token 查找（查到后仍可就地用连接码恢复连接）。 */
  part?: 'all' | 'code' | 'token';
}) {
  const [mode, setMode] = useState<'send' | 'receive' | null>(receive ? 'receive' : null);
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<AmsgConnection | null>(null);
  const [exportCode, setExportCode] = useState('');
  const [token, setToken] = useState(initialToken);
  const [scriptName, setScriptName] = useState(initialScriptName);
  const [found, setFound] = useState<ExistingAmsgBackend[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [discoveryOpen, setDiscoveryOpen] = useState(intent === 'redeploy' || part === 'token');
  const [discoveryError, setDiscoveryError] = useState('');
  const [automaticDiscovery, setAutomaticDiscovery] = useState(false);
  const [focusTarget, setFocusTarget] = useState<'discovery' | 'results' | 'code' | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [pendingRedeploy, setPendingRedeploy] = useState<ExistingAmsgBackend | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const codeForm = useRef<HTMLDivElement>(null);
  const discovery = useRef<HTMLElement>(null);
  const discoveryStarted = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const section = useRef<HTMLElement>(null);
  useEffect(() => { if (active) focusSettingsBackIfNeeded(section.current); }, [active, mode, preview, exportCode]);
  useLocalBackHandler(() => {
    if (busy) return true;
    if (pendingRedeploy) { setPendingRedeploy(null); return true; }
    if (mode === 'receive' && preview) { setPreview(null); setError(''); return true; }
    if (mode === 'send' && exportCode) { setExportCode(''); setNotice(''); return true; }
    if (recovering && found?.length) { setRecovering(false); setDiscoveryOpen(true); setFocusTarget('results'); return true; }
    if (!receive && mode) { setMode(null); setError(''); return true; }
    return false;
  }, 40, active);
  const find = useCallback(async (lookupToken: string, lookupScriptName: string) => {
    setBusy(true); setDiscoveryError(''); setFound(null); setWarnings([]);
    try {
      const result = await discoverAmsgBackends(
        lookupToken,
        lookupScriptName.trim(),
        ...(config.useRelay ? [{ useRelay: config.useRelay, relayToken: config.relayToken }] : []),
      );
      setFound(result.backends); setWarnings(result.warnings); setToken(lookupToken);
      setSelectedAccount(result.backends.length === 1 ? result.backends[0].account.id : '');
      setRecovering(false); setPendingRedeploy(null); setFocusTarget(result.backends.length ? 'results' : 'discovery');
    }
    catch (e) { setDiscoveryError(e instanceof Error ? e.message : '查找失败，请稍后重试。'); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => {
    // A deployment collision hands off one lookup. Tab changes and StrictMode
    // effect replays must not send it again or retain a second copy of the token.
    if (!active || !discoveryRequest || discoveryStarted.current) return;
    discoveryStarted.current = true;
    setMode('receive'); setDiscoveryOpen(true); setAutomaticDiscovery(true); setFocusTarget('discovery');
    setToken(discoveryRequest.token); setScriptName(discoveryRequest.scriptName);
    void find(discoveryRequest.token, discoveryRequest.scriptName);
    onDiscoveryStarted?.();
  }, [active, discoveryRequest, find, onDiscoveryStarted]);
  useEffect(() => {
    if (!active || !focusTarget) return;
    // Run after the parent has reset the connection page's scroll position.
    const frame = requestAnimationFrame(() => {
      const target = focusTarget === 'results' ? resultsRef.current : focusTarget === 'code' ? codeForm.current : discovery.current;
      const control = focusTarget === 'code' ? target?.querySelector('textarea') : focusTarget === 'discovery' ? target?.querySelector<HTMLElement>(':scope > summary') : target; // 只认外层折叠行，别落到里面的「数据去向」
      control?.focus({ preventScroll: true }); target?.scrollIntoView?.({ block: 'start' });
      setFocusTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, focusTarget]);
  const apply = async () => {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      const checked = parseAmsgConnectionCode(createAmsgConnectionCode(preview));
      await verifyAmsgConnection(checked, { useRelay: config.useRelay, relayToken: config.relayToken });
      await onApply(checked);
      setCode(''); setToken(''); setPreview(null); setMode(null); setNotice('已恢复与原后台的连接。请前往「通知与设备」检查此设备的通知。');
    } catch (e) { setError(e instanceof Error ? e.message : '连接失败，请重试。'); }
    finally { setBusy(false); }
  };
  const discoveryBody = <>
        {found?.length ? <div ref={resultsRef} tabIndex={-1} className="amsg-discovery-actions" aria-label="已有后台的下一步">
          <h4>找到 {found.length} 个已有后台</h4>
          {found.length > 1 && <label>选择后台<select aria-label="选择已有后台" disabled={busy || !!pendingRedeploy} value={selectedAccount} onChange={event => setSelectedAccount(event.target.value)}><option value="">请选择账号</option>{found.map(item => <option key={item.account.id} value={item.account.id}>{item.account.name} · {item.scriptName}</option>)}</select></label>}
          {found.filter(item => item.account.id === selectedAccount).map(item => <div key={item.account.id} className="amsg-discovered-backend"><strong>{item.account.name} · {item.scriptName}</strong>{item.urls.map(url => <p key={url}>{url}</p>)}{item.redeploying && <p>后台已暂停，继续完成上次的重新配置。</p>}</div>)}
          {pendingRedeploy ? <div className="amsg-redeploy-confirm" aria-label="重新部署确认">
            <h4>重新部署 {pendingRedeploy.scriptName}？</h4>
            <p>将先停止此后台接收和执行新任务，等待旧任务结束，再更换密钥和数据库。首次等待约 31 分钟，可关闭页面，稍后返回继续。</p>
            <p className="amsg-caption">旧数据库和本机聊天保留，旧设备需要重新连接。已发出的通知可能延迟送达；其他独立部署的后台不会被停用。</p>
            <p className="amsg-caption">使用此后台的所有用户空间都会受影响。角色设置保留，部署后继续检查通知和角色开关。</p>
            <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} disabled={busy} onClick={async () => {
              if (!onRedeploy || !token) return;
              setBusy(true); setDiscoveryError('');
              try { await onRedeploy(token, pendingRedeploy); }
              catch (error) { setDiscoveryError(error instanceof Error ? error.message : '未能开始重新部署，请重试。'); }
              finally { setBusy(false); }
            }}>{busy ? '正在准备…' : '确认重新部署'}</button>
            <button type="button" className={MODAL_SECONDARY_BUTTON_CLASS} disabled={busy} onClick={() => setPendingRedeploy(null)}>保留原后台</button>
          </div> : <>
            {intent === 'connect' && !found.find(item => item.account.id === selectedAccount)?.redeploying && <><button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} disabled={busy} onClick={() => { setRecovering(true); setFocusTarget('code'); }}>用连接码恢复连接</button>
            {onRestoreBackup && <button type="button" className={MODAL_SECONDARY_BUTTON_CLASS} disabled={busy} onClick={onRestoreBackup}>从备份恢复</button>}</>}
            {onRedeploy && <button type="button" className={intent === 'redeploy' || found.find(item => item.account.id === selectedAccount)?.redeploying ? MODAL_PRIMARY_BUTTON_CLASS : MODAL_SECONDARY_BUTTON_CLASS} disabled={busy || !selectedAccount || !token} onClick={() => setPendingRedeploy(found.find(item => item.account.id === selectedAccount) || null)}>{found.find(item => item.account.id === selectedAccount)?.redeploying ? '继续重新部署' : '重新部署，不接续旧数据'}</button>}
            {found.length > 1 && !selectedAccount && <p className="amsg-caption">重新部署前，请先选择上方的账号。</p>}
            <button type="button" className="amsg-text-button" disabled={busy} onClick={() => { setFound(null); setWarnings([]); setFocusTarget('discovery'); }}>更换 Token 或重新查找</button>
          </>}
        </div> : <>
        <div className="amsg-transfer-form">
          {automaticDiscovery && <p className="amsg-caption">检测到已有部署，已切换到查找，并填入刚才填写的 Token。</p>}
          <label>Cloudflare API Token<ApiSecretInput value={token} disabled={busy} onApply={next => { setToken(next); setFound(null); setWarnings([]); }} placeholder="粘贴 Cloudflare API Token" className={`${FIELD_CLASS} text-left font-normal`} /></label>
          <label>Worker 名称<ApiInput value={scriptName} disabled={busy} onChange={e => { setScriptName(e.target.value); setFound(null); setWarnings([]); }} /></label>
          <details className="amsg-disclosure amsg-details"><summary>数据去向<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary><p className="amsg-caption">Token 经当前网络代理查询 Cloudflare。</p></details>
          <button type="button" className={MODAL_SECONDARY_BUTTON_CLASS} disabled={busy || !token.trim()} onClick={() => void find(token, scriptName)}>{busy ? '正在查找…' : '查找已有后台'}</button>
          {found && <div role="status" className="amsg-discovery-results">
            <h4>{found.length ? `找到 ${found.length} 个已有后台` : '未找到可确认的后台'}</h4>
            {found.map(item => <div key={item.account.id}><strong>{item.account.name} · {item.scriptName}</strong>{item.urls.length ? item.urls.map(url => <p key={url} className="break-all">{url}</p>) : <p>已找到部署，访问地址请从原设备的连接码获取。</p>}</div>)}
            <p>{found.length ? '接下来：在原设备复制连接码，或恢复包含后端连接的个人备份。Cloudflare 不返回已保存的密钥，Token 本身不能恢复原用户身份。' : '请确认 Token 的账号范围、Worker 名称和读取权限。未找到并不代表原后台已删除。'}</p>
          </div>}
        </div>
        </>}
        {discoveryError && <p role="alert" className="amsg-form-error">{discoveryError}</p>}
        {warnings.map(warning => <p key={warning} role="status">{warning}</p>)}
  </>;
  /** 子页左上角的返回：直接回「在另一台设备使用」，不逐层收起。系统返回仍按上面的局部返回逐层退。 */
  const leaveSubpage = () => {
    if (busy) return;
    setMode(null); setExportCode(''); setPreview(null); setPendingRedeploy(null); setError('');
  };
  return <section ref={section} className="amsg-transfer">
    {!receive && (mode ? <div className="amsg-subpage-head"><BackButton onClick={leaveSubpage} /><h4>{mode === 'send' ? '为新设备生成连接码' : '接入已有后台'}</h4></div> : <>
      <div className={CARD_CLASS}>
        <div className={CARD_HEADER_CLASS}><h3 className={CARD_TITLE_CLASS}>在另一台设备使用</h3></div>
        <div className="border-t border-slate-100">
          <AmsgNavRow disabled={busy || !config.initializedAt} onClick={() => { setMode('send'); setError(''); }} title="为新设备生成连接码" sub="在当前设备生成" />
          <AmsgNavRow disabled={busy} onClick={() => { setMode('receive'); setExportCode(''); setError(''); }} title="接入已有后台" sub="在新设备粘贴连接码" />
        </div>
      </div>
    </>)}
    {mode === 'send' && <div className={`amsg-transfer-form ${CARD_CLASS} py-5`}>
      <p>连接码包含后台地址、密钥和原用户身份，持有者可访问你的后台。请仅发送至自己的设备。</p>
      <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} onClick={() => {
        try { setExportCode(createAmsgConnectionCode(config)); setError(''); } catch (e) { setError((e as Error).message); }
      }}>生成连接码</button>
      {exportCode && <><textarea aria-label="本机连接码" readOnly value={exportCode} rows={3} spellCheck={false} />
        <button type="button" className={MODAL_SECONDARY_BUTTON_CLASS} onClick={async () => {
          try { await navigator.clipboard.writeText(exportCode); setNotice('连接码已复制，请在新设备「后台连接 → 曾使用过或正在使用」中粘贴。'); }
          catch { setError('无法自动复制，请长按上方连接码，全选后复制。'); }
        }}>复制连接码</button><button type="button" className="amsg-text-button" onClick={() => setExportCode('')}>隐藏连接码</button></>}
    </div>}
    {mode === 'receive' && <div className={`amsg-transfer-form ${CARD_CLASS} py-5`}>
      {((part !== 'token' && !found?.length && intent === 'connect') || recovering) && <div ref={codeForm} className="amsg-transfer-form">
      {part !== 'code' && <h3>连接原有后台</h3>}
      <p>在原设备的「后台管理 › 换机与迁移」生成连接码，并粘贴到此处。</p>
      <ApiTextarea aria-label="粘贴连接码" placeholder="SULLY-AMSG2:…" value={code} rows={3} disabled={busy} onChange={e => { setCode(e.target.value); setPreview(null); setError(''); }} />
      {!preview ? <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} disabled={busy || !code.trim()} onClick={() => {
        try { setPreview(parseAmsgConnectionCode(code)); setError(''); } catch (e) { setError((e as Error).message); }
      }}>读取连接码</button> : <div className="amsg-connection-preview">
        <span className="amsg-eyebrow">即将连接</span><strong className="break-all">{preview.workerUrl.replace(/^https:\/\//, '')}</strong>
        <label>后台地址（可换成自己的域名）<ApiInput type="url" value={preview.workerUrl} disabled={busy} onChange={e => setPreview({ ...preview, workerUrl: e.target.value })} /></label>
        <p>将沿用原用户身份和云端任务。此设备登记通知后会替换原设备的通知接收位置。</p>
        <p>连接码不包含角色和聊天记录；没有原角色的设备无法自动恢复角色和聊天记录。如需完整接续聊天，请恢复个人备份。</p>
        <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} disabled={busy} onClick={() => {
          try { parseAmsgConnectionCode(createAmsgConnectionCode(preview)); void apply(); } catch (e) { setError((e as Error).message); }
        }}>{busy ? '正在连接…' : '验证并连接此设备'}</button>
      </div>}
      {recovering && <button type="button" className="amsg-text-button" disabled={busy} onClick={() => { setRecovering(false); setPreview(null); setDiscoveryOpen(true); setFocusTarget('results'); }}>返回查找结果</button>}
      </div>}
      {/* 重新部署的子页本身就有标题，查找区直接摊开，不再套一层折叠。 */}
      {!recovering && part !== 'code' && (intent === 'redeploy' ? <div ref={discovery as React.RefObject<HTMLDivElement>} className="amsg-discovery-page">
        {discoveryBody}
      </div> : <details ref={discovery as React.RefObject<HTMLDetailsElement>} className="amsg-disclosure amsg-details" open={discoveryOpen} onToggle={event => setDiscoveryOpen(event.currentTarget.open)}><summary>{automaticDiscovery || part === 'token' ? '查找已有部署' : '仅有 Cloudflare Token？查找已有部署'}<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
        {discoveryBody}
      </details>)}
      {part === 'all' && intent === 'connect' && (!found?.length || recovering) && <details className="amsg-disclosure amsg-details"><summary>原设备不在身边，或已导入备份<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary><p>个人备份导出时需勾选「包含主动消息 2.0 的后端连接」，恢复时同意恢复连接。如未包含，可在原设备复制连接码。仅凭 Token 和地址无法恢复旧密钥；没有连接码、原设备或带连接的备份时，可选择重新部署。</p>{onRestoreBackup && <button type="button" className={MODAL_SECONDARY_BUTTON_CLASS} disabled={busy} onClick={onRestoreBackup}>从备份恢复</button>}<p>「迁入独立用户」会保留目的地的后台连接，不接续来源任务。</p></details>}
    </div>}
    {error && <p role="alert" className="amsg-form-error">{error}</p>}
    {notice && <p role="status" className="amsg-form-notice">{notice}</p>}
  </section>;
}
