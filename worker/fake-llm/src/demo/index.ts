// 演示模式的示例回复汇总。只有应用内演示模式会带着 purpose 进来（utils/demoModel.ts），
// 部署出去的假模型和其他 fake/* 场景用不到这里。
import type { DemoCtx, DemoEntry, DemoGroup, DemoReply } from './types';
import { chat } from './chat';
import { social } from './social';
import { tools } from './tools';
import { study } from './study';
import { presence } from './presence';
import { vr } from './vr';
import { festival } from './festival';
import { christmas } from './christmas';

export const DEMO_GROUPS: Record<string, DemoGroup> = { chat, social, tools, study, presence, vr, festival, christmas };

/** 键与 purpose 是否对得上；结尾的 `*` 按前缀算。 */
export const matchesPurpose = (key: string, purpose: string): boolean =>
    key.endsWith('*') ? purpose.startsWith(key.slice(0, -1)) : key === purpose;

const ENTRIES = Object.values(DEMO_GROUPS).flatMap(group => Object.entries(group.replies));
const EXACT = new Map<string, DemoEntry>(ENTRIES.filter(([key]) => !key.endsWith('*')));
const PREFIXED = ENTRIES.filter(([key]) => key.endsWith('*'));

export function demoReplyFor(ctx: DemoCtx): DemoReply | null {
    const entry = EXACT.get(ctx.purpose) ?? PREFIXED.find(([key]) => matchesPurpose(key, ctx.purpose))?.[1];
    if (!entry) return null;
    try {
        return entry(ctx);
    } catch (error) {
        // 示例里的一处取值失败不该让整个功能报错：走默认回复，原因留给排查
        console.error(`[演示模式] 「${ctx.purpose}」的示例没有写出来，改用默认回复`, error);
        return null;
    }
}
