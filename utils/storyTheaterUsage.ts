import type { StoryTheaterEntry } from '../types';
import { openDB } from './db';

/** Count settings in this space without retaining story text, drafts or identities. */
export async function readStoryTheaterUsage() {
    const db = await openDB();
    const counts = { lines: 0, branches: 0, reviewEnabled: 0 };
    if (!db.objectStoreNames.contains('story_theaters')) return counts;
    return new Promise<typeof counts>((resolve, reject) => {
        const tx = db.transaction('story_theaters', 'readonly');
        tx.oncomplete = () => resolve(counts);
        tx.onabort = () => reject(tx.error || new Error('读取剧情设置失败'));
        tx.onerror = () => reject(tx.error);
        const request = tx.objectStore('story_theaters').openCursor();
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            const entry = cursor.value as StoryTheaterEntry;
            if (!entry.writesToCharacterMemory) {
                counts.lines++;
                if (entry.branch?.parentId) counts.branches++;
                if (entry.archiveReviewEnabled === true) counts.reviewEnabled++;
            }
            cursor.continue();
        };
    });
}
