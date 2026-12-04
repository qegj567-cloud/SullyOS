/**
 * 使用情况页的角色排行：把 summarizeUsage 给出的对象列表换成界面上的一行行。
 * 找不到对应角色的合并成「已删除的角色」，找不到的群合并成「已删除的群聊」，都不露编号。
 */

import type { UsageObjectSummary } from './usageStats';

export interface UsageRankRow {
    key: string;
    kind: 'character' | 'group';
    name: string;
    /** 这一行是找不到对应角色或群的记录合起来的 */
    deleted: boolean;
    messages: number;
    encounters: number;
    calls: number;
    /** 第一条私聊的时间；群聊没有，为 null */
    firstChatAt: number | null;
}

export const DELETED_CHARACTER_LABEL = '已删除的角色';
export const DELETED_GROUP_LABEL = '已删除的群聊';

type Named = { id: string; name: string };

/** 按条数从多到少排；已删除的那两行也按条数排，不固定放最后。 */
export function buildUsageRanking(objects: UsageObjectSummary[], characters: Named[], groups: Named[]): UsageRankRow[] {
    const names = {
        character: new Map(characters.map(c => [c.id, c.name])),
        group: new Map(groups.map(g => [g.id, g.name])),
    };
    const rows = new Map<string, UsageRankRow>();
    for (const object of objects) {
        const name = names[object.kind].get(object.id);
        const deleted = name === undefined;
        const key = deleted ? `deleted:${object.kind}` : `${object.kind}:${object.id}`;
        let row = rows.get(key);
        if (!row) {
            row = {
                key, kind: object.kind, deleted,
                name: deleted ? (object.kind === 'group' ? DELETED_GROUP_LABEL : DELETED_CHARACTER_LABEL) : name,
                messages: 0, encounters: 0, calls: 0, firstChatAt: null,
            };
            rows.set(key, row);
        }
        row.messages += object.messages;
        row.encounters += object.encounters;
        row.calls += object.calls;
        const first = object.firstPrivateAt;
        if (first !== null && (row.firstChatAt === null || first < row.firstChatAt)) row.firstChatAt = first;
    }
    return [...rows.values()].sort((a, b) => b.messages - a.messages);
}
