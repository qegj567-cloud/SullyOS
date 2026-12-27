// 演示模式示例回复的共用类型与小工具。怎么加一条见 docs/fake-llm.md「加一条演示示例」。
import type { Message } from '../text';

export interface DemoCtx {
    messages: Message[];
    /** 所有消息的文字拼在一起。角色编号、题数这类要照抄的数据从这里取。 */
    requestText: string;
    lastUser: string;
    now: number;
    /** 调用点写在 ApiCallMeta.purpose 上的用途。 */
    purpose: string;
    /** 同一个用途第几次请求，从 0 起；用来轮换，避免每次同一句。 */
    turn: number;
}

/** 只有正文时直接给字符串。 */
export type DemoReply = string | {
    content: string;
    /** 心象。App 只在用户打开「显示心象」时才显示。 */
    reasoning?: string;
    /** 像打字一样慢慢出：流式逐字吐，非流式等一小会儿。只给直接当台词显示的回复用，JSON 不用。 */
    typing?: boolean;
};

/** 返回 null = 这次认不出来，交回原有的默认回复。 */
export type DemoEntry = (ctx: DemoCtx) => DemoReply | null;

/**
 * 一组功能的示例。键是 purpose 原文；结尾写 `*` 表示按前缀匹配，用于把世界名、进度拼进去的 purpose。
 * 三张表合起来要盖住源码里的每个 purpose，由 coverage.test.ts 核对。
 */
export interface DemoGroup {
    replies: Record<string, DemoEntry>;
    /** 要做、还没写的。写好后从这里删掉。 */
    pending: string[];
    /** 不写示例的，值是理由。 */
    skipped: Record<string, string>;
}

/** 会留在角色记忆、日记、讲义这类长期内容里的示例，正文以它开头。 */
export const DEMO_MARK = '（演示内容）';

/** 按 turn 轮换。 */
export const rotate = <T>(ctx: Pick<DemoCtx, 'turn'>, items: readonly T[]): T => items[ctx.turn % items.length];

/** 取第一个匹配的第 1 个捕获组，去掉首尾空白；没有时返回空串。 */
export const grab = (text: string, re: RegExp): string => text.match(re)?.[1]?.trim() ?? '';

/** 取全部匹配的第 1 个捕获组（正则要带 g）。 */
export const grabAll = (text: string, re: RegExp): string[] => [...text.matchAll(re)].map(m => m[1].trim());

/** 解析请求里夹带的一段 JSON；不是合法 JSON 时返回 undefined，由示例走不依赖它的写法。 */
export function parseJson<T = any>(text: string): T | undefined {
    try { return JSON.parse(text) as T; } catch { return undefined; }
}
