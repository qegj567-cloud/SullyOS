// 应用管理里「写入记录」一块用到的纯函数：时间怎么显示、撤销时哪些部分收不回。设计见 docs/custom-apps.md「写入记录与撤销」。
import type { CustomAppWritePurpose, CustomAppWriteRecord, CustomAppWriteTarget } from './types';
import { WRITE_TARGET_RULES } from './writeTargets';

/**
 * 撤销确认里写明的「收不回的部分」，每个目标一句。撤销只删本机的数据，这里写的是已经流到别处的。
 * 开放一个新目标时在这里补一句；没登记的目标确认框里就不写这一句。
 */
const CHAT_UNDO_LOSS = '已随对话发送给模型、上传至云端，或被记忆整理提取的内容无法收回。';
export const WRITE_UNDO_LOSSES: Partial<Record<CustomAppWriteTarget, string>> = {
  'chat.text': CHAT_UNDO_LOSS,
  'chat.html': CHAT_UNDO_LOSS,
  'worldbook.entry': '挂载至角色后已随对话发送给模型、上传至云端的内容无法收回；你之后对此条目的修改也会一并删除。',
  'worldbook.character': '已随对话、主动消息、记忆整理发送给模型、上传至云端的内容无法收回；你之后对此条目的修改也会一并删除。',
  'memory.daily': '已随对话发送给模型、上传至云端，或被月度总结吸收的内容无法收回。',
  // 召回、消化、事件盒压缩都可能读到它：读进别的记忆里的部分在别的节点上，删这一个节点带不走
  'memory.palace': '已随对话发送给模型、上传至云端的内容无法收回；被记忆整理、消化或事件盒摘要吸收进其他记忆的部分也会保留。',
  // 存钱罐打开时按流水结算：当天首笔的奖励、前一天的结余存进心愿、当天的小报，删流水都不会退回（手动删一笔账也是这样）
  'bank.transaction': '如已打开过存钱罐，此笔账目带来的小店奖励、存入心愿的结余和当天小报均不会退回；已随生活记录摘要发送给模型、上传至云端的内容也无法收回。',
  'life.record': '已随生活记录摘要发送给模型、上传至云端的内容无法收回。',
  'calendar.anniversary': '已随对话发送给模型、上传至云端的内容无法收回；角色为此纪念日写过的留言卡片会保留在私聊中。',
  // 角色读到动态有三条路：私聊回复时捎带的通知、情绪评估时的随机浏览、用户点的刷新评论和接话，请求都已经发出去了。
  // 用户自己的评论在动态里面，删动态就一起没了；用户评论时写给角色的记忆卡是用户的操作产生的，不挂在这笔账上。
  'feed.post': '动态和评论中已随对话发送给模型、上传至云端，或被记忆整理提取的部分无法收回，已消耗的模型额度也不会退回；你在此动态下的评论会一并删除，你评论时角色收到的记忆卡会保留在私聊中。',
};

/**
 * 记录上「写到哪、以谁的名义」那一句，和确认框里同一句；身份用记录里存的当时那份，私聊之外的目标不分身份。
 * 早先的私聊记录没存身份，退回去找当前包里的同名入口；包更新后入口没了或换了目标，就说不准当时的身份，返回空串。
 */
export function describeWriteRecord(record: CustomAppWriteRecord, writePurposes: readonly CustomAppWritePurpose[], characterName: string): string {
  const rule = WRITE_TARGET_RULES[record.target];
  const needsAs = record.target === 'chat.text' || record.target === 'chat.html';
  const purpose = record.as !== undefined || !needsAs
    ? { id: record.purposeId, label: record.purposeLabel, target: record.target, trigger: record.trigger, as: record.as }
    : writePurposes.find((item) => item.id === record.purposeId && item.target === record.target);
  return purpose ? rule.describe(purpose, characterName) : '';
}

/**
 * 详情页显不显示「写入记录」：申请了 write，或者库里有它的记录。包更新后不再申请写入的，旧记录照样要看得到、撤得掉。
 * recordCount 是还没读出来或没读出来时为 undefined，这时只看申请没申请。
 */
export const showWriteLog = (declared: boolean, recordCount: number | undefined): boolean => declared || (recordCount ?? 0) > 0;

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** 今天 14:03 / 昨天 09:12 / 12月3日 14:03 / 2025年12月3日 14:03，按本机时间。 */
export function formatWriteTime(timestamp: number, now: number = Date.now()): string {
  const date = new Date(timestamp);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (dayKey(date) === dayKey(today)) return `今天 ${time}`;
  if (dayKey(date) === dayKey(yesterday)) return `昨天 ${time}`;
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === today.getFullYear() ? `${monthDay} ${time}` : `${date.getFullYear()}年${monthDay} ${time}`;
}
