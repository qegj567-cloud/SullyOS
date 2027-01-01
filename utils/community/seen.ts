// 自己的反馈看到了哪里：每个帖子看到的最后一条消息、还没看的新回复数，以及上次检查时间。
//
// 没有这份记录就不做启动检查（replyCheck.ts）：从应用发过反馈，或打开过「我的反馈」并且有帖子，才会有。
// 它和登录凭证一样是设备状态：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除。换设备后打开一次「我的反馈」重新开始，已有的回复按看过处理。
// 只记编号和数目，不记标题和正文。记录属于写它时用的那张凭证，凭证换了就作废：可能是另一个人登录。
import { useSyncExternalStore } from 'react';

export const FEEDBACK_SEEN_KEY = 'sullyos_notice_feedback_seen_v1';
/** 同意过使用前须知、看过社区反馈规则。同样是设备状态。 */
export const FEEDBACK_INTRO_KEY = 'sullyos_notice_feedback_intro_v1';
export const FEEDBACK_RULES_KEY = 'sullyos_notice_feedback_rules_v1';
type ReadOnceKey = typeof FEEDBACK_INTRO_KEY | typeof FEEDBACK_RULES_KEY;
export const hasRead = (key: ReadOnceKey): boolean => { try { return localStorage.getItem(key) !== null; } catch { return false; /* 读不了就再显示一次 */ } };
export const markRead = (key: ReadOnceKey): void => {
  try { localStorage.setItem(key, '1'); } catch (error) { console.warn('[community] 没记下已读，下次会再显示', error); }
};
/** 应用内跳转用的入口名：打开使用帮助的「问题反馈」；resourceId 是帖子编号，不带就到「我的反馈」。 */
export const FEEDBACK_ENTRY_ID = 'feedback';
/** 和后端一次返回的「我的反馈」条数一致，超过时只留最新的。 */
const MAX_POSTS = 25;
/** 刚发的帖子要过一两分钟才搜得到，这段时间里名单没有它也留着。 */
const JUST_POSTED_MS = 10 * 60_000;

export interface FeedbackSeenPost { seen: string; unread: number }
export interface FeedbackSeen { owner: string; checkedAt: number; posts: Readonly<Record<string, FeedbackSeenPost>> }

/** Discord 编号有 17 到 20 位，转成 Number 会丢精度。编号不带前导零，先比位数再按字典序比就是数值大小。 */
export const compareIds = (a: string, b: string): number => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
/** 编号的高位是发送时间，从 2015 年起算的毫秒数。设备时间不准时按不是刚发的处理，下次打开「我的反馈」会补回来。 */
const justPosted = (id: string): boolean => Math.abs(Date.now() - (Number(BigInt(id) >> BigInt(22)) + 1_420_070_400_000)) < JUST_POSTED_MS;
const isId = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);

/** 凭证等同密码，只存一个认得出换没换的短摘要。 */
const ownerOf = (credential: string): string => {
  let hash = 0x811c9dc5;
  for (const letter of credential) hash = Math.imul(hash ^ letter.charCodeAt(0), 0x01000193);
  return (hash >>> 0).toString(16);
};

const EMPTY: FeedbackSeen = { owner: '', checkedAt: 0, posts: {} };
const listeners = new Set<() => void>();
let snapshot: FeedbackSeen | null = null;

