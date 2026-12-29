import type { StoryTheaterEntry } from '../types';
import { trackEvent } from './analytics';
import { openDB } from './db';
import { STORY_TOPICS, storyMemorySettings } from './storyMemorySettings';

export function trackStoryConversionOpen() {
    trackEvent('打开剧情记忆转化');
}

export function trackStoryConversionResult(result: 'success' | 'failure') {
    if (result === 'success') trackEvent('转化剧情角色记忆', { 结果: '成功' });
    if (result === 'failure') trackEvent('转化剧情角色记忆', { 结果: '失败' });
}

/** Count settings in this space without retaining story text, drafts or identities. */
export async function readStoryTheaterUsage() {
    const db = await openDB();
    const counts = { lines: 0, branches: 0, reviewEnabled: 0, memoryInput: 0, customMemory: 0, worldOff: 0, directoryOff: 0 };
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
                let customized = entry.carryCharacterMemory === true;
                if (customized) counts.memoryInput++;
                if (entry.storyMemory) {
                    const { record, recall, depth, world, directory } = storyMemorySettings(entry.storyMemory);
                    if (world === false) counts.worldOff++;
                    if (directory === false) counts.directoryOff++;
                    if (record.length !== STORY_TOPICS.length || recall.length !== STORY_TOPICS.length || depth !== 'balanced'
                        || world === false || directory === false) customized = true;
                }
                if (customized) counts.customMemory++;
            }
            cursor.continue();
        };
    });
}
