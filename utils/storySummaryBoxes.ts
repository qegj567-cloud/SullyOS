import type { StoryArchiveReceipts, StoryArchiveReviewItem, StoryMemoryReceipt, StoryTheaterArchive } from '../types';

/** Reviewed events may share a source range. Only the range is unpacked as a unit. */
export type StorySummaryBox = StoryTheaterArchive & { batchId: string; reviewItemId?: string };
type ReceiptKind = 'memory' | 'creationNote';

function recipientReceipt(receipts: Record<string, StoryMemoryReceipt> | undefined, charId: string) {
    return receipts && Object.hasOwn(receipts, charId) ? receipts[charId] : undefined;
}

export function storyReceipt(row: StoryArchiveReceipts | undefined, charId: string, kind: ReceiptKind): StoryMemoryReceipt | undefined {
    const conversion = recipientReceipt(row?.memoryConversions, charId);
    if (kind === 'memory') return conversion?.creationNote ? undefined : conversion;
    return recipientReceipt(row?.creationNotes, charId) ?? (conversion?.creationNote ? conversion : undefined);
}

/** Call on the latest archive read inside the transaction that saves the character's memories. */
export function withStoryReceipt(archive: StoryTheaterArchive, reviewItemId: string | undefined, charId: string,
    kind: ReceiptKind, receipt: StoryMemoryReceipt): StoryTheaterArchive {
    const mark = <T extends StoryArchiveReceipts>(row: T): T => {
        if (storyReceipt(row, charId, kind)) throw new Error(kind === 'memory' ? '这份档案已转为该角色的记忆' : '已保存过这份创作纪念');
        if (kind === 'creationNote') return { ...row, creationNotes: { ...row.creationNotes, [charId]: receipt } };
        const oldNote = recipientReceipt(row.memoryConversions, charId);
        return {
            ...row,
            // A legacy note is moved only when this same recipient needs its old slot.
            ...(oldNote?.creationNote && !recipientReceipt(row.creationNotes, charId)
                ? { creationNotes: { ...row.creationNotes, [charId]: oldNote } } : {}),
            memoryConversions: { ...row.memoryConversions, [charId]: receipt },
        };
    };
    if (!reviewItemId) return mark(archive);
    const items = archive.reviewItems?.slice();
    const index = items?.findIndex(item => item.id === reviewItemId) ?? -1;
    if (!items || index < 0) throw new Error('这条校对后的事件已变更，请重新打开档案');
    items[index] = mark(items[index]);
    return { ...archive, reviewItems: items };
}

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
                creationNotes: item.creationNotes,
            });
        }
    }
    return boxes;
}

/** 一批归档在界面上的名称，编号与剧情档案列表一致。校对后拆成多条的批次取第一条的编号。 */
export function storyArchiveLabel(archives: StoryTheaterArchive[], archiveId: string): string {
    let boxes = 0, vectors = 0;
    for (const archive of archives) {
        const label = archive.strategy === 'vector' ? `向量批次 ${++vectors}` : `事件盒 ${boxes + 1}`;
        if (archive.id === archiveId) return label;
        if (archive.strategy === 'summary') boxes += archive.reviewItems?.length || 1;
    }
    return '归档';
}

export function storyArchiveRecipientIds(archive: StoryTheaterArchive): string[] {
    const recipients = new Set<string>();
    for (const item of [archive, ...(archive.reviewItems || [])]) {
        for (const charId of Object.keys(item.memoryConversions || {})) recipients.add(charId);
        for (const charId of Object.keys(item.creationNotes || {})) recipients.add(charId);
    }
    return [...recipients];
}
