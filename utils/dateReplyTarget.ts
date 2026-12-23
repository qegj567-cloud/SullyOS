/**
 * 见面回复的完成通知点开后要去的地方。叶子模块，Service Worker、页面和主动消息 Worker 都能引。
 *
 * 各平台点通知时只带得回「角色编号」那一格（和生活记录的提醒一样，见 utils/lifeReminderCore.ts），
 * 所以把「回到和谁的见面」写成带前缀的目标占用那一格，页面认出前缀就打开见面，其余照旧进私聊。
 */
import { CLOUD_GEN_RESULT_KIND } from './amsgCloudGenJob';

const DATE_REPLY_TARGET_PREFIX = 'app:date:';

export const dateReplyTarget = (charId: string): string => DATE_REPLY_TARGET_PREFIX + charId;

export const parseDateReplyTarget = (target: string): string | null =>
  target.startsWith(DATE_REPLY_TARGET_PREFIX) ? target.slice(DATE_REPLY_TARGET_PREFIX.length) || null : null;

/** 这条推送是见面回复的完成通知就给出去处，不是返回 null。 */
export const dateReplyTargetOf = (payload: { resultKind?: unknown; purpose?: unknown; charId?: unknown } | null | undefined): string | null =>
  payload?.resultKind === CLOUD_GEN_RESULT_KIND && payload.purpose === 'date' && typeof payload.charId === 'string' && payload.charId
    ? dateReplyTarget(payload.charId) : null;
