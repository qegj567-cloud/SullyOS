// 启动后在后台查一次自己的反馈有没有新回复，由 components/community/FeedbackReplyNotice.tsx 调。
// 只对有记录的人（seen.ts）生效；没同意过使用前须知、没有身份、来源不对、构建不带这个功能时一个请求都不发。失败不打扰用户，下次启动再查。
import { resolveCommunityIdentity } from './account';
import { canUseFeedback, checkFeedbackReplies } from './forum';
import { applyFeedbackCheck, claimFeedbackSeen, FEEDBACK_INTRO_KEY, hasRead, readFeedbackSeen, type FeedbackReplies } from './seen';

/** 两次检查至少隔这么久，频繁重开应用不会反复查。 */
const CHECK_INTERVAL_MS = 30 * 60_000;

/** 返回比上次多了新回复的帖子；没查、没查到、失败都是空。 */
export async function checkFeedbackOnStartup(demo: boolean): Promise<FeedbackReplies[]> {
  const { checkedAt, posts: tracked } = readFeedbackSeen();
  const elapsed = Date.now() - checkedAt;
  // 系统时间往回调过时 elapsed 是负的，照常查
  if (demo || !Object.keys(tracked).length || (elapsed >= 0 && elapsed < CHECK_INTERVAL_MS)) return [];
  if (!hasRead(FEEDBACK_INTRO_KEY) || !await canUseFeedback()) return [];
  const identity = await resolveCommunityIdentity();
  if (!identity) return [];
  claimFeedbackSeen(identity.credential);
  const { posts } = readFeedbackSeen();
  if (!Object.keys(posts).length) return [];
  try {
    const seen = Object.fromEntries(Object.entries(posts).map(([id, post]) => [id, post.seen]));
    return applyFeedbackCheck(await checkFeedbackReplies(identity.credential, seen), Date.now());
  } catch {
    return []; // 原因已记日志
  }
}