function load(): FeedbackSeen {
  try {
    const raw = JSON.parse(localStorage.getItem(FEEDBACK_SEEN_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object' || !raw.posts || typeof raw.posts !== 'object') return EMPTY;
    const posts = Object.entries(raw.posts as Record<string, Partial<FeedbackSeenPost> | null>).flatMap(([id, post]) =>
      (isId(id) && isId(post?.seen) ? [[id, { seen: post.seen, unread: Number.isSafeInteger(post.unread) && post.unread! > 0 ? post.unread! : 0 }] as const] : []));
    return { owner: typeof raw.owner === 'string' ? raw.owner : '', checkedAt: Number.isFinite(raw.checkedAt) ? raw.checkedAt : 0, posts: Object.fromEntries(posts) };
  } catch (error) {
    console.warn('[community] 反馈的已读记录无法读取，按没有记录处理', error);
    return EMPTY;
  }
}

export const readFeedbackSeen = (): FeedbackSeen => snapshot ??= load();

function save(posts: Record<string, FeedbackSeenPost>, checkedAt = readFeedbackSeen().checkedAt) {
  const kept = Object.entries(posts).sort(([, a], [, b]) => compareIds(b.seen, a.seen)).slice(0, MAX_POSTS);
  snapshot = { owner: readFeedbackSeen().owner, checkedAt, posts: Object.fromEntries(kept) };
  try { localStorage.setItem(FEEDBACK_SEEN_KEY, JSON.stringify(snapshot)); } catch (error) {
    console.warn('[community] 反馈的已读记录没存下，只在这次打开期间有效', error);
  }
  listeners.forEach((listener) => listener());
}

/** 退出登录：这个人的帖子不再跟踪。 */
export function clearFeedbackSeen(): void {
  snapshot = EMPTY;
  localStorage.removeItem(FEEDBACK_SEEN_KEY);
  listeners.forEach((listener) => listener());
}

/** 开始用一张凭证之前调：和记录不是同一张就清空重来，上一个人的帖子和未读不留下。 */
export function claimFeedbackSeen(credential: string): void {
  const owner = ownerOf(credential);
  if (readFeedbackSeen().owner === owner) return;
  clearFeedbackSeen();
  snapshot = { ...EMPTY, owner };
}

/** 刚发出的反馈，或刚点过「我也有相同问题」的帖子：到自己这一条为止算看过。 */
export function trackOwnFeedback(postId: string, lastMessageId: string): void {
  save({ ...readFeedbackSeen().posts, [postId]: { seen: lastMessageId, unread: 0 } });
}

/**
 * 打开「我的反馈」：名单以后端为准，已经在记录里的保留进度，新出现的按看过处理。
 * 名单里没有的是被删掉了，除非刚发出来、还搜不到。看「看到哪一条」的时间：点「我也有相同问题」的帖子可能很旧，那时看到的是自己刚发的。
 */
export function syncOwnFeedback(mine: readonly { id: string; lastMessageId: string }[]): void {
  const { posts } = readFeedbackSeen();
  const next = Object.fromEntries(Object.entries(posts).filter(([, post]) => justPosted(post.seen)));
  for (const post of mine) next[post.id] = posts[post.id] ?? { seen: post.lastMessageId, unread: 0 };
  if (Object.keys(next).length || Object.keys(posts).length) save(next);
}

/** 帖子已经不在了。 */
export function forgetFeedback(postId: string): void {
  const { [postId]: gone, ...rest } = readFeedbackSeen().posts;
  if (gone) save(rest);
}

/** 读到了某个帖子的最新一页。不是自己的帖子不记。 */
export function markFeedbackSeen(postId: string, lastMessageId: string): void {
  const { posts } = readFeedbackSeen();
  const post = posts[postId];
  if (!post || (!post.unread && compareIds(lastMessageId, post.seen) <= 0)) return;
  save({ ...posts, [postId]: { seen: compareIds(lastMessageId, post.seen) > 0 ? lastMessageId : post.seen, unread: 0 } });
}

export interface FeedbackReplies { id: string; title: string; count: number; lastMessageId: string }

/**
 * 记下一次检查的结果，返回比上次多了新回复的帖子。
 * 后端只回有新消息的帖子，没回来的多半只是没有新回复，照常跟踪；但记着未读却没回来，说明那些回复或整个帖子已经删了，未读清掉。
 */
export function applyFeedbackCheck(results: readonly FeedbackReplies[], now: number): FeedbackReplies[] {
  const returned = new Set(results.map((result) => result.id));
  const next = Object.fromEntries(Object.entries(readFeedbackSeen().posts).map(([id, post]) => [id, returned.has(id) ? post : { ...post, unread: 0 }]));
  const fresh: FeedbackReplies[] = [];
  for (const result of results) {
    const post = next[result.id];
    // 请求还在路上时已经读到更新的了
    if (post && compareIds(result.lastMessageId, post.seen) <= 0) continue;
    if (post && result.count > 0) {
      if (result.count > post.unread) fresh.push(result);
      next[result.id] = { seen: post.seen, unread: result.count };
    } else next[result.id] = { seen: result.lastMessageId, unread: 0 }; // 只有自己发的，或在别的设备上发的帖子
  }
  save(next, now);
  return fresh;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useFeedbackSeen = (): FeedbackSeen => useSyncExternalStore(subscribe, readFeedbackSeen, readFeedbackSeen);
/** 还没看的新回复总数，给角标用。 */
export const useFeedbackUnread = (): number => Object.values(useFeedbackSeen().posts).reduce((sum, post) => sum + post.unread, 0);
