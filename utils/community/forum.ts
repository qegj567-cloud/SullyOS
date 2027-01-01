// 问题反馈：官方 Discord 社区「Bug反馈与疑问咨询」论坛在应用里的那一侧。帖子只存在 Discord，中转现取现给，本机不存内容。
// 帖子、楼层、图片都由社区成员发布，经网络来，按不可信输入读；认不出的条目跳过，不连累整页。
import { CommunityError, canUseCommunityAccount, callRelay, communityErrorCode, fetchRelayBlob, isCredentialError, isRecord, logCommunityFailure, postJson, unreadable, type CommunityRequest } from './account';
import { packageHas } from '../iosPackage';
import { isBlocked, readBlockedUsers } from './blocked';
import type { FeedbackReplies } from './seen';

/** 带图和日志的提交要上传，慢网络上会比普通请求久。 */
const SEND_TIMEOUT_MS = 170_000;
/** 同一份提交还在处理时，隔这么久问一次结果，最多问这么久。 */
const RESULT_POLL_MS = 3_000;
const RESULT_WAIT_MS = 90_000;

/** 问题反馈能不能用：App Store 构建不带，自部署的站点不显示入口。 */
export const canUseFeedback = async (): Promise<boolean> => packageHas('communityFeedback') && await canUseCommunityAccount();

export interface FeedbackPost {
  id: string; title: string; tags: string[]; replies: number; createdAt: number; lastActivityAt: number; lastMessageId: string;
  locked: boolean; pinned: boolean;
  /** 只有搜到正文时才有。 */
  excerpt: string;
  url: string;
  /** 只在「我的反馈」里有：别人的帖子，自己点过「我也有相同问题」。 */
  followed: boolean;
  /** 楼主的 Discord 编号，后端没查到时是空串。只用来屏蔽。 */
  userId: string;
}
export interface FeedbackAttachment { id: string; name: string; size: number; width: number; height: number; image: boolean }
export interface FeedbackMessage {
  id: string;
  /** 真正的发布者，从应用发的也是本人而不是 webhook。只用来屏蔽。 */
  userId: string;
  author: { name: string; avatar: string | null; bot: boolean };
  /** 楼主。 */
  op: boolean;
  mine: boolean;
  /** 用「我也有相同问题」发的。 */
  same: boolean;
  content: string; createdAt: number; editedAt: number | null;
  reply: { id: string; userId: string; name: string; excerpt: string } | null;
  attachments: FeedbackAttachment[];
  mentions: Record<string, string>;
  editable: boolean; deletable: boolean;
}
export interface FeedbackOverview {
  name: string;
  canPost: boolean; canReply: boolean; canAttach: boolean;
  tags: string[];
  forumUrl: string;
  today: { used: number; limit: number };
  limits: { title: number; content: number; images: number; imageBytes: number; logBytes: number };
}

