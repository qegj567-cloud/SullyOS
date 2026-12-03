import { afterEach, describe, expect, it, vi } from 'vitest';

// 用一张内存表代替 IndexedDB 的 trackers 表，put 语义：同 id 覆盖
const store = new Map<string, { id: string; name: string }>();
vi.mock('./db', () => ({
    DB: {
        getAllTrackers: vi.fn(async () => [...store.values()]),
        saveTracker: vi.fn(async (tracker: { id: string; name: string }) => { store.set(tracker.id, tracker); }),
    },
}));

import { ensureSeedTrackers } from './trackerSeeds';

describe('ensureSeedTrackers', () => {
    afterEach(() => {
        store.clear();
        vi.restoreAllMocks();
    });

    it('并发种两次也只有一个「心情」', async () => {
        // 两次写入落在不同毫秒，时间戳 id 会各占一条
        let tick = 1_700_000_000_000;
        vi.spyOn(Date, 'now').mockImplementation(() => tick++);

        await Promise.all([ensureSeedTrackers(), ensureSeedTrackers()]);
        await ensureSeedTrackers();

        expect([...store.values()].filter(t => t.name === '心情')).toHaveLength(1);
    });
});
