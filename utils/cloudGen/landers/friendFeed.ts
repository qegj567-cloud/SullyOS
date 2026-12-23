/**
 * 哔哔「刷新动态」「刷新评论」「评论接话」的代跑落地。
 *
 * 解析和发布用的是本机那一份（landFriendRefresh / landFriendReply），一轮只发布一次由哔哔自己的 requestId 对账保证。
 * 这里多做三件事：等结果期间现场变了就丢弃（哔哔停用、角色删除、这一轮已被别的刷新顶掉、要接的评论已有结论）；
 * 占用标记过了 10 分钟但没被别人拿走的，续上再发布；有了结论就还回占用标记和浏览任务，页面关着也不会一直占着。
 */

import { AppID } from '../../../types';
import { DB } from '../../db';
import { isAppDisabled } from '../../disabledApps';
import { mutateFriendFeed, readFriendFeed, type FriendFeedState } from '../../friendFeed';
import { landFriendRefresh, releaseFriendRefresh } from '../../friendFeedRefresh';
import { landFriendReply, settleFriendReply } from '../../friendFeedReplies';
import { getCloudGenJobById, updateCloudGenJob } from '../registry';
import { claimCloudGenSave, type CloudGenRunContext } from '../run';
import type { CloudGenJobRecord, CloudGenLander, CloudGenResponse } from '../types';

const HEADER = '[cloud-gen:friend-feed]';

/** 随登记表存着的上下文。只放编号，不放正文。 */
export interface FriendFeedCloudContext extends CloudGenRunContext {
  kind: 'refresh' | 'comments' | 'reply';
  /** 这一轮在哔哔里的 requestId。 */
  taskId: string;
  /** 刷新占用标记的编号（刷新动态、刷新评论）。 */
  leaseId?: string;
  /** 接话任务的编号（评论接话）。 */
  jobId?: string;
  /** 只对着一条动态的那两种。 */
  postId?: string;
  /** 落地后补上：给用户看的结果（刷新），新增几条评论（接话）。 */
  message?: string;
  commentCount?: number;
}

/** 续到够发布这一次用；发布完就会还回去。 */
const LEASE_RENEW_MS = 60_000;

const readContext = (record: CloudGenJobRecord): FriendFeedCloudContext | null => {
  const c = record.context as Partial<FriendFeedCloudContext> | null;
  if (!c || typeof c.taskId !== 'string') return null;
  return (c.kind === 'reply' ? c.jobId : (c.kind === 'refresh' || c.kind === 'comments') && c.leaseId) ? c as FriendFeedCloudContext : null;
};

const release = (charId: string, context: FriendFeedCloudContext, failed: boolean): Promise<void> => context.kind === 'reply'
  ? settleFriendReply(charId, context.jobId!, context.taskId, failed)
  : releaseFriendRefresh(charId, context.taskId, context.leaseId!);

/** 上一次已经发布，只是没来得及记下就被杀了：按发布出来的内容补回结果，否则会报成失败、引得用户再生成一次。 */
const alreadyPublished = (feed: FriendFeedState, { kind, taskId }: FriendFeedCloudContext): Pick<FriendFeedCloudContext, 'message' | 'commentCount'> | null => {
  const own = `emotion-${taskId}`;
  const comments = feed.posts.flatMap((p) => p.comments).filter((c) => c.id.startsWith(own)).length;
  if (kind === 'reply') return comments ? { commentCount: comments } : null;
  return comments ? { message: '新评论已送达' } : feed.posts.some((p) => p.id.startsWith(own)) ? { message: '新动态已送达' } : null;
};

/** 这份结果还要不要。 */
const stillWanted = async (charId: string, feed: FriendFeedState, context: FriendFeedCloudContext): Promise<boolean> => {
  if (isAppDisabled(AppID.FriendFeed) || !await DB.getCharacter(charId)) return false;
  if (context.kind !== 'reply') return feed.refreshLease?.id === context.leaseId;
  const job = feed.replyJobs?.find((j) => j.id === context.jobId);
  return !!job && !job.done && job.lease?.id === context.taskId;
};

const publish = async (response: CloudGenResponse, charId: string, context: FriendFeedCloudContext, beforeSave: () => unknown): Promise<Pick<FriendFeedCloudContext, 'message' | 'commentCount'>> =>
  context.kind === 'reply'
    ? { commentCount: await landFriendReply(response, charId, context.taskId, beforeSave) }
    : {
      message: await landFriendRefresh(response, charId, context.taskId, context.kind, async () => {
        beforeSave();
        await mutateFriendFeed((feed) => {
          if (feed.refreshLease?.id === context.leaseId) feed.refreshLease!.until = Math.max(feed.refreshLease!.until, Date.now() + LEASE_RENEW_MS);
        });
      }),
    };

/** 写库那一刻发现已经被停止。 */
class StoppedError extends Error {}

const land = async (response: CloudGenResponse, record: CloudGenJobRecord, context: FriendFeedCloudContext): ReturnType<CloudGenLander['land']> => {
  const current = getCloudGenJobById(record.jobId);
  const saved = current?.context as FriendFeedCloudContext | undefined;
  // 开着几个标签页时每页都会收到：前一页已经发布过的，不再当成「现场变了」
  if (saved?.message !== undefined || saved?.commentCount !== undefined) return 'landed';
  const feed = await readFriendFeed();
  let outcome = alreadyPublished(feed, context);
  if (!current || !outcome && !await stillWanted(record.charId, feed, context)) {
    await release(record.charId, context, true);
    return 'discarded';
  }
  try {
    outcome ??= await publish(response, record.charId, context, () => {
      if (!claimCloudGenSave(record)) throw new StoppedError();
    });
  } catch (error) {
    if (error instanceof StoppedError) {
      await release(record.charId, context, true);
      return 'discarded';
    }
    // 格式不对、不合规、写不进库：与本机一样当场算失败，用户可以重试
    console.warn(`${HEADER} 没能发布（job ${record.jobId}）`, error);
    return { failed: { code: error instanceof DOMException ? 'save-failed' : 'invalid-output', message: error instanceof Error ? error.message : '内容未发布，请重试' } };
  }
  updateCloudGenJob(record.jobId, { context: { ...context, saving: true, ...outcome } satisfies FriendFeedCloudContext });
  await release(record.charId, context, false)
    .catch((error) => console.warn(`${HEADER} 已发布，占用标记没能还回，等它过期`, error));
  return 'landed';
};

export const lander: CloudGenLander = {
  async land(response, record) {
    const context = record && readContext(record);
    if (!record || !context) return 'discarded';
    const run = () => land(response, record, context);
    return typeof navigator !== 'undefined' && navigator.locks?.request
      ? navigator.locks.request(`sully-friend-cloud-gen:${record.jobId}`, run)
      : run();
  },

  async onFailed(record) {
    const context = readContext(record);
    if (context) await release(record.charId, context, true);
  },

  // 页面重开后接回来的那一轮、停用哔哔时取消的，都没有发起它的那段代码来还回占用
  async onStopped(record) {
    const context = readContext(record);
    if (context) await release(record.charId, context, true);
  },

  open(_record, openApp) {
    openApp(AppID.FriendFeed);
  },
};
