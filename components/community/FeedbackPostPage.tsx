// 一个帖子：楼层、附件、回复框，以及修改自己内容的那一页。
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowClockwise, ArrowSquareOut, DotsThree, FileText, ImageSquare, PaperPlaneTilt, Robot } from '@phosphor-icons/react';
import { communityErrorCode, communityErrorText, isCredentialError } from '../../utils/community/account';
import {
  deleteFeedback, editFeedback, feedbackAvatarPath, feedbackMediaPath, fetchFeedbackPost, replyFeedback,
  type FeedbackMessage, type FeedbackPost,
} from '../../utils/community/forum';
import { isBlocked, useBlockedUsers } from '../../utils/community/blocked';
import { SAME_PROBLEM } from '../../utils/community/draft';
import { compareIds, forgetFeedback, markFeedbackSeen, readFeedbackSeen, useFeedbackSeen } from '../../utils/community/seen';
import { countCharacters } from '../../utils/community/upload';
import { formatBytes } from '../../utils/format';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';
import { useImageViewer } from '../os/ImageViewer';
import { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import { CALLOUT_DANGER_CLASS, CARD_CLASS, FIELD_CLASS, INLINE_BUTTON_CLASS } from '../os/fieldStyles';
import { COMMUNITY_BOTTOM_STYLE } from './CommunityIdentity';
import { CommunityAvatar, CommunityPhoto } from './CommunityImage';
import DiscordText from './DiscordText';
import { ReportDialog } from './FeedbackModeration';
import { FeedbackHeader, ICON_BUTTON_CLASS, SendFailure, Spinner, timeText, useLeaveGuard, useSend, type FeedbackContext, type FeedbackPage } from './feedbackPage';
import { useUploadImages } from './useUploadImages';

const Badge: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = 'bg-slate-100 text-slate-600' }) => <span className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${className}`}>{children}</span>;
const TEXT_BUTTON_CLASS = 'relative text-xs font-bold text-slate-500 before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[\'\'] disabled:opacity-50';

const MessageItem: React.FC<{
  ctx: FeedbackContext; post: FeedbackPost; message: FeedbackMessage;
  onJump: (id: string) => void; onEdit: () => void; onDelete: () => void; onReport: () => void; deleting: boolean;
}> = ({ ctx, post, message, onJump, onEdit, onDelete, onReport, deleting }) => {
  const { show, viewer } = useImageViewer();
  const blocked = useBlockedUsers();
  const photos = message.attachments.filter((item) => item.image);
  const files = message.attachments.filter((item) => !item.image);
  // 已经取到的图，点开时能一起翻看
  const loaded = useRef(new Map<string, string>());
  const open = (id: string) => {
    const ready = photos.filter((item) => loaded.current.has(item.id));
    show(ready.map((item) => ({ sources: [loaded.current.get(item.id)!], name: item.name })), ready.findIndex((item) => item.id === id));
  };
  // 留一行占位：楼层数对得上，从引用跳过来也有地方落
  if (isBlocked(blocked, message.userId)) return <p data-message={message.id} className="scroll-mt-3 border-t border-slate-100 py-4 text-xs text-slate-500 first:border-t-0">此内容来自已屏蔽的用户</p>;
  return (
    <article data-message={message.id} className="scroll-mt-3 border-t border-slate-100 py-4 first:border-t-0">
      <div className="flex items-center gap-2.5">
        <CommunityAvatar credential={ctx.credential} path={message.author.avatar && feedbackAvatarPath(message.author.avatar)} name={message.author.name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{message.author.name}</span>
            {message.op && <Badge className="bg-primary-light text-primary-text">楼主</Badge>}
            {message.author.bot && <Badge><Robot size={11} weight="fill" aria-hidden="true" />机器人</Badge>}
          </div>
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">{timeText(message.createdAt)}{message.editedAt ? '，已编辑' : ''}</p>
        </div>
        {!message.mine && <button type="button" onClick={onReport} aria-label={`举报或屏蔽 ${message.author.name}`} className={`${ICON_BUTTON_CLASS} -mr-2`}><DotsThree size={22} weight="bold" /></button>}
      </div>
      <div className="mt-2.5 space-y-2.5">
        {message.reply && (
          <button type="button" onClick={() => onJump(message.reply!.id)} className="flex w-full min-w-0 gap-1.5 border-l-[3px] border-slate-300 py-0.5 pl-2.5 text-left text-xs leading-5 text-slate-500">
            {isBlocked(blocked, message.reply.userId) ? '此内容来自已屏蔽的用户' : <><span className="max-w-[40%] shrink-0 truncate font-semibold text-slate-600">{message.reply.name}</span><span className="min-w-0 truncate">{message.reply.excerpt}</span></>}
          </button>
        )}
        {message.content && <DiscordText text={message.content} mentions={message.mentions} />}
        {photos.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {photos.map((item, index) => (
              <CommunityPhoto key={item.id} credential={ctx.credential} path={feedbackMediaPath(post.id, message.id, item.id)} label={`第 ${index + 1} 张图片`} width={item.width} height={item.height}
                onOpen={() => open(item.id)} onUrl={(url) => { if (url) loaded.current.set(item.id, url); else loaded.current.delete(item.id); }} />
            ))}
          </div>
        )}
        {files.map((item) => (
          <a key={item.id} href={post.url || undefined} target="_blank" rel="noopener noreferrer" className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <FileText size={20} className="shrink-0 text-slate-500" />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.name}</span><span className="text-[11px] text-slate-500">{[formatBytes(item.size), '在 Discord 中打开'].filter(Boolean).join('，')}</span></span>
            <ArrowSquareOut size={15} className="shrink-0 text-slate-400" />
          </a>
        ))}
        {(message.editable || message.deletable) && (
          <div className="flex gap-5 pt-1">
            {message.editable && <button type="button" onClick={onEdit} className={TEXT_BUTTON_CLASS}>修改</button>}
            {message.deletable && <button type="button" onClick={onDelete} disabled={deleting} className={TEXT_BUTTON_CLASS}>{deleting ? '正在删除…' : '删除'}</button>}
          </div>
        )}
      </div>
      {viewer}
    </article>
  );
};

const ReplyBox: React.FC<{ ctx: FeedbackContext; post: FeedbackPost; onSent: (message: FeedbackMessage) => void; onView: () => void; /** 放在输入框上面。 */ children?: React.ReactNode }> = ({ ctx, post, onSent, onView, children }) => {
  const [text, setText] = useState('');
  const send = useSend('reply', ctx);
  const { limits, canAttach } = ctx.overview;
  const { images, field, error, reading, open, clear } = useUploadImages({ label: '图片', max: limits.images, maxBytes: limits.imageBytes, size: 'h-16 w-16', onEdit: send.reset });
  const input = useRef<HTMLTextAreaElement>(null);
  useLeaveGuard(ctx, send, !!text.trim() || images.length > 0);
  // 跟着内容长高，最多约五行
  useLayoutEffect(() => {
    const element = input.current!;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  }, [text]);
  const length = countCharacters(text);
  const tooLong = length > limits.content;
  const ready = (length > 0 || images.length > 0) && !tooLong && !reading && !send.sending;
  const submit = () => {
    if (!ready) return;
    const content = text.trim();
    const blobs = images.map((image) => image.blob);
    void send.start([post.id, content, ...blobs], (requestId) => replyFeedback(ctx.credential, { requestId, post: post.id, content }, blobs), (message) => {
      setText('');
      clear();
      onSent(message);
    });
  };
  const failed = send.state.phase === 'failed';
  return (
    <div className="sully-side-bleed shrink-0 border-t border-slate-100 bg-white px-4 pt-2.5 short:pt-1.5" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 0.625rem)' }}>
      {children}
      {send.state.phase === 'failed' && <div className="mb-2.5"><SendFailure error={send.state.error} onRetry={submit} onView={onView} /></div>}
      <div className={images.length || error ? 'mb-2.5 pt-2' : ''}>{field(send.sending, false)}</div>
      {length > limits.content - 200 && <p className={`mb-1 text-right text-xs tabular-nums ${tooLong ? 'font-bold text-red-600' : 'text-slate-500'}`}>{length} / {limits.content}</p>}
      <div className="flex items-end gap-1">
        {canAttach && <button type="button" onClick={open} disabled={send.sending || reading || images.length >= limits.images} aria-label="添加图片" className={`${ICON_BUTTON_CLASS} -ml-2 mb-0.5`}><ImageSquare size={22} /></button>}
        <textarea ref={input} value={text} onChange={(event) => { send.reset(); setText(event.target.value); }} disabled={send.sending} rows={1} aria-label="回复" aria-invalid={tooLong || undefined} placeholder="回复将同步至 Discord" className={`${FIELD_CLASS} resize-none`} />
        {!failed && <button type="button" onClick={submit} disabled={!ready} aria-label={send.sending ? '正在发送' : '发送回复'} className="mb-0.5 ml-1 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-fill text-on-primary disabled:opacity-40">{send.sending ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <PaperPlaneTilt size={18} weight="fill" />}</button>}
      </div>
    </div>
  );
};

export const FeedbackPostPage: React.FC<{ ctx: FeedbackContext; postId: string }> = ({ ctx, postId }) => {
  const [post, setPost] = useState<FeedbackPost | null>(null);
  const [messages, setMessages] = useState<FeedbackMessage[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState('');
  const [actionError, setActionError] = useState('');
  const [reporting, setReporting] = useState<FeedbackMessage | null>(null);
  const hidden = isBlocked(useBlockedUsers(), post?.userId ?? '');
  const controller = useRef<AbortController | null>(null);
  /** 有没有读取还在路上；发送、修改、删除成功时按那一刻的情况决定，不用渲染时的旧值。 */
  const reading = useRef(false);
  const shown = useRef({ messages, next });
  shown.current = { messages, next };
  const scroller = useRef<HTMLDivElement>(null);
  // 带着没看的回复进来：全部读完，再停到第一条没看过的
  const [unseen] = useState(() => { const own = readFeedbackSeen().posts[postId]; return own?.unread ? own.seen : ''; });
  /** 加载完要滚到哪：第一条没看过的、某一楼，或者末尾。 */
  const target = useRef<'unseen' | 'end' | null>(unseen ? 'unseen' : null);

  const jump = (id: string) => scroller.current?.querySelector(`[data-message="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const load = async (after: string, all: boolean) => {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    reading.current = true;
    setLoading(true);
    setError('');
    try {
      let cursor: string | null = after;
      let list = after ? shown.current.messages : [];
      let latest: FeedbackPost;
      do {
        const page = await fetchFeedbackPost(ctx.credential, postId, cursor, own.signal);
        latest = page.post;
        const known = new Set(list.map((message) => message.id));
        list = [...list, ...page.messages.filter((message) => !known.has(message.id))];
        // 翻页位置没有前进就停，免得一直转
        cursor = page.next === cursor ? null : page.next;
      } while (all && cursor);
      if (own.signal.aborted) return;
      setPost(latest);
      setMessages(list);
      setNext(cursor);
      if (!cursor && list.length) markFeedbackSeen(postId, list[list.length - 1].id);
    } catch (caught) {
      if (own.signal.aborted) return;
      if (isCredentialError(caught)) ctx.onCredentialLost(caught);
      if (communityErrorCode(caught) === 'not_found') forgetFeedback(postId);
      setError(communityErrorText(caught));
    } finally {
      if (!own.signal.aborted) { reading.current = false; setLoading(false); }
    }
  };
  useEffect(() => {
    void load('', !!unseen);
    return () => controller.current?.abort();
  }, [postId, ctx.credential]); // eslint-disable-line react-hooks/exhaustive-deps
  useOnlineRetry(!!error, () => void load('', !!unseen));
  useLayoutEffect(() => {
    const goal = target.current;
    if (!goal || !messages.length) return;
    target.current = null;
    const id = goal === 'end' ? messages[messages.length - 1].id : messages.find((message) => compareIds(message.id, unseen) > 0)?.id;
    if (id) scroller.current?.querySelector(`[data-message="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start' });
  }, [messages, unseen]);

  /** 发送、修改、删除成功后更新界面。正在读的那次可能带着改之前的内容，作废重读。 */
  const settle = (change: (list: FeedbackMessage[]) => FeedbackMessage[]) => {
    setMessages(change);
    if (reading.current) void load('', true);
  };
  const replace = (message: FeedbackMessage) => settle((list) => list.map((item) => (item.id === message.id ? message : item)));
  const remove = async (message: FeedbackMessage) => {
    if (!await ctx.requestConfirm({ title: '删除此回复？', message: 'Discord 中的回复将一并删除，无法恢复。', confirmText: '删除' })) return;
    setDeleting(message.id);
    setActionError('');
    try {
      await deleteFeedback(ctx.credential, { post: postId, message: message.id });
    } catch (caught) {
      if (isCredentialError(caught)) ctx.onCredentialLost(caught);
      // 已经在 Discord 里删掉的，结果就是想要的
      if (communityErrorCode(caught) !== 'not_found') { setActionError(`删除失败：${communityErrorText(caught)}`); return; }
    } finally {
      setDeleting('');
    }
    if (message.same) forgetFeedback(postId); // 不再关注
    settle((list) => list.filter((item) => item.id !== message.id));
  };
  const sent = (message: FeedbackMessage) => {
    target.current = 'end';
    // 后面还有没加载的楼层时，从服务端重新读到末尾，中间不留空
    if (shown.current.next !== null) { void load(shown.current.next, true); return; }
    settle((list) => (list.some((item) => item.id === message.id) ? list : [...list, message]));
    markFeedbackSeen(postId, message.id);
  };
  const tracked = !!useFeedbackSeen().posts[postId];
  const own = messages[0]?.id === postId && messages[0].mine;
  const seeEnd = () => { target.current = 'end'; void load('', true); };
  const notice = post?.locked ? '此帖已锁定，无法回复。' : !ctx.overview.canReply ? '当前身份仅可查看，暂不能回复。' : '';
  return (
    <>
      <FeedbackHeader title="反馈详情" onBack={() => ctx.back()}>
        <button type="button" onClick={() => void load('', next === null)} disabled={loading} aria-label="刷新" className={ICON_BUTTON_CLASS}><ArrowClockwise size={20} className={loading && post ? 'animate-spin' : ''} /></button>
        {post?.url && <a href={post.url} target="_blank" rel="noopener noreferrer" aria-label="在 Discord 中打开" title="在 Discord 中打开" className={ICON_BUTTON_CLASS}><ArrowSquareOut size={20} /></a>}
      </FeedbackHeader>
      <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" style={post && !notice ? undefined : COMMUNITY_BOTTOM_STYLE}>
        {post && (
          <div className="px-1">
            <h2 className="select-text break-words text-lg font-bold leading-snug text-slate-800">{hidden ? '已屏蔽用户的反馈' : post.title}</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {post.tags.map((tag) => <span key={tag} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">{tag}</span>)}
              {post.locked && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600">已锁定</span>}
            </div>
          </div>
        )}
        {error && <div className={post ? '' : 'px-6 py-12 text-center'}><p role="alert" className={post ? CALLOUT_DANGER_CLASS : 'text-sm text-slate-600'}>{error}</p><button type="button" onClick={() => void load('', !!unseen)} disabled={loading} className={`${INLINE_BUTTON_CLASS} mt-3`}>重试</button></div>}
        {actionError && <p role="alert" className={CALLOUT_DANGER_CLASS}>{actionError}</p>}
        {!post && !error && <Spinner />}
        {post && messages.length > 0 && (
          <section className={CARD_CLASS}>
            {messages.map((message) => (
              <MessageItem key={message.id} ctx={ctx} post={post} message={message} onJump={jump} deleting={deleting === message.id}
                onEdit={() => ctx.open({ kind: 'edit', postId, message, onSaved: replace })} onDelete={() => void remove(message)} onReport={() => setReporting(message)} />
            ))}
          </section>
        )}
        {post && next !== null && <div className="text-center"><button type="button" onClick={() => void load(next, false)} disabled={loading} className={INLINE_BUTTON_CLASS}>{loading ? '正在加载…' : '加载更多回复'}</button></div>}
        {notice && <p className="px-1 text-center text-xs text-slate-500">{notice}</p>}
      </div>
      {post && !notice && (
        <ReplyBox ctx={ctx} post={post} onView={seeEnd} onSent={sent}>
          {messages.length > 0 && !own && (
            <div className="mb-2.5 short-kb:hidden">
              {tracked || messages.some((message) => message.mine && message.same)
                ? <p className="text-center text-xs text-slate-500">已反馈相同问题，有新回复时会通知你</p>
                : <button type="button" onClick={() => ctx.open({ kind: 'same', postId, onSent: sent })} className={`${INLINE_BUTTON_CLASS} w-full`}>{SAME_PROBLEM}</button>}
            </div>
          )}
        </ReplyBox>
      )}
      {post && reporting && <ReportDialog ctx={ctx} post={post} message={reporting} onClose={() => setReporting(null)} />}
    </>
  );
};

/** 修改自己从应用发的内容。 */
export const FeedbackEditPage: React.FC<{ ctx: FeedbackContext; page: Extract<FeedbackPage, { kind: 'edit' }> }> = ({ ctx, page }) => {
  const [text, setText] = useState(page.message.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const length = countCharacters(text);
  const max = ctx.overview.limits.content;
  const changed = text.trim() !== page.message.content.trim();
  useLeaveGuard(ctx, { busy, sending: saving }, changed);
  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      const message = await editFeedback(ctx.credential, { post: page.postId, message: page.message.id, content: text.trim() });
      page.onSaved(message);
      ctx.addToast('已修改', 'success');
      if (alive.current) ctx.back(true);
    } catch (caught) {
      if (!alive.current) { ctx.addToast(`修改失败：${communityErrorText(caught)}`, 'error'); return; }
      if (isCredentialError(caught)) ctx.onCredentialLost(caught);
      setError(communityErrorText(caught));
    } finally {
      busy.current = false;
      if (alive.current) setSaving(false);
    }
  };
  return (
    <>
      <FeedbackHeader title="修改内容" onBack={() => ctx.back()} />
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <textarea value={text} onChange={(event) => { setError(''); setText(event.target.value); }} disabled={saving} aria-label="内容" aria-invalid={length > max || undefined} className={`${FIELD_CLASS} min-h-0 flex-1 resize-none`} />
        <p className={`mt-1.5 shrink-0 text-right text-xs tabular-nums ${length > max ? 'font-bold text-red-600' : 'text-slate-500'}`}>{length} / {max}</p>
      </div>
      <div className="sully-side-bleed shrink-0 border-t border-slate-100 bg-white p-4 short:py-2 short-kb:hidden" style={COMMUNITY_BOTTOM_STYLE}>
        {error && <p role="alert" className={`${CALLOUT_DANGER_CLASS} mb-3`}>{error}</p>}
        <button type="button" onClick={() => void save()} disabled={saving || !changed || length === 0 || length > max} className={MODAL_PRIMARY_BUTTON_CLASS}>{saving ? '正在保存…' : '保存'}</button>
      </div>
    </>
  );
};
