import type { StoryArchiveReviewItem, StoryTheaterArchive } from '../types';

/** Reviewed events may share a source range. Only the range is unpacked as a unit. */
export type StorySummaryBox = StoryTheaterArchive & { batchId: string; reviewItemId?: string };

export function datedStoryEvent(item: StoryArchiveReviewItem): string {
    return item.storyDate ? '【' + item.storyDate + '】' + item.content : item.content;
}

export function storySummaryBoxes(archives: StoryTheaterArchive[]): StorySummaryBox[] {
    const boxes: StorySummaryBox[] = [];
    for (const archive of archives) {
        if (archive.strategy !== 'summary') continue;
        if (!archive.reviewItems?.length) {
            boxes.push({ ...archive, batchId: archive.id });
            continue;
        }
        for (const item of archive.reviewItems) {
            boxes.push({
                id: JSON.stringify([archive.id, item.id]), batchId: archive.id, reviewItemId: item.id,
                strategy: 'summary', summary: datedStoryEvent(item), createdAt: archive.createdAt,
                fromMessageId: archive.fromMessageId, toMessageId: archive.toMessageId, messageCount: archive.messageCount,
                memoryConversions: item.memoryConversions,
            });
        }
    }
    return boxes;
}

export function storyArchiveRecipientIds(archive: StoryTheaterArchive): string[] {
    const recipients = new Set(Object.keys(archive.memoryConversions || {}));
    for (const item of archive.reviewItems || []) {
        for (const charId of Object.keys(item.memoryConversions || {})) recipients.add(charId);
    }
    return [...recipients];
}
