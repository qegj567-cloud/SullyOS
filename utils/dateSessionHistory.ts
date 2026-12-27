/**
 * 见面（DateApp）会话历史的窗口计算。
 * 纯函数，不碰 DB / React —— 调用方负责真正取数与设状态。
 */
import type { Message } from '../types';
import { sortMessagesChronologically } from './dateHistory';

/** 一轮见面回复是哪一轮：哪一场、回的哪句话、重掷时换掉哪条。 */
export interface DateTurnRef {
  encounterId: string;
  userMessageId: number;
  replacesMessageId?: number;
}

/**
 * 云端回复到了，它自己那一轮里还有没有它的位置。没有返回 null。
 *
 * 晚到时用户可能已经接着说了好几句，或另开了一场：回复放回原来那一轮，不因此丢掉。没有位置的只有：触发它的那句话
 * 或要换掉的旧回复不在了；这一轮已经有别的回复；重掷时用户已经接着旧回复往下说（换掉旧的，后面的话就对不上了）。
 *
 * `messages` 从触发它的用户消息读起，含别的来源。`before` 是交出这一轮之后出现的第一条消息的时间，回复要排在它前面。
 */
export const findDateReplySlot = (
  messages: Message[], turn: DateTurnRef, submittedAt: number,
): { userMessage: Message; before: number } | null => {
  const rows = sortMessagesChronologically(messages);
  const userMessage = rows.find((m) => m.id === turn.userMessageId);
  const at = rows.findIndex((m) => m.id === (turn.replacesMessageId ?? turn.userMessageId));
  if (!userMessage || at < 0) return null;
  const later = rows.slice(at + 1);
  const next = later.find((m) => m.metadata?.source === 'date' && m.metadata?.dateEncounterId === turn.encounterId);
  if (next && (turn.replacesMessageId !== undefined || next.role === 'assistant')) return null;
  return { userMessage, before: later.find((m) => m.timestamp >= submittedAt)?.timestamp ?? Infinity };
};

/**
 * 把历史裁到目标消息为止（含它）。
 *
 * 发送和重掷用的历史都是「全来源」的最近窗口（见面 + 聊天混在一起），目标是这一轮的 user 消息。
 * 它后面可能还有更新的聊天消息（重掷前聊过，或发送时等上一份回复的几分钟里来了主动消息），
 * 尾巴就不是目标那条了；而提示词构建固定砍掉最后一条（本意是砍掉待发的 user），会连锅端错。
 * 裁到目标为止即可让两边对齐。目标不在列表里时原样返回，不把历史裁没。
 */
export const trimHistoryThrough = <T extends { id: number }>(msgs: T[], targetId: number): T[] => {
  const index = msgs.findIndex((m) => m.id === targetId);
  return index === -1 ? msgs : msgs.slice(0, index + 1);
};

export interface NovelLoadMorePlan {
  /** 阅读模式下一步显示多少条。 */
  nextVisibleCount: number;
  /** 需要回库里重取时的新 limit；只需开窗则为 null。 */
  nextLoadLimit: number | null;
}

/**
 * 阅读模式点「加载更早」时该做什么。
 *
 * 会话只加载最近一窗见面消息，阅读模式在这一窗上开显示窗口。窗口铺满已加载的部分后
 * 必须回库里取更早的行，否则更早的见面记录在阅读模式里永远够不着。
 */
export const planNovelLoadMore = (input: {
  /** 当前已从库里加载的见面消息条数。 */
  loadedCount: number;
  /** 阅读模式当前显示条数。 */
  visibleCount: number;
  /** 每次多显示多少条。 */
  windowStep: number;
  /** 当前查询用的 limit。 */
  loadLimit: number;
  /** 回库重取时 limit 加多少。 */
  loadStep: number;
  /** 上次取数是否已经把库里的见面记录取完了。 */
  reachedDbEnd: boolean;
}): NovelLoadMorePlan => {
  const { loadedCount, visibleCount, windowStep, loadLimit, loadStep, reachedDbEnd } = input;

  // 本地还有没显示出来的，先开窗，不查库。
  if (visibleCount < loadedCount) {
    return {
      nextVisibleCount: Math.min(visibleCount + windowStep, loadedCount),
      nextLoadLimit: null,
    };
  }

  // 已加载的全显示完了：库里还有就再取一批，取完了就停在原地。
  if (reachedDbEnd) {
    return { nextVisibleCount: visibleCount, nextLoadLimit: null };
  }
  return {
    nextVisibleCount: visibleCount + windowStep,
    nextLoadLimit: loadLimit + loadStep,
  };
};
