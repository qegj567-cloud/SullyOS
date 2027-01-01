// 问题反馈各页共用的约定和小件：外框交给子页的东西、顶栏、发送一次的过程。
import React, { useEffect, useRef, useState } from 'react';
import { communityErrorCode, communityErrorText, isCredentialError } from '../../utils/community/account';
import { trackFeedbackSent, type FeedbackSendKind } from '../../utils/community/analytics';
import { createRequestIds, maybeSent, type FeedbackMessage, type FeedbackOverview } from '../../utils/community/forum';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import BackButton from '../os/BackButton';
import { CALLOUT_DANGER_CLASS } from '../os/fieldStyles';
import { COMMUNITY_BOTTOM_STYLE } from './CommunityIdentity';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';

/** 叠在列表上面的页。 */
export type FeedbackPage =
  | { kind: 'post'; postId: string }
  | { kind: 'mine' }
  | { kind: 'blocked' }
  | { kind: 'new' }
  | { kind: 'same'; postId: string; onSent: (message: FeedbackMessage) => void }
  | { kind: 'edit'; postId: string; message: FeedbackMessage; onSaved: (message: FeedbackMessage) => void };

/** 外框交给各页的东西。 */
export interface FeedbackContext {
  credential: string;
  overview: FeedbackOverview;
  requestConfirm(options: ConfirmRequestOptions): Promise<boolean>;
  addToast(message: string, type: 'success' | 'error' | 'info'): void;
  /** 凭证失效：换成身份确认页，各页的内容留着，确认完接着用。 */
  onCredentialLost(error: unknown): void;
  open(page: FeedbackPage): void;
  /** 登记「离开前要不要问」；返回 false 就留在这一页。 */
  setLeaveGuard(guard: (() => Promise<boolean>) | null): void;
  /** 返回上一页，先过离开前的询问；force 时不问。 */
  back(force?: boolean): void;
}

export const timeText = (time: number): string => {
  const date = new Date(time);
  return date.toLocaleString('zh-CN', { ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }), month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const ICON_BUTTON_CLASS = 'grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-600 active:bg-slate-100 disabled:opacity-50';

export const FeedbackHeader: React.FC<{ title: string; onBack: () => void; children?: React.ReactNode }> = ({ title, onBack, children }) => (
  <div className="sully-side-bleed z-10 shrink-0 border-b border-slate-100/60 bg-white/80 backdrop-blur-xl" style={{ paddingTop: 'var(--chrome-top)' }}>
    <div className="flex h-14 items-center gap-1 px-4 short:h-11 short-kb:hidden">
      <BackButton onClick={onBack} className="text-slate-600" />
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight text-slate-800">{title}</h1>
      {children}
    </div>
  </div>
);

/** 页面底部的发布区；打字时让出地方。 */
export const FeedbackFooter: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="sully-side-bleed shrink-0 border-t border-slate-100 bg-white p-4 short:py-2 short-kb:hidden" style={COMMUNITY_BOTTOM_STYLE}>{children}</div>;

export const Spinner: React.FC = () => <div role="status" aria-label="正在加载" className="flex justify-center py-10"><span className="h-7 w-7 animate-spin rounded-full border-[3px] border-slate-200 border-t-slate-400" /></div>;

// ---- 发送 ----

type SendState = { phase: 'idle' } | { phase: 'sending' } | { phase: 'failed'; error: unknown };

/**
 * 发布、回复共用：连点只发一次，内容不变的重试沿用同一个提交编号，不自动重发。
 * 离开之后才有结果的用提示条说，不写进已经换掉的页面。
 */
export function useSend(kind: FeedbackSendKind, ctx: FeedbackContext) {
  const [state, setState] = useState<SendState>({ phase: 'idle' });
  const requestIdFor = useRef(createRequestIds());
  const busy = useRef(false);
  const alive = useRef(true);
  const latest = useRef(ctx);
  latest.current = ctx;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const name = kind === 'reply' ? '回复' : '反馈';

  const start = async <T,>(parts: readonly unknown[], work: (requestId: string) => Promise<T>, onDone: (result: T) => void) => {
    if (busy.current) return;
    busy.current = true;
    setState({ phase: 'sending' });
    try {
      const result = await work(requestIdFor.current(parts));
      trackFeedbackSent(kind);
      requestIdFor.current = createRequestIds(); // 发过的编号不再用，同样的话可以再发一次
      latest.current.addToast(`${name}已发布`, 'success');
      if (alive.current) { setState({ phase: 'idle' }); onDone(result); }
    } catch (error) {
      trackFeedbackSent(kind, error);
      if (!communityErrorCode(error)) console.warn(`[community] 发布${name}失败`, error);
      if (!alive.current) { latest.current.addToast(`${name}发布出错：${communityErrorText(error)}`, 'error'); return; }
      setState({ phase: 'failed', error });
      if (isCredentialError(error)) latest.current.onCredentialLost(error);
    } finally {
      busy.current = false;
    }
  };
  return { state, sending: state.phase === 'sending', busy, start, /** 改了内容，上次的失败说明不再适用。 */ reset: () => { if (!busy.current) setState({ phase: 'idle' }); } };
}

/** 没发成的说明。可能已经发出去的先让用户看一眼，再决定要不要重试。 */
export const SendFailure: React.FC<{ error: unknown; hint?: string; onRetry: () => void; onView: () => void }> = ({ error, hint, onRetry, onView }) => {
  const unsure = maybeSent(error);
  return (
    <div>
      <p role="alert" className={CALLOUT_DANGER_CLASS}>{communityErrorText(error)}{unsure && `\n内容可能已发布，请查看后再决定是否重试。${hint ?? ''}`}</p>
      <div className="mt-3 flex gap-3">
        {unsure && <button type="button" onClick={onView} className={MODAL_SECONDARY_BUTTON_CLASS}>查看</button>}
        <button type="button" onClick={onRetry} className={MODAL_PRIMARY_BUTTON_CLASS}>重试</button>
      </div>
    </div>
  );
};

/** 有没发出的内容时，离开前先问。 */
export function useLeaveGuard(ctx: FeedbackContext, send: { busy: React.MutableRefObject<boolean>; sending: boolean }, unsaved: boolean) {
  useEffect(() => {
    ctx.setLeaveGuard(send.sending || unsaved ? async () => {
      if (!send.busy.current) return ctx.requestConfirm({ title: '放弃填写的内容？', message: '离开后不会保留。', confirmText: '放弃', variant: 'warning' });
      const yes = await ctx.requestConfirm({ title: '离开此页面？', message: '发布将继续进行，填写的内容不会保留。', confirmText: '离开', cancelText: '留在此页', variant: 'warning' });
      // 问的时候已经有结果的不再离开：失败的留下来看原因
      return yes && send.busy.current;
    } : null);
    return () => ctx.setLeaveGuard(null);
  }, [send.sending, unsaved]); // eslint-disable-line react-hooks/exhaustive-deps
}
