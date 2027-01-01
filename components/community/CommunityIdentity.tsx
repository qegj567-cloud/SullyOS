// 社区账号的身份确认页，应用内送审和问题反馈共用：Discord 登录（后端开放时才显示），或填写中转令牌。设计见 docs/custom-apps.md「在应用里送审」。
// 登录在外部浏览器里完成，不会跳回来：iOS 主屏幕网页版和 Safari 的存储分开，安卓包也会跳到系统浏览器。
// 所以这里拿着登录编号轮询结果；页面不可见时停，回到前台立刻问一次。
import React, { useEffect, useRef, useState } from 'react';
import { ActiveMsgStore } from '../../utils/activeMsgStore';
import { isRelayTokenWellFormed } from '../../utils/amsgRelay';
import { checkDiscordLogin, clearPendingDiscordLogin, readPendingDiscordLogin, startDiscordLogin, type PendingDiscordLogin } from '../../utils/community/account';
import { packageHas } from '../../utils/iosPackage';
import { ApiSecretInput } from '../settings/ApiInput';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import { CALLOUT_DANGER_CLASS, CARD_CLASS, CARD_TITLE_CLASS, FIELD_CLASS, FIELD_HELP_CLASS } from '../os/fieldStyles';

const POLL_MS = 2500;

/** 社区各页底部操作栏和滚动区的下边距：让开系统的底部安全区。 */
export const COMMUNITY_BOTTOM_STYLE: React.CSSProperties = { paddingBottom: 'calc(var(--safe-bottom, 0px) + 1rem)' };

/** 一次登录走到的各个结局，交给界面做统计。 */
type LoginStep = 'started' | 'done' | 'denied' | 'cancelled' | 'expired' | 'failed';

const DiscordLogin: React.FC<{ onReady: () => void; onLogin?: (step: LoginStep) => void }> = ({ onReady, onLogin }) => {
  const [pending, setPending] = useState<PendingDiscordLogin | null>(readPendingDiscordLogin);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let asking = false;
    const stop = (message: string) => { stopped = true; clearPendingDiscordLogin(); setPending(null); setError(message); };
    const ask = async () => {
      if (stopped || asking || document.visibilityState === 'hidden') return;
      asking = true;
      try {
        const status = await checkDiscordLogin(pending.loginId);
        if (stopped) return;
        if (status === 'done') { stopped = true; onLogin?.('done'); onReady(); return; }
        if (status === 'denied') { onLogin?.('denied'); stop('已在登录页取消登录。'); return; }
        if (status === 'failed') { onLogin?.('failed'); stop('登录信息保存失败，请重新登录。'); return; }
        if (status === 'expired' || Date.now() > pending.expiresAt) { onLogin?.('expired'); stop('登录已过期，请重新登录。'); }
      } catch {
        // 一次没问到（刚切回来还没联网）不算失败，下一次接着问；到期就停。原因已记日志
        if (!stopped && Date.now() > pending.expiresAt) { onLogin?.('expired'); stop('登录已过期，请重新登录。'); }
      } finally {
        asking = false;
      }
    };
    const timer = setInterval(() => void ask(), POLL_MS);
    const onVisible = () => void ask();
    document.addEventListener('visibilitychange', onVisible);
    void ask();
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setStarting(true);
    setError('');
    try {
      setPending(await startDiscordLogin());
      onLogin?.('started');
    } catch (caught) {
      onLogin?.('failed');
      setError(caught instanceof Error ? caught.message : '登录发起失败，请重试');
    } finally {
      setStarting(false);
    }
  };

  return (
    <section className={`${CARD_CLASS} py-4`}>
      <h2 className={CARD_TITLE_CLASS}>Discord 登录</h2>
      {pending ? (
        <>
          <p className="mt-3 text-center text-3xl font-bold tabular-nums tracking-widest text-slate-800">{pending.code}</p>
          <p className={FIELD_HELP_CLASS}>登录页会显示同一组数字。如不一致，请勿确认。</p>
          {/* 要由这一下点按直接打开，所以地址先取好，这里是普通链接 */}
          <a href={pending.loginUrl} target="_blank" rel="noopener noreferrer" className={`${MODAL_PRIMARY_BUTTON_CLASS} mt-3`}>打开登录页</a>
          <p role="status" className="mt-3 text-center text-xs text-slate-500">等待登录完成，完成后请返回此页面</p>
          <button type="button" onClick={() => { onLogin?.('cancelled'); clearPendingDiscordLogin(); setPending(null); }} className={`${MODAL_SECONDARY_BUTTON_CLASS} mt-3`}>取消登录</button>
        </>
      ) : (
        <button type="button" onClick={() => void start()} disabled={starting} className={`${MODAL_PRIMARY_BUTTON_CLASS} mt-3`}>{starting ? '正在准备…' : '使用 Discord 登录'}</button>
      )}
      {error && <p role="alert" className="mt-3 text-xs font-bold text-red-600">{error}</p>}
      <p className={FIELD_HELP_CLASS}>{packageHas('customAppMaker') ? '登录用于送审和管理自己的 App，以及浏览和发布社区反馈。' : '登录用于浏览和发布社区反馈。'}连续 30 天未使用时需重新登录。登录页无法打开时，请使用中转令牌。</p>
    </section>
  );
};

const CommunityIdentity: React.FC<{
  discordLogin: boolean;
  /** 之前的身份为什么不能用了。 */
  reason?: string;
  /** 这一处为什么要确认身份。 */
  intro: string;
  onLogin?: (step: LoginStep) => void;
  onReady: () => void;
}> = ({ discordLogin, reason, intro, onLogin, onReady }) => {
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const saveToken = async (value: string) => {
    const token = value.trim();
    if (savingRef.current || !token) return;
    if (!isRelayTokenWellFormed(token)) { setError('中转令牌格式有误'); return; }
    savingRef.current = true;
    setError('');
    try {
      // 和「大陆连接优化」里填的是同一个，只存令牌，不打开任何中转开关
      await ActiveMsgStore.saveGlobalConfig({ relayToken: token });
      onReady();
    } catch (caught) {
      console.warn('[community] 保存中转令牌失败', caught);
      setError('保存失败，请重试');
    } finally {
      savingRef.current = false;
    }
  };
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3" style={COMMUNITY_BOTTOM_STYLE}>
      {reason && <p role="alert" className={CALLOUT_DANGER_CLASS}>{reason}</p>}
      <p className="px-1 text-sm text-slate-600">{intro}</p>
      {discordLogin && <DiscordLogin onReady={onReady} onLogin={onLogin} />}
      <section className={`${CARD_CLASS} py-4`}>
        <h2 className={`${CARD_TITLE_CLASS} mb-3`}>中转令牌</h2>
        <ApiSecretInput value="" onApply={(value) => void saveToken(value)} aria-label="中转令牌" placeholder="填写中转令牌" className={`${FIELD_CLASS} font-mono`} />
        {error && <p role="alert" className="mt-2 mx-1 text-xs font-bold text-red-600">{error}</p>}
        <p className={FIELD_HELP_CLASS}>在官方 Discord 社区发送 /中转令牌 领取，与「设置 → 大陆连接优化」中的令牌相同。重新领取后，之前的令牌失效。</p>
      </section>
    </div>
  );
};

export default CommunityIdentity;
