/**
 * 哔哔「刷新动态」「刷新评论」「评论接话」的代跑落地。
 *
 * 解析和发布用的是本机那一份（landFriendRefresh / landFriendReply），一轮只发布一次由哔哔自己的 requestId 对账保证。
 * 这里多做三件事：
 *   - 等结果期间现场变了就丢弃：哔哔停用、角色删除、要接的评论已删或已经接上话。
 *   - 有了结论就还回占用标记和浏览任务，页面关着也不会一直占着。判丢的只还占用标记（不能挡住别人），浏览任务留着：
 *     结果晚到时靠它认出是哪一轮、当时给模型看了什么。
 *   - 发布前把占用标记续上，它可能过了期，或判丢时已经还掉。此刻被别的刷新占着就抛错，结果留到下次再落。
 * 有没有被更新的一份取代不在这里判断：取代时登记已经收走，结果到不了这里。
 */

import { AppID } from '../../../types';
import { DB } from '../../db';
import { isAppDisabled } from '../../disabledApps';
import { mutateFriendFeed, readFriendFeed, type FriendFeedState } from '../../friendFeed';
import { landFriendRefresh, releaseFriendRefresh } from '../../friendFeedRefresh';
import { landFriendReply, settleFriendReply } from '../../friendFeedReplies';
import { openNoticeTarget } from '../../openNotice';
import { acceptsCloudGenResult, claimCloudGenSave, updateCloudGenJob } from '../registry';
import type { CloudGenJobRecord, CloudGenLander, CloudGenResponse } from '../types';

const HEADER = '[cloud-gen:friend-feed]';

/** 随登记表存着的上下文。只放编号，不放正文。 */
export interface FriendFeedCloudContext {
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

const release = (charId: string, context: FriendFeedCloudContext, { failed, keepTask = false }: { failed: boolean; keepTask?: boolean }): Promise<void> => context.kind === 'reply'
  ? settleFriendReply(charId, context.jobId!, context.taskId, failed, keepTask)
  : releaseFriendRefresh(charId, keepTask ? undefined : context.taskId, context.leaseId!);

/** 上一次已经发布，只是没来得及记下就被杀了：按发布出来的内容补回结果，否则会报成失败、引得用户再生成一次。 */
const alreadyPublished = (feed: FriendFeedState, { kind, taskId }: FriendFeedCloudContext): Pick<FriendFeedCloudContext, 'message' | 'commentCount'> | null => {
  const own = `emotion-${taskId}`;
  const comments = feed.posts.flatMap((p) => p.comments).filter((c) => c.id.startsWith(own)).length;
  if (kind === 'reply') return comments ? { commentCount: comments } : null;
  return comments ? { message: '新评论已送达' } : feed.posts.some((p) => p.id.startsWith(own)) ? { message: '新动态已送达' } : null;
};

/** 这份结果还要不要。接话任务记成失败的仍然要：判丢时记的就是失败。 */
const stillWanted = async (charId: string, feed: FriendFeedState, context: FriendFeedCloudContext): Promise<boolean> => {
  if (isAppDisabled(AppID.FriendFeed) || !await DB.getCharacter(charId)) return false;
  if (context.kind !== 'reply') return true;
  const job = feed.replyJobs?.find((j) => j.id === context.jobId);
  return !!job && (!job.done || job.failed === true);
};

/** 占用标记此刻在别人手里。 */
class OccupiedError extends Error {}
/** 写库那一刻发现已经被停止。 */
class StoppedError extends Error {}

/** 续上占用标记；接话任务判丢时记成了失败，重新打开。 */
const reclaim = (context: FriendFeedCloudContext): Promise<void> => mutateFriendFeed((feed) => {
  const now = Date.now();
  const take = (id: string, held?: { id: string; until: number }) => {
    if (held && held.id !== id && held.until > now) throw new OccupiedError('占用标记在别人手里，稍后再落地');
    return { id, until: Math.max(held?.id === id ? held.until : 0, now + LEASE_RENEW_MS) };
  };
  if (context.kind !== 'reply') { feed.refreshLease = take(context.leaseId!, feed.refreshLease); return; }
  const job = feed.replyJobs?.find((j) => j.id === context.jobId);
  if (!job) return; // 刚刚被删，落库时会认出来
  job.lease = take(context.taskId, job.lease);
  delete job.done;
  delete job.failed;
});

const publish = async (response: CloudGenResponse, charId: string, context: FriendFeedCloudContext, beforeSave: () => Promise<void>): Promise<Pick<FriendFeedCloudContext, 'message' | 'commentCount'>> =>
  context.kind === 'reply'
    ? { commentCount: await landFriendReply(response, charId, context.taskId, beforeSave) }
    : { message: await landFriendRefresh(response, charId, context.taskId, context.kind, beforeSave) };

export const lander: CloudGenLander = {
  async land(response, record) {
    const context = readContext(record);
    if (!context) return 'discarded';
    if (context.message !== undefined || context.commentCount !== undefined) return 'landed'; // 上次写完了，没来得及记结论
    const feed = await readFriendFeed();
    let outcome = alreadyPublished(feed, context);
    if (!outcome && !await stillWanted(record.charId, feed, context)) {
      await release(record.charId, context, { failed: true });
      return 'discarded';
    }
    try {
      outcome ??= await publish(response, record.charId, context, async () => {
        await reclaim(context); // 排在占住结果之前：被占着时这份还能停
        if (!claimCloudGenSave(record.jobId)) throw new StoppedError();
      });
    } catch (error) {
      if (error instanceof OccupiedError) throw error;
      // 判丢后晚到的这时已经重新占上，而失败收尾只调一次，所以在这里还
      await release(record.charId, context, { failed: true });
      if (error instanceof StoppedError) return 'discarded';
      // 格式不对、不合规、写不进库：与本机一样当场算失败，用户可以重试
      console.warn(`${HEADER} 没能发布（job ${record.jobId}）`, error);
      return { failed: { code: error instanceof DOMException ? 'save-failed' : 'invalid-output', message: error instanceof Error ? error.message : '内容未发布，请重试' } };
    }
    updateCloudGenJob(record.jobId, { context: { ...context, ...outcome } satisfies FriendFeedCloudContext });
    await release(record.charId, context, { failed: false })
      .catch((error) => console.warn(`${HEADER} 已发布，占用标记没能还回，等它过期`, error));
    return 'landed';
  },

  async onFailed(record) {
    const context = readContext(record);
    if (context) await release(record.charId, context, { failed: true, keepTask: acceptsCloudGenResult(record) });
  },

  // 页面重开后接回来的那一轮、停用哔哔时取消的，都没有发起它的那段代码来还回占用
  async onStopped(record) {
    const context = readContext(record);
    if (context) await release(record.charId, context, { failed: true });
  },

  open(record, openApp) {
    openNoticeTarget({ kind: 'friend-feed', charId: record.charId, postId: readContext(record)?.postId }, openApp);
  },
};
