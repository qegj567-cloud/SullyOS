import type { Message, StoryTheaterEntry } from '../types';
import { runMemoryTransaction, txRequest } from './memoryPalace/db';
import { storyTheaterThreadId } from './storyTheater';
export { storyFloorDate } from './storyChronology';

/** Keep floor ownership and the user's latest edits in the same write transaction. */
export async function setStoryFloorDate(entryId: string, messageId: number, storyDate: string): Promise<Message> {
    const date = storyDate.trim();
    if (date.length > 100) throw new Error('剧情时间最多 100 个字符');
    let updated!: Message;
    await runMemoryTransaction(['story_theaters', 'messages'], async tx => {
        const entry: StoryTheaterEntry | undefined = await txRequest(tx.objectStore('story_theaters').get(entryId));
        if (!entry || entry.writesToCharacterMemory) throw new Error('只能为虚构剧场标注剧情时间');
        const store = tx.objectStore('messages');
        const row: Message | undefined = await txRequest(store.get(messageId));
        if (!row || row.charId !== storyTheaterThreadId(entryId) || row.groupId || row.metadata?.source !== 'story_theater'
            || (row.metadata.theaterId && row.metadata.theaterId !== entryId)) throw new Error('本分支已找不到这一层');
        const metadata = { ...row.metadata };
        if (date) metadata.theaterStoryDate = date;
        else delete metadata.theaterStoryDate;
        updated = { ...row, metadata };
        store.put(updated);
    });
    return updated;
}
