// 使用帮助里的「问题反馈」：官方 Discord 社区「Bug反馈与疑问咨询」论坛在应用里的样子。
// 能不能用的判断在 FAQApp（canUseFeedback）。列表在标签页里，帖子、新建反馈叠在整个使用帮助上面，返回键逐层退。
// 切到别的标签时只藏起来不卸载，填到一半的内容还在。
import React, { useEffect, useRef, useState } from 'react';
import { ArrowClockwise } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';
import {
  communityErrorCode, communityErrorText, fetchCommunityConfig, isCredentialError, logoutCommunity, resolveCommunityIdentity, type CommunityIdentity,
} from '../../utils/community/account';
import { trackFeedbackOpened } from '../../utils/community/analytics';
import { fetchFeedbackOverview, type FeedbackOverview } from '../../utils/community/forum';
import { useBlockedUsers } from '../../utils/community/blocked';
import { claimFeedbackSeen, FEEDBACK_INTRO_KEY, hasRead, markRead, useFeedbackUnread } from '../../utils/community/seen';
import { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import SegmentedControl from '../os/SegmentedControl';
import { INLINE_BUTTON_CLASS } from '../os/fieldStyles';
import CommunityIdentityPage, { COMMUNITY_BOTTOM_STYLE } from './CommunityIdentity';
import FeedbackFormPage from './FeedbackFormPage';
import FeedbackSamePage from './FeedbackSamePage';
import FeedbackIntro from './FeedbackIntro';
import { AllFeedback, OwnFeedback } from './FeedbackList';
import { BlockedUsersPage } from './FeedbackModeration';
import { FeedbackEditPage, FeedbackPostPage } from './FeedbackPostPage';
import { FeedbackHeader, ICON_BUTTON_CLASS, Spinner, type FeedbackContext, type FeedbackPage } from './feedbackPage';

/** 从新回复横幅进来要去哪：一个帖子，或我的反馈。每次点开是一个新对象。 */
export interface FeedbackIntent { postId?: string }

type Gate = { status: 'checking' } | { status: 'identity'; discordLogin: boolean; reason?: string } | { status: 'failed'; code: string; message: string } | { status: 'ready' };
type Scope = 'all' | 'mine';
type Layer = { key: number; page: FeedbackPage };

/** 换个账号可能就好的几种；其余的失败只给重试。 */
const ACCOUNT_CODES = ['not_member', 'blocked', 'no_access'];

const FeedbackForum: React.FC<{ active: boolean; intent: FeedbackIntent | null }> = ({ active, intent }) => {
  const { addToast, closeApp } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const unread = useFeedbackUnread();
  const blockedCount = Object.keys(useBlockedUsers()).length;
  /** 同意使用前须知之前什么都不请求。 */
  const [agreed, setAgreed] = useState(() => hasRead(FEEDBACK_INTRO_KEY));
  const [gate, setGate] = useState<Gate>({ status: 'checking' });
  const [identity, setIdentity] = useState<CommunityIdentity | null>(null);
  const [overview, setOverview] = useState<FeedbackOverview | null>(null);
  const [scope, setScope] = useState<Scope>(intent && !intent.postId ? 'mine' : 'all');
  const [layers, setLayers] = useState<Layer[]>(intent?.postId ? [{ key: 0, page: { kind: 'post', postId: intent.postId } }] : []);
  const [revision, setRevision] = useState(0);
  /** 从横幅直接进「我的反馈」时，没点过的「全部」不去取。 */
  const allOpened = useRef(false);
  if (scope === 'all') allOpened.current = true;
  const nextKey = useRef(1);
  const guards = useRef(new Map<number, () => Promise<boolean>>());
  const leaving = useRef(false);
  const alive = useRef(true);
  /** 同时确认了两次身份时只用后一次的结果。 */
  const ticketRef = useRef(0);

  const askIdentity = async (reason?: string) => {
    const ticket = ++ticketRef.current;
    setGate({ status: 'checking' });
    const config = await fetchCommunityConfig();
    if (alive.current && ticket === ticketRef.current) setGate({ status: 'identity', discordLogin: config?.discordLogin === true, reason });
  };
  const enter = async (first = false) => {
    const ticket = ++ticketRef.current;
    const current = () => alive.current && ticket === ticketRef.current;
    setGate({ status: 'checking' });
    const who = await resolveCommunityIdentity();
    if (!current()) return;
    if (first) trackFeedbackOpened(intent ? 'notice' : 'tab', who?.kind ?? 'none');
    if (!who) { await askIdentity(); return; }
    claimFeedbackSeen(who.credential);
    setIdentity(who);
    try {
      const next = await fetchFeedbackOverview(who.credential);
      if (!current()) return;
      setOverview(next);
      setGate({ status: 'ready' });
    } catch (caught) {
      if (!current()) return;
      if (isCredentialError(caught)) await onCredentialLost(caught);
      else setGate({ status: 'failed', code: communityErrorCode(caught), message: communityErrorText(caught) });
    }
  };
  /** 登录失效而本机存着中转令牌时直接换用令牌；否则请用户重新确认身份。 */
  const onCredentialLost = async (caught: unknown) => {
    if (communityErrorCode(caught) === 'invalid_session' && await resolveCommunityIdentity()) { if (alive.current) await enter(); return; }
    if (alive.current) await askIdentity(communityErrorText(caught));
  };
  useEffect(() => {
    alive.current = true;
    if (agreed) void enter(true);
    return () => { alive.current = false; };
  }, [agreed]); // eslint-disable-line react-hooks/exhaustive-deps
  useOnlineRetry(gate.status === 'failed', () => void enter());
  const switchAccount = () => {
    if (identity?.kind === 'discord') void logoutCommunity(identity.credential);
    setIdentity(null);
    setOverview(null);
    void askIdentity();
  };

  const open = (page: FeedbackPage) => setLayers((list) => [...list, { key: nextKey.current++, page }]);
  /** 离开前先问；问的时候再按返回不重复弹。 */
  const leave = async (leavingLayers: readonly Layer[], go: () => void, force = false) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      for (const layer of force ? [] : [...leavingLayers].reverse()) {
        const guard = guards.current.get(layer.key);
        if (guard && !await guard()) return;
      }
      go();
    } finally {
      leaving.current = false;
    }
  };
  const back = (force = false) => {
    const top = layers[layers.length - 1];
    if (top) void leave([top], () => setLayers((list) => list.filter((layer) => layer.key !== top.key)), force);
  };
  /** 使用前须知、身份页、失败页占着时，叠着的页都藏在后面。 */
  const layersShown = agreed && (gate.status === 'ready' || gate.status === 'checking');
  useLocalBackHandler(() => {
    if (layersShown) { back(); return true; }
    // 返回键只管看得见的：藏着的页不逐层收，直接关掉应用；里面有没发出的内容时先问
    if (!guards.current.size) return false;
    void leave(layers, closeApp);
    return true;
  }, 60, active && layers.length > 0);

  // 已经开着时又从横幅进来：帖子直接叠上去，正在填的留在下面；去「我的反馈」要先收起叠着的页
  const handled = useRef(intent);
  useEffect(() => {
    if (!intent || intent === handled.current) return;
    handled.current = intent;
    if (intent.postId) open({ kind: 'post', postId: intent.postId });
    else void leave(layers, () => { setLayers([]); setScope('mine'); setRevision((value) => value + 1); });
  }, [intent]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 次数、权限可能变了，悄悄换新；拿不到就用原来的。 */
  const refreshOverview = async () => {
    if (!identity) return;
    const next = await fetchFeedbackOverview(identity.credential).catch(() => null); // 原因已记日志
    if (next && alive.current) setOverview(next);
  };
  const contextFor = (key: number): FeedbackContext | null => identity && overview && {
    credential: identity.credential,
    overview,
    // 藏在别的标签后面时弹不出来，也就等不到答复
    requestConfirm: (options) => (alive.current ? requestConfirm(options) : Promise.resolve(false)),
    addToast,
    onCredentialLost: (caught) => void onCredentialLost(caught),
    open,
    setLeaveGuard: (guard) => { if (guard) guards.current.set(key, guard); else guards.current.delete(key); },
    back,
  };
  const listContext = contextFor(-1);

  const renderPage = ({ key, page }: Layer) => {
    const ctx = contextFor(key);
    if (!ctx) return <><FeedbackHeader title="问题反馈" onBack={() => back()} /><Spinner /></>;
    switch (page.kind) {
      case 'post': return <FeedbackPostPage ctx={ctx} postId={page.postId} />;
      case 'same': return <FeedbackSamePage ctx={ctx} postId={page.postId} onSent={page.onSent} />;
      case 'edit': return <FeedbackEditPage ctx={ctx} page={page} />;
      case 'mine': return <><FeedbackHeader title="我的反馈" onBack={() => back()} /><div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" style={COMMUNITY_BOTTOM_STYLE}><OwnFeedback ctx={ctx} revision={0} /></div></>;
      case 'blocked': return <BlockedUsersPage ctx={ctx} />;
      case 'new': return <FeedbackFormPage ctx={ctx} onPublished={(post) => {
        setLayers((list) => list.map((layer) => (layer.key === key ? { key: nextKey.current++, page: { kind: 'post', postId: post.id } } : layer)));
        setScope('mine');
        setRevision((value) => value + 1);
        void refreshOverview();
      }} />;
    }
  };

  const postProblem = overview && (!overview.canPost ? '当前身份仅可查看，暂不能发布反馈。' : overview.today.used >= overview.today.limit ? `今日发布次数已用完（每日 ${overview.today.limit} 个）。` : '');
  return (
    <div className={active ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
      {!agreed && <FeedbackIntro onAgree={() => { markRead(FEEDBACK_INTRO_KEY); setAgreed(true); }} />}
      {agreed && gate.status === 'checking' && !listContext && <Spinner />}
      {gate.status === 'identity' && <CommunityIdentityPage discordLogin={gate.discordLogin} reason={gate.reason} intro="查看和发布社区反馈前，需确认你在官方 Discord 社区的账号。反馈内容经官方中转与 Discord 传输。" onReady={() => void enter()} />}
      {gate.status === 'failed' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-16 text-center">
          <p role="alert" className="text-sm leading-6 text-slate-600">{gate.message}</p>
          <div className="mt-4 flex justify-center gap-3">
            <button type="button" onClick={() => void enter()} className={INLINE_BUTTON_CLASS}>重试</button>
            {ACCOUNT_CODES.includes(gate.code) && <button type="button" onClick={switchAccount} className={INLINE_BUTTON_CLASS}>更换账号</button>}
          </div>
        </div>
      )}
      {listContext && (
        // 身份失效、重新确认期间只藏起来，确认完接着用
        <div className={layersShown ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 px-1 text-xs leading-[18px] text-slate-500">与官方 Discord 社区「Bug反馈与疑问咨询」同步</p>
              <button type="button" onClick={() => { setRevision((value) => value + 1); void refreshOverview(); }} aria-label="刷新" className={`${ICON_BUTTON_CLASS} -my-2 -mr-2`}><ArrowClockwise size={18} /></button>
            </div>
            <SegmentedControl<Scope> aria-label="反馈范围" value={scope} onChange={setScope} options={[
              { value: 'all', label: '全部' },
              { value: 'mine', label: <span className="relative">我的反馈{unread > 0 && <span aria-label={`${unread} 条新回复`} className="absolute -right-3 -top-0.5 h-2 w-2 rounded-full bg-red-600" />}</span> },
            ]} />
            {/* 换到「我的反馈」再回来，搜索词、翻到第几页都还在 */}
            {allOpened.current && <div className={scope === 'all' ? 'space-y-3' : 'hidden'}><AllFeedback ctx={listContext} revision={revision} /></div>}
            {scope === 'mine' && (
              <>
                <OwnFeedback ctx={listContext} revision={revision} />
                {blockedCount > 0 && <div className="flex items-center justify-between gap-3 px-1 text-xs text-slate-500"><span>已屏蔽 {blockedCount} 位用户</span><button type="button" onClick={() => open({ kind: 'blocked' })} className={INLINE_BUTTON_CLASS}>管理</button></div>}
                <div className="flex items-center justify-between gap-3 px-1 text-xs text-slate-500">
                  <span className="min-w-0 truncate">{identity!.kind === 'discord' ? 'Discord 登录' : '中转令牌'}{listContext.overview.name && `：${listContext.overview.name}`}</span>
                  {identity!.kind === 'discord' && <button type="button" onClick={switchAccount} className={INLINE_BUTTON_CLASS}>退出登录</button>}
                </div>
              </>
            )}
          </div>
          <div className="sully-side-bleed shrink-0 border-t border-slate-100 bg-white px-4 pt-3 short:pt-2 short-kb:hidden" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.75rem)' }}>
            {postProblem ? <p className="py-2 text-center text-xs text-slate-500">{postProblem}</p>
              : <button type="button" onClick={() => open({ kind: 'new' })} className={`${MODAL_PRIMARY_BUTTON_CLASS} short:min-h-[40px]`}>新建反馈</button>}
          </div>
        </div>
      )}
      {layers.map((layer, index) => (
        <div key={layer.key} role="region" aria-label="问题反馈" className={`sully-side-inset absolute inset-0 z-30 flex-col bg-slate-50 text-slate-800 ${index === layers.length - 1 && layersShown ? 'flex' : 'hidden'}`}>
          {renderPage(layer)}
        </div>
      ))}
      {confirmDialog}
    </div>
  );
};

export default FeedbackForum;
