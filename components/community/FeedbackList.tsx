// 反馈列表：全部（搜索、标签、翻页）和我的反馈。
import React, { useEffect, useRef, useState } from 'react';
import { CaretRight, ChatCircle, Lock, PushPin } from '@phosphor-icons/react';
import { communityErrorText, isCredentialError } from '../../utils/community/account';
import { fetchFeedbackPosts, fetchOwnFeedback, type FeedbackPost } from '../../utils/community/forum';
import { isBlocked, useBlockedUsers } from '../../utils/community/blocked';
import { syncOwnFeedback, useFeedbackSeen } from '../../utils/community/seen';
import { useOnlineRetry } from '../../hooks/useOnlineRetry';
import OverflowRow from '../os/OverflowRow';
import SearchField from '../os/SearchField';
import { CARD_CLASS, INLINE_BUTTON_CLASS, ROW_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import { Spinner, timeText, type FeedbackContext } from './feedbackPage';

const SEARCH_DELAY_MS = 300;

const TAG_CLASS = 'shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600';

/** 去掉已屏蔽用户的帖子。 */
export function useVisiblePosts(posts: readonly FeedbackPost[]): readonly FeedbackPost[] {
  const blocked = useBlockedUsers();
  return posts.filter((post) => !isBlocked(blocked, post.userId));
}

export const FeedbackRows: React.FC<{ posts: readonly FeedbackPost[]; onOpen: (post: FeedbackPost) => void }> = ({ posts, onOpen }) => {
  const seen = useFeedbackSeen().posts;
  return (
    <>
      {posts.map((post) => {
        const unread = seen[post.id]?.unread ?? 0;
        return (
          <button key={post.id} type="button" onClick={() => onOpen(post)} className={`${ROW_CLASS} py-3`}>
            <span className="min-w-0 flex-1">
              <span className={`${ROW_TITLE_CLASS} line-clamp-2 break-words`}>
                {post.pinned && <PushPin size={13} weight="fill" aria-label="已置顶" className="mr-1 inline text-slate-500" />}
                {post.locked && <Lock size={13} weight="fill" aria-label="已锁定" className="mr-1 inline text-slate-500" />}
                {post.title}
              </span>
              {post.excerpt && <span className="mt-1 line-clamp-2 break-words text-xs leading-[18px] text-slate-500">{post.excerpt}</span>}
              <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                {unread > 0 && <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 font-bold text-white">{unread} 条新回复</span>}
                {post.followed && <span className="shrink-0 rounded-full bg-primary-light px-2 py-0.5 font-semibold text-primary-text">相同问题</span>}
                {post.tags.map((tag) => <span key={tag} className={TAG_CLASS}>{tag}</span>)}
                <span className="inline-flex items-center gap-1 tabular-nums"><ChatCircle size={13} aria-hidden="true" /><span aria-label={`${post.replies} 条回复`}>{post.replies}</span></span>
                <span className="tabular-nums">{timeText(post.lastActivityAt)}</span>
              </span>
            </span>
            <CaretRight size={16} className="shrink-0 text-slate-400" />
          </button>
        );
      })}
    </>
  );
};

/** 一页页取，新的请求顶掉旧的；离开之后到的结果不写。 */
function usePosts(ctx: FeedbackContext, key: string, load: (offset: number | undefined, signal: AbortSignal) => Promise<{ posts: FeedbackPost[]; next: number | null }>, delay = 0) {
  const [state, setState] = useState<{ posts: FeedbackPost[]; next: number | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const run = async (offset?: number) => {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    setLoading(true);
    setError('');
    try {
      const page = await load(offset, own.signal);
      if (own.signal.aborted) return;
      // 翻页期间有人发了新帖，后一页会和前一页重一条
      setState((now) => (offset === undefined || !now ? page : { next: page.next, posts: [...now.posts, ...page.posts.filter((post) => !now.posts.some((old) => old.id === post.id))] }));
    } catch (caught) {
      if (own.signal.aborted) return;
      if (isCredentialError(caught)) ctx.onCredentialLost(caught);
      setError(communityErrorText(caught));
    } finally {
      if (!own.signal.aborted) setLoading(false);
    }
  };
  useEffect(() => {
    const timer = setTimeout(() => void run(), delay);
    return () => { clearTimeout(timer); controller.current?.abort(); };
  }, [key, ctx.credential]); // eslint-disable-line react-hooks/exhaustive-deps
  useOnlineRetry(!!error, () => void run());
  return { state, loading, error, reload: () => void run(), more: () => { if (!loading && state?.next != null) void run(state.next); } };
}

const ListBody: React.FC<{ list: ReturnType<typeof usePosts>; empty: React.ReactNode; onOpen: (post: FeedbackPost) => void }> = ({ list, empty, onOpen }) => {
  const { state, loading, error } = list;
  const posts = useVisiblePosts(state?.posts ?? []);
  if (!state) return error
    ? <div className="px-6 py-12 text-center"><p role="alert" className="text-sm text-slate-600">{error}</p><button type="button" onClick={list.reload} className={`${INLINE_BUTTON_CLASS} mt-4`}>重试</button></div>
    : <Spinner />;
  return (
    <>
      <section aria-busy={loading} className={`${CARD_CLASS} ${loading ? 'opacity-60' : ''}`}>
        {posts.length ? <FeedbackRows posts={posts} onOpen={onOpen} /> : <div className="py-8 text-center text-sm text-slate-500">{empty}</div>}
      </section>
      {error && <p role="alert" className="text-center text-xs font-bold text-red-600">{error}</p>}
      {(state.next !== null || error) && <div className="text-center"><button type="button" onClick={error ? list.reload : list.more} disabled={loading} className={INLINE_BUTTON_CLASS}>{loading ? '正在加载…' : error ? '重试' : '加载更多'}</button></div>}
    </>
  );
};

export const OwnFeedback: React.FC<{ ctx: FeedbackContext; revision: number }> = ({ ctx, revision }) => {
  const list = usePosts(ctx, String(revision), async (_offset, signal) => {
    const posts = await fetchOwnFeedback(ctx.credential, signal);
    signal.throwIfAborted();
    syncOwnFeedback(posts);
    return { posts, next: null };
  });
  return <ListBody list={list} empty="暂无通过应用发布的反馈" onOpen={(post) => ctx.open({ kind: 'post', postId: post.id })} />;
};

export const AllFeedback: React.FC<{ ctx: FeedbackContext; revision: number }> = ({ ctx, revision }) => {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const query = q.trim();
  const list = usePosts(ctx, JSON.stringify([query, tag, revision]), (offset, signal) => fetchFeedbackPosts(ctx.credential, { q: query, tag, offset }, signal), query ? SEARCH_DELAY_MS : 0);
  const chip = (label: string, value: string) => (
    <button key={value} type="button" aria-pressed={tag === value} onClick={() => setTag(value)} className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-bold ${tag === value ? 'bg-primary-light text-primary-text' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>{label}</button>
  );
  return (
    <>
      <SearchField value={q} onChange={setQ} aria-label="搜索反馈" placeholder="搜索反馈" dismissOutside className="block" />
      {ctx.overview.tags.length > 0 && <OverflowRow className="no-scrollbar flex gap-2 overflow-x-auto p-px">{[chip('全部标签', ''), ...ctx.overview.tags.map((name) => chip(name, name))]}</OverflowRow>}
      <ListBody list={list} onOpen={(post) => ctx.open({ kind: 'post', postId: post.id })} empty={query || tag ? (
        <>未找到匹配的反馈{tag && <div><button type="button" onClick={() => setTag('')} className={`${INLINE_BUTTON_CLASS} mt-3`}>显示全部标签</button></div>}</>
      ) : '暂无反馈'} />
    </>
  );
};
