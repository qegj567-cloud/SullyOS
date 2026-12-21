import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB, openDB } from './db';

const DAY = 24 * 60 * 60 * 1000;

async function rawGet(key: string): Promise<any> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = db.transaction('api_call_log').objectStore('api_call_log').get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function rawPutAll(rows: any[]): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('api_call_log', 'readwrite');
        for (const row of rows) tx.objectStore('api_call_log').put(row);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function rawCount(): Promise<number> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const request = db.transaction('api_call_log').objectStore('api_call_log').index('usageDigest').count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

afterEach(() => { vi.restoreAllMocks(); });

describe('API call log atomic persistence', () => {
    beforeEach(async () => {
        await DB.clearApiCallLog();
    });

    it('does not lose concurrent appends', async () => {
        const entries = Array.from({ length: 30 }, (_, index) => ({
            id: `concurrent-${index}`,
            timestamp: Date.now() + index,
            model: 'test-model',
            ok: true,
        }));

        await Promise.all(entries.map(entry => DB.appendApiCallLog(entry)));
        const stored = await DB.getApiCallLog();

        expect(stored.filter(entry => entry.id.startsWith('concurrent-'))).toHaveLength(entries.length);
    });

    it('merges duplicate request IDs instead of counting one HTTP request twice', async () => {
        const id = 'same-http-request';
        await DB.appendApiCallLog({ id, timestamp: Date.now(), model: 'm', ok: true });
        await DB.appendApiCallLog({
            id,
            timestamp: Date.now(),
            model: 'm',
            backendModel: 'm-backend',
            totalTokens: 123,
            ok: true,
        });

        const stored = (await DB.getApiCallLog()).filter(entry => entry.id === id);
        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({ backendModel: 'm-backend', totalTokens: 123 });
    });
});

describe('一次调用一行：写一条只碰这一行', () => {
    beforeEach(async () => {
        await DB.clearApiCallLog();
        const base = Date.now();
        await Promise.all(Array.from({ length: 5 }, (_, i) => DB.appendApiCallLog({ id: `seed-${i}`, timestamp: base - i, ok: true })));
    });

    it('只 put 这一条的 key', async () => {
        const put = vi.spyOn(IDBObjectStore.prototype, 'put');
        await DB.appendApiCallLog({ id: 'only-me', timestamp: Date.now(), ok: true, totalTokens: 10 });
        expect(put.mock.calls.map(([value]) => (value as any).id)).toEqual(['only-me']);
    });

    it('只 get 自己的 id，不读别的记录', async () => {
        const get = vi.spyOn(IDBObjectStore.prototype, 'get');
        const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
        await DB.appendApiCallLog({ id: 'only-me', timestamp: Date.now(), ok: true });
        expect(get.mock.calls.map(([key]) => key)).toEqual(['only-me']);
        expect(getAll).not.toHaveBeenCalled();
        expect(cursor).not.toHaveBeenCalled();
    });

    it('找不到母行又不带时间的结算补丁不落行（落下去进不了时间索引，永远剪不掉）', async () => {
        await DB.appendApiCallLog({ id: 'cloud-gone', pending: false, ok: true, promptTokens: 1, completionTokens: 2 });
        expect(await rawGet('cloud-gone')).toBeUndefined();
    });

    it('分页按时间从新到旧，只取这一页', async () => {
        expect((await DB.getApiCallLog(1, 2)).map(row => row.id)).toEqual(['seed-1', 'seed-2']);
        expect((await DB.getApiCallLogSummary()).count).toBe(5);
    });
});