// ---- 读取 ----

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown, fallback = 0): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item) : []);
const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);
/** 会放进链接里，只收 https。 */
const link = (value: unknown): string => (/^https:\/\//.test(text(value)) ? text(value) : '');
const isId = (value: unknown): value is string => typeof value === 'string' && /^\d{1,20}$/.test(value);
const userIdOf = (value: unknown): string => (isId(value) ? value : '');

function parsePost(raw: Record<string, unknown>): FeedbackPost[] {
  if (!isId(raw.id)) return [];
  return [{
    id: raw.id, title: text(raw.title) || '无标题', tags: strings(raw.tags), replies: count(raw.replies),
    createdAt: count(raw.createdAt), lastActivityAt: count(raw.lastActivityAt), lastMessageId: isId(raw.lastMessageId) ? raw.lastMessageId : raw.id,
    locked: raw.locked === true, pinned: raw.pinned === true, excerpt: text(raw.excerpt), url: link(raw.url), followed: raw.followed === true, userId: userIdOf(raw.userId),
  }];
}

function parseMessage(raw: Record<string, unknown>): FeedbackMessage[] {
  const { id, author, reply, mentions } = raw;
  if (!isId(id)) return [];
  const by = isRecord(author) ? author : {};
  return [{
    id, userId: userIdOf(raw.userId), author: { name: text(by.name) || '未知用户', avatar: text(by.avatar) || null, bot: by.bot === true },
    op: raw.op === true, mine: raw.mine === true, same: raw.same === true, content: text(raw.content), createdAt: count(raw.createdAt), editedAt: count(raw.editedAt) || null,
    reply: isRecord(reply) ? { id: text(reply.id), userId: userIdOf(reply.userId), name: text(reply.name), excerpt: text(reply.excerpt) } : null,
    attachments: records(raw.attachments).filter((item) => isId(item.id)).map((item) => ({
      id: item.id as string, name: text(item.name) || '附件', size: count(item.size), width: count(item.width), height: count(item.height), image: item.image === true,
    })),
    mentions: isRecord(mentions) ? Object.fromEntries(Object.entries(mentions).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {},
    editable: raw.editable === true, deletable: raw.deletable === true,
  }];
}

const api = (credential: string, action: string, query: Record<string, string | number | undefined> = {}, init?: CommunityRequest) => {
  const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === '' ? [] : [[key, String(value)]]))).toString();
  return callRelay(credential, `_community/${action}${search && `?${search}`}`, init);
};
const postsOf = (body: Record<string, unknown>, action: string): FeedbackPost[] => {
  if (!Array.isArray(body.posts)) throw unreadable(action);
  return records(body.posts).flatMap(parsePost);
};
const messageOf = (body: Record<string, unknown>, action: string): FeedbackMessage => {
  const [message] = isRecord(body.message) ? parseMessage(body.message) : [];
  if (!message) throw unreadable(action);
  return message;
};

export async function fetchFeedbackOverview(credential: string, signal?: AbortSignal): Promise<FeedbackOverview> {
  const body = await api(credential, 'overview', {}, { signal });
  if (body.v !== 1 || !isRecord(body.limits) || !isRecord(body.today)) throw unreadable('overview');
  const { limits, today } = body;
  return {
    name: isRecord(body.user) ? text(body.user.name) : '',
    canPost: body.canPost === true, canReply: body.canReply === true, canAttach: body.canAttach === true,
    tags: strings(body.tags), forumUrl: isRecord(body.forum) ? link(body.forum.url) : '',
    today: { used: count(today.used), limit: count(today.limit, 5) },
    limits: { title: count(limits.title, 100), content: count(limits.content, 1800), images: count(limits.images, 4), imageBytes: count(limits.imageBytes, 5 * 1024 * 1024), logBytes: count(limits.logBytes, 1024 * 1024) },
  };
}

export async function fetchFeedbackPosts(credential: string, query: { q: string; tag: string; offset?: number }, signal: AbortSignal): Promise<{ posts: FeedbackPost[]; next: number | null }> {
  const body = await api(credential, 'posts', query, { signal });
  return { posts: postsOf(body, 'posts'), next: typeof body.next === 'number' ? body.next : null };
}
export const fetchSimilarFeedback = async (credential: string, title: string, signal: AbortSignal): Promise<FeedbackPost[]> =>
  // 查重是顺带的，查不到不影响填写
  postsOf(await api(credential, 'similar', { title }, { signal, quiet: true }), 'similar');
export const fetchOwnFeedback = async (credential: string, signal: AbortSignal): Promise<FeedbackPost[]> => postsOf(await api(credential, 'mine', {}, { signal }), 'mine');

export async function fetchFeedbackPost(credential: string, id: string, after: string, signal: AbortSignal): Promise<{ post: FeedbackPost; messages: FeedbackMessage[]; next: string | null }> {
  const body = await api(credential, 'post', { id, after }, { signal });
  const [post] = isRecord(body.post) ? parsePost(body.post) : [];
  if (!post || !Array.isArray(body.messages)) throw unreadable('post');
  return { post, messages: records(body.messages).flatMap(parseMessage), next: isId(body.next) ? body.next : null };
}

export const feedbackAvatarPath = (key: string): string => `_community/avatar?${new URLSearchParams({ key })}`;
export const feedbackMediaPath = (post: string, message: string, attachment: string): string => `_community/media?${new URLSearchParams({ post, message, attachment })}`;
export const fetchFeedbackImage = fetchRelayBlob;

