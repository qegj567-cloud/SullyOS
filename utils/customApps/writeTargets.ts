// 写入目标的规则：每个目标收什么内容、确认框上怎么写「写到哪、以谁的名义」。设计见 docs/custom-apps.md「写入」。
// 这里只有纯函数，宿主的判断（hostApi.ts）和确认框（CustomAppPromptLayer.tsx）共用；真正写库和撤销在 writes.ts。
//
// 加一个新目标：在 CUSTOM_APP_WRITE_TARGETS、WRITE_TARGET_RULES 和 writes.ts 的 WRITE_EXECUTORS 各加一项，撤销用到的新 kind 在 EFFECT_DELETERS 加删除函数。
import { HostApiError } from './protocol';
import type { CustomAppWritePurpose, CustomAppWriteTarget } from './types';
import { parseLedgerAmount } from '../bankLedger';
import { FRIEND_POST_TEXT_LIMIT } from '../friendFeedLimits';
import { getLocalDateKey, isRecordableLifeDate, parseLocalDateKey } from '../localDate';
import { sanitizeAppHtml } from './writeHtml';

// 零宽空格类、改变文字方向的字符、除换行和制表符以外的控制字符。不剥掉的话确认框里看到的和写进去的对不上。
// 零宽连接符和零宽非连接符（U+200D、U+200C）留着：组合表情和波斯语等文字靠它们拼字。
const INVISIBLE_CHARS = /[\u180e\u200b\u2060-\u2064\ufeff\p{Bidi_Control}]|(?![\n\t])\p{Cc}/gu;

export const stripInvisibleChars = (text: string): string => text.replace(INVISIBLE_CHARS, '');

/** 读一个必填的文字字段：剥掉看不见的字符之后不能是空的。 */
const readText = (value: unknown): string => {
  if (typeof value !== 'string') throw new HostApiError('invalid_argument');
  const text = stripInvisibleChars(value);
  if (!text.trim()) throw new HostApiError('invalid_argument');
  return text;
};

/** 标题、书名这类界面上只占一行的字段：不收换行，首尾空白去掉。 */
const readLine = (value: unknown): string => {
  const text = readText(value).trim();
  if (/[\n\u2028\u2029]/.test(text)) throw new HostApiError('invalid_argument');
  return text;
};

/**
 * YYYY-MM-DD，按本机日期。past：只收今天或更早（记的是已经发生的事，同生活记录的补记）；没给就是今天。
 * 纪念日不传 past，日期必填。
 */
const readDate = (value: unknown, past: boolean): string => {
  if (value === undefined && past) return getLocalDateKey();
  if (typeof value !== 'string' || !parseLocalDateKey(value)) throw new HostApiError('invalid_argument');
  if (past && !isRecordableLifeDate(value)) throw new HostApiError('invalid_argument');
  return value;
};

/** 世界书关键词：可选；每个都是一行里的一段，不含逗号（编辑页按逗号和换行拆关键词，含逗号的存进去再打开就变成两个）。 */
const readKeywords = (value: unknown): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HostApiError('invalid_argument');
  return value.map((item) => {
    const keyword = readLine(item);
    if (/[,，]/.test(keyword)) throw new HostApiError('invalid_argument');
    return keyword;
  });
};

/**
 * 生活记录收的类别：内容是一段文字就能写清的那几种，字段名同角色代记（utils/lifeRecords.ts 的 [[LIFE:...]]）。
 * 记账（expense）不收：它要连带写银行流水，记账走 bank.transaction。饮水、生理期、待办、自定义打卡的内容不是一段文字，不收。
 */
export const WRITE_LIFE_CATEGORIES = {
  diet: { label: '饮食', kind: 'meal', field: 'text' },
  exercise: { label: '锻炼', kind: 'session', field: 'activity' },
  sleep: { label: '睡眠', kind: 'sleep_log', field: 'note' },
  med: { label: '吃药', kind: 'taken', field: 'name' },
} as const;
export type WriteLifeCategory = keyof typeof WRITE_LIFE_CATEGORIES;

/** HTML 卡片消毒的结果里，确认框和写库要用的另外两样。 */
export interface CustomAppWriteCard {
  /** 卡片里实际用到的登记图片地址。确认框的预览不加载它们、逐条列出；写进消息供渲染时的内容策略放行。 */
  imageUrls: string[];
  /** 消毒去掉了几处。 */
  removed: number;
  /** 发给模型的文字摘要。卡片里可以有界面上看不见的字（隐藏的元素、零号字），所以确认框把这一份也摆出来。 */
  textPreview: string;
}

export interface CustomAppWriteTargetRule {
  /** 内容里要带 character，而且必须是用户挑给这个 App 的角色。 */
  perCharacter: boolean;
  /**
   * App 给的内容转成宿主认的字段，看不见的字符已经剥掉；形状不对抛 invalid_argument。
   * text 是确认框里显示、写入记录里存的原文，和 fields 里写进去的是同一份。imageUrls 是包里登记的外部图片地址。
   */
  read(data: Record<string, unknown>, context: { imageUrls: readonly string[] }): { text: string; fields: Record<string, string>; card?: CustomAppWriteCard };
  /** 确认框上「写到哪、以谁的名义」那一句，全由宿主拼，不用包里的文案。 */
  describe(purpose: CustomAppWritePurpose, characterName: string): string;
}

// 确认框里的原文按「名称：值」逐项列出，就是写进去的每一项。能多行的正文放最后：单行字段不收换行，App 伪造不出多出来的一项。
const lines = (...items: string[]) => items.join('\n');

