import type { Message, StoryTheaterEntry } from '../types';

export type StoryMirrorScope = Pick<StoryTheaterEntry, 'writesToCharacterMemory' | 'branch'>;

/** 旧楼层可能残留镜像编号。只有明确处于真实时间陪伴模式时才能读写角色侧消息。 */
export const usesStoryMirrors = (entry: StoryMirrorScope): boolean =>
    !entry.branch && entry.writesToCharacterMemory === true;

export function collectStoryRelatedMessageIds(messages: Message[], entry: StoryMirrorScope): number[] {
    const ids = new Set<number>();
    const includeMirrors = usesStoryMirrors(entry);
    for (const message of messages) {
        if (Number.isFinite(message.id) && message.id > 0) ids.add(message.id);
        if (!includeMirrors) continue;
        const mirrorIds = Object.values((message.metadata?.theaterMirrorIds || {}) as Record<string, number>);
        for (const rawId of mirrorIds) {
            const numericId = Number(rawId);
            if (Number.isFinite(numericId) && numericId > 0) ids.add(numericId);
        }
    }
    return [...ids];
}
