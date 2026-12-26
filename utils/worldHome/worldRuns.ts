/** 用户在等的家园生成（观测、重演、补写总结）：状态 key、失败时该给哪种重试。离线推进不经过这里。 */
import type { WorldEpisodeResult } from './engine';

/** 同一个世界同时只跑一件事，共用一个 key。 */
export const WORLD_KEY_PREFIX = 'world:';
export const worldRunKey = (worldId: string): string => `${WORLD_KEY_PREFIX}${worldId}`;

export type WorldRetry =
    | { kind: 'observe' }
    | { kind: 'reroll'; charId: string; charName: string; direction?: string }
    /** 这一段已保存，只差其中一步：有人没演出来 / 镇上没有动静 / 总结没写成 */
    | { kind: 'beats' } | { kind: 'npc' } | { kind: 'chapter' };

const retries = new Map<string, WorldRetry>();
export const setWorldRetry = (worldId: string, retry: WorldRetry): void => { retries.set(worldId, retry); };
export const getWorldRetry = (worldId: string): WorldRetry => retries.get(worldId) ?? { kind: 'observe' };

const REASONS: Record<string, string> = {
    busy: '上一轮还在收尾。请稍后再试。',
    'no-world': '该世界已不存在。',
    'no-members': '这个世界还没有住进角色。请先在世界设置中选择成员。',
    'no-api': '尚未配置可用的 API。请在家园 API 设置或系统设置中配置后重试。',
    'caught-up': '已经跟上现实时间。请等这一段过去后再来观测。',
    'no-char': '该角色已不在这个世界。',
    'no-episode': '这一段记录已不存在。',
    'not-latest': '已有新的观测。请重演最新一段。',
    archived: '该段已结卷归档，无法单独重演。',
};

/** 没有完整演成时抛出原因，交给生成状态显示；已保存的部分不受影响。 */
export function throwWorldIssue(worldId: string, result: WorldEpisodeResult): void {
    if (result.ok && !result.issue) return;
    if (result.issue) setWorldRetry(worldId, { kind: result.issue.kind });
    const error = result.issue?.error ?? result.error;
    throw error || new Error(REASONS[result.reason || ''] || '这一段没有演出来。请重试。');
}