/** 世界书条目的两种目标共用：关键词给了就按关键词触发，没给就常驻，同世界书编辑页新建词条的默认。 */
function readWorldbookEntry(data: Record<string, unknown>) {
  const book = readLine(data.book);
  const title = readLine(data.title);
  const keywords = readKeywords(data.keywords);
  const content = readText(data.content);
  return {
    text: lines(`书名：${book}`, `标题：${title}`, `关键词：${keywords.length ? keywords.join('，') : '无（常驻）'}`, `正文：\n${content}`),
    fields: { book, title, keywords: keywords.join('\n'), content },
  };
}

const describeChat = (what: string) => (purpose: CustomAppWritePurpose, name: string) =>
  `在与「${name}」的私聊中，以${purpose.as === 'character' ? `「${name}」` : '你'}的名义发送${what}`;

export const WRITE_TARGET_RULES: Record<CustomAppWriteTarget, CustomAppWriteTargetRule> = {
  'chat.text': {
    perCharacter: true,
    read(data) {
      const text = readText(data.text);
      return { text, fields: { text } };
    },
    describe: describeChat('一条消息'),
  },
  'chat.html': {
    perCharacter: true,
    // 用户看到的、记进写入记录的、写进私聊的都是消毒后的同一份；发给模型的文字摘要由宿主从它算，不收 App 给的。
    read(data, { imageUrls }) {
      if (typeof data.html !== 'string') throw new HostApiError('invalid_argument');
      const { html, text, removed, imageUrls: used } = sanitizeAppHtml(data.html, imageUrls);
      if (!html.trim()) throw new HostApiError('invalid_argument');
      return { text: html, fields: { html }, card: { imageUrls: used, removed, textPreview: text } };
    },
    describe: describeChat('一张卡片'),
  },
  'worldbook.entry': {
    perCharacter: false,
    // 新条目不挂给任何角色
    read: readWorldbookEntry,
    describe: () => '在世界书中新增一个条目',
  },
  'worldbook.character': {
    // 同 worldbook.entry，另在同一个事务里挂给这个角色
    perCharacter: true,
    read: readWorldbookEntry,
    describe: (_purpose, name) => `在世界书中新增一个条目并挂载至「${name}」，之后的对话和记忆整理均会包含该条目`,
  },
  'memory.daily': {
    perCharacter: true,
    read(data) {
      const date = readDate(data.date, true);
      const content = readText(data.content);
      return { text: lines(`日期：${date}`, `正文：\n${content}`), fields: { date, content } };
    },
    describe: (_purpose, name) => `在「${name}」的日度记忆中追加一条`,
  },
  'memory.palace': {
    perCharacter: true,
    // 房间、标签、重要度、情绪由宿主填固定默认值（writes.ts），App 只给正文
    read(data) {
      const content = readText(data.content);
      return { text: content, fields: { content } };
    },
    describe: (_purpose, name) => `在「${name}」的记忆宫殿中存入一条记忆`,
  },
  'bank.transaction': {
    perCharacter: false,
    read(data) {
      if (data.type !== 'income' && data.type !== 'expense') throw new HostApiError('invalid_argument');
      // 同银行记账：正数，最多两位小数
      const amount = typeof data.amount === 'number' ? parseLedgerAmount(String(data.amount)) : null;
      if (amount === null) throw new HostApiError('invalid_argument');
      const note = readLine(data.note);
      const date = readDate(data.date, true);
      return {
        text: lines(`类型：${data.type === 'income' ? '收入' : '支出'}`, `金额：${amount}`, `备注：${note}`, `日期：${date}`),
        fields: { type: data.type, amount: String(amount), note, date },
      };
    },
    describe: () => '在银行中记录一笔收支',
  },
  'life.record': {
    perCharacter: false,
    read(data) {
      if (typeof data.category !== 'string' || !Object.prototype.hasOwnProperty.call(WRITE_LIFE_CATEGORIES, data.category)) throw new HostApiError('invalid_argument');
      const category = data.category as WriteLifeCategory;
      const content = readLine(data.content);
      const date = readDate(data.date, true);
      return { text: lines(`类别：${WRITE_LIFE_CATEGORIES[category].label}`, `内容：${content}`, `日期：${date}`), fields: { category, content, date } };
    },
    describe: () => '在生活记录中添加一条',
  },
  'calendar.anniversary': {
    // 纪念日按角色存（charId 必填，时光契约里新建也要选角色），所以和私聊一样只认挑给 App 的角色。
    perCharacter: true,
    read(data) {
      // 不带约定：约定会排进角色的日程、到点触发，App 只能加纯日期的纪念日
      if (data.appointment !== undefined || data.proposedAppointment !== undefined) throw new HostApiError('invalid_argument');
      const title = readLine(data.title);
      const date = readDate(data.date, false);
      return { text: lines(`标题：${title}`, `日期：${date}`), fields: { title, date } };
    },
    describe: (_purpose, name) => `为「${name}」新增一个纪念日`,
  },
  'feed.post': {
    perCharacter: false,
    // 同用户在哔哔里发一条纯文字动态：首尾空白去掉，超过哔哔自己的动态上限就拒（发帖页的输入框也是这个上限）
    read(data) {
      const text = readText(data.text).trim();
      if (text.length > FRIEND_POST_TEXT_LIMIT) throw new HostApiError('invalid_argument');
      return { text, fields: { text } };
    },
    describe: () => '以你的身份在哔哔发布一条动态',
  },
};