describe('剪枝与清空', () => {
    beforeEach(async () => {
        await DB.clearApiCallLog();
    });

    it('写入时删掉超过 5 天的记录', async () => {
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now - 6 * DAY);
        await DB.appendApiCallLog({ id: 'old', timestamp: now - 6 * DAY, ok: true });
        vi.mocked(Date.now).mockReturnValue(now);
        expect(await rawGet('old')).toBeTruthy();
        expect((await DB.getApiCallLog()).map(row => row.id)).toEqual([]);
        await DB.appendApiCallLog({ id: 'new', timestamp: now, ok: true });
        expect(await rawGet('old')).toBeUndefined();
        expect(await rawGet('new')).toBeTruthy();
    });

    it('超过 5000 条从最旧删', async () => {
        const now = Date.now();
        await rawPutAll(Array.from({ length: 5000 }, (_, i) => ({
            id: `bulk-${i}`, timestamp: now - 10_000 + i, ok: true,
            usageDigest: [now - 10_000 + i, 0, 0, 0, 0, 0, 0, 0],
        })));
        try {
            await DB.appendApiCallLog({ id: 'newest', timestamp: now, ok: true });
            expect(await rawCount()).toBe(5000);
            expect(await rawGet('bulk-0')).toBeUndefined();
            expect(await rawGet('bulk-1')).toBeTruthy();
            expect(await rawGet('newest')).toBeTruthy();
        } finally {
            // fake-indexeddb 上游标逐条走很慢，五千行不经 clearApiCallLog 删
            const db = await openDB();
            await new Promise<void>(resolve => { const tx = db.transaction('api_call_log', 'readwrite'); tx.objectStore('api_call_log').clear(); tx.oncomplete = () => resolve(); });
        }
    }, 20_000);

    it('清空后抓包行还在', async () => {
        await DB.saveApiRequestCapture({ id: 'capture' });
        await DB.appendApiCallLog({ id: 'row', timestamp: Date.now(), ok: true });
        await DB.clearApiCallLog();
        expect(await DB.getApiCallLog()).toEqual([]);
        expect(await DB.getApiRequestCapture()).toEqual({ id: 'capture' });
    });

    it('汇总只读索引键：条数、Token、模型不符', async () => {
        await DB.appendApiCallLog({ id: 'a', timestamp: Date.now(), ok: true, totalTokens: 30, promptTokens: 20, completionTokens: 10, model: 'gpt-x', backendModel: 'gpt-x' });
        await DB.appendApiCallLog({ id: 'b', timestamp: Date.now(), ok: true, totalTokens: NaN, model: 'claude-long-model', backendModel: 'claude-long-model-lite' });
        const get = vi.spyOn(IDBObjectStore.prototype, 'get');
        expect(await DB.getApiCallLogSummary()).toEqual({ count: 2, totalTokens: 30, promptTokens: 20, completionTokens: 10, modelMismatch: true });
        expect(get).not.toHaveBeenCalled();
    });
});

describe('老用户升级到 v81', () => {
    it('旧的整份记录和按天汇总直接丢弃（内容是坏的也能打开），抓包行留着', async () => {
        const { IDBFactory } = await import('fake-indexeddb');
        const factory = new IDBFactory();
        vi.stubGlobal('indexedDB', factory);
        try {
            await new Promise<void>((resolve, reject) => {
                const request = factory.open('AetherOS_Data', 80);
                request.onupgradeneeded = () => {
                    const store = request.result.createObjectStore('api_call_log', { keyPath: 'id' });
                    store.put({ id: 'log', entries: '坏的', usageDigest: { broken: true } });
                    store.put({ id: 'usage-daily', days: null });
                    store.put({ id: 'one-shot-capture', capture: { id: 'kept' } });
                };
                request.onsuccess = () => { request.result.close(); resolve(); };
                request.onerror = () => reject(request.error);
            });
            vi.resetModules();
            const fresh = await import('./db');
            const db = await fresh.openDB();
            try {
                expect(db.version).toBe(81);
                const read = (key: string) => new Promise<any>(resolve => {
                    const request = db.transaction('api_call_log').objectStore('api_call_log').get(key);
                    request.onsuccess = () => resolve(request.result);
                });
                expect(await read('log')).toBeUndefined();
                expect(await read('usage-daily')).toBeUndefined();
                expect(await fresh.DB.getApiRequestCapture()).toEqual({ id: 'kept' });
                await fresh.DB.appendApiCallLog({ id: 'after-upgrade', timestamp: Date.now(), ok: true });
                expect((await fresh.DB.getApiCallLog()).map(row => row.id)).toEqual(['after-upgrade']);
            } finally { db.close(); }
        } finally {
            vi.unstubAllGlobals();
            vi.resetModules();
        }
    });
});

describe('one-shot API request capture persistence', () => {
    beforeEach(async () => {
        await DB.clearApiRequestCapture();
    });

    it('keeps only the newest full request capture', async () => {
        await DB.saveApiRequestCapture({ id: 'first', payload: { messages: ['old'] } });
        await DB.saveApiRequestCapture({ id: 'second', payload: { messages: ['new'] } });

        expect(await DB.getApiRequestCapture()).toEqual({ id: 'second', payload: { messages: ['new'] } });
    });

    it('clears the full capture without clearing normal call logs', async () => {
        const logId = `kept-${Date.now()}`;
        await DB.appendApiCallLog({ id: logId, timestamp: Date.now(), model: 'm', ok: true });
        await DB.saveApiRequestCapture({ id: 'capture' });
        await DB.clearApiRequestCapture();

        expect(await DB.getApiRequestCapture()).toBeNull();
        expect((await DB.getApiCallLog()).some(entry => entry.id === logId)).toBe(true);
    });

    it('patches usage only when the response belongs to the current capture', async () => {
        await DB.saveApiRequestCapture({ id: 'current', usageStatus: 'pending' });

        expect(await DB.patchApiRequestCapture('stale', { promptTokens: 999 })).toBe(false);
        expect(await DB.patchApiRequestCapture('current', { promptTokens: 321, usageStatus: 'reported' })).toBe(true);
        expect(await DB.getApiRequestCapture()).toMatchObject({
            id: 'current',
            promptTokens: 321,
            usageStatus: 'reported',
        });
    });
});
