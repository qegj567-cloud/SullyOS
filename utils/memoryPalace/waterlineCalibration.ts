import type { Message } from '../../types';
import { openDB } from '../db';
import { commitWaterlineCalibration, WaterlineChangedError } from './highWaterMark';
import type { MemoryNode } from './types';

export type CalibrationMemory = Pick<MemoryNode, 'id' | 'content' | 'createdAt'>;

export async function loadCalibrationMemories(charId: string): Promise<CalibrationMemory[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('memory_nodes', 'readonly');
        const request = tx.objectStore('memory_nodes').index('charId').openCursor(charId);
        const latest: CalibrationMemory[] = [];
        tx.oncomplete = () => resolve(latest);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('记忆读取中止'));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            const node: MemoryNode = cursor.value;
            if (!node.groupId && node.content?.trim()) {
                latest.push({ id: node.id, content: node.content, createdAt: node.createdAt });
                latest.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
                if (latest.length > 3) latest.pop();
            }
            cursor.continue();
        };
    });
}

export class WaterlineBusyError extends Error {}
export { WaterlineChangedError };

export async function calibrateWaterline(charId: string, previous: number, messages: Message[]) {
    const { lockMemoryForTurnRevision } = await import('./pipeline');
    const release = lockMemoryForTurnRevision(charId);
    if (!release) throw new WaterlineBusyError('这个角色正在整理记忆，请等整理结束再校准。');
    try {
        await commitWaterlineCalibration(charId, { previous, messages });
    } finally {
        release();
    }
}