/** 启动时查自己的帖子有没有新回复。用户不在等，失败只记一行。后端按人给条数，屏蔽了的在这里减去：名单不发出去。 */
export async function checkFeedbackReplies(credential: string, seen: Record<string, string>): Promise<FeedbackReplies[]> {
  const body = await api(credential, 'check', {}, { ...postJson({ seen }), quiet: true });
  const blocked = readBlockedUsers();
  return records(body.posts).flatMap((raw) => {
    if (!isId(raw.id) || !isId(raw.lastMessageId)) return [];
    const replies = isRecord(raw.replies) && !isBlocked(blocked, userIdOf(raw.userId)) ? Object.entries(raw.replies) : [];
    const fresh = replies.reduce((sum, [userId, number]) => (isBlocked(blocked, userId) ? sum : sum + Math.floor(count(number))), 0);
    return [{ id: raw.id, title: text(raw.title), count: fresh, lastMessageId: raw.lastMessageId }];
  });
}

// ---- 发送 ----

/**
 * 每份填写内容一个提交编号：内容不变时重试沿用，后端认得出是同一份，不会发出两条；改了内容就换。
 * parts 逐项按引用比较，图片用同一个 Blob 就算没变。
 */
export function createRequestIds() {
  let last: { parts: readonly unknown[]; id: string } | null = null;
  return (parts: readonly unknown[]): string => {
    if (!last || last.parts.length !== parts.length || parts.some((part, index) => part !== last!.parts[index])) {
      last = { parts: [...parts], id: [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('') };
    }
    return last.id;
  };
}

/** 说不清发没发出去：请求可能已经到了 Discord，只是没等到结果。设备离线时请求根本没出门，不算。 */
export const maybeSent = (error: unknown): boolean => {
  const code = communityErrorCode(error);
  return ['unconfirmed', 'timeout', 'bad_response'].includes(code) || (code === 'network' && navigator.onLine);
};

/** 同编号的上一次提交还没处理完：只问结果，不再传一遍表单。说不清的、等太久的都按结果未知。 */
async function waitForResult(credential: string, action: string, requestId: string): Promise<Record<string, unknown>> {
  for (const deadline = Date.now() + RESULT_WAIT_MS; Date.now() < deadline;) {
    await new Promise((resolve) => { setTimeout(resolve, RESULT_POLL_MS); });
    try {
      const body = await api(credential, 'result', { requestId }, { quiet: true });
      if (body.status === 'done' && isRecord(body.result)) return body.result;
      if (body.status !== 'pending') break;
    } catch (error) {
      if (isCredentialError(error)) throw error;
      // 一次没问到不算失败，到时间为止接着问；原因已记日志
    }
  }
  const error = new CommunityError('unconfirmed', '未能确认发布结果。');
  logCommunityFailure(action, error);
  throw error;
}

async function send(credential: string, action: 'create' | 'reply', payload: { requestId: string }, images: readonly Blob[], log?: Blob): Promise<Record<string, unknown>> {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  images.forEach((image, index) => form.append('image', image, `image-${index + 1}.${image.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`));
  if (log) form.append('log', log, 'sully-logs.json');
  try {
    return await api(credential, action, {}, { method: 'POST', body: form, timeoutMs: SEND_TIMEOUT_MS });
  } catch (error) {
    if (communityErrorCode(error) !== 'busy') throw error;
    return waitForResult(credential, action, payload.requestId);
  }
}

export async function createFeedback(credential: string, draft: { requestId: string; title: string; content: string }, images: readonly Blob[], log?: Blob): Promise<FeedbackPost> {
  const body = await send(credential, 'create', draft, images, log);
  const [post] = isRecord(body.post) ? parsePost(body.post) : [];
  if (!post) throw unreadable('create');
  return post;
}
export const replyFeedback = async (credential: string, draft: { requestId: string; post: string; content: string; same?: true }, images: readonly Blob[]): Promise<FeedbackMessage> =>
  messageOf(await send(credential, 'reply', draft, images), 'reply');
export const editFeedback = async (credential: string, draft: { post: string; message: string; content: string }): Promise<FeedbackMessage> =>
  messageOf(await api(credential, 'edit', {}, postJson(draft)), 'edit');
export const deleteFeedback = async (credential: string, target: { post: string; message: string }): Promise<void> => {
  await api(credential, 'delete', {}, postJson(target));
};
