import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    assertSupportedSullyBackup, createImportProgressMarker, IMPORT_IN_PROGRESS_KEY, readImportMarkerReport,
    RESTORE_DAMAGED_ASSETS_KEY, saveRestoreDamagedAssets, readRestoreDamagedAssets, clearRestoreDamagedAssets,
} from './backupImportPolicy';
import { isSharedSpaceKey } from './userSpaces';

describe('backup import policy', () => {
    it('accepts SullyOS v1-style backup objects', () => {
        expect(() => assertSupportedSullyBackup({
            timestamp: Date.now(),
            version: 1,
            characters: [],
            messages: [],
        })).not.toThrow();
    });

    it.each([
        { vectorMemories: [] },
        { extraLocalStorageConfig: {} },
    ])('rejects unsupported third-party backup markers before import', marker => {
        expect(() => assertSupportedSullyBackup({
            timestamp: Date.now(),
            version: 1,
            characters: [],
            ...marker,
        })).toThrow('不支持导入第三方系统备份');
    });

    it('rejects non-object payloads', () => {
        expect(() => assertSupportedSullyBackup([])).toThrow('备份内容无效');
    });
});

describe('import-in-progress marker', () => {
    const storage = () => {
        const items = new Map<string, string>();
        return { items, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } };
    };

    it('stays absent while the backup is only being read and validated, even when that fails', () => {
        const store = storage();
        const marker = createImportProgressMarker('backup.zip', store);
        marker.update('parsing', { current: '解析备份文件' });
        marker.update('error', { error: '损坏的备份包' });
        expect(store.items.has(IMPORT_IN_PROGRESS_KEY)).toBe(false);
    });

    it('keeps an earlier interrupted import marker when a new import fails before writing', () => {
        const store = storage();
        store.items.set(IMPORT_IN_PROGRESS_KEY, '{"phase":"database"}');
        createImportProgressMarker('other.zip', store).update('error', { error: 'x' });
        expect(store.items.get(IMPORT_IN_PROGRESS_KEY)).toBe('{"phase":"database"}');
    });

    it('is on disk the moment writing begins, before any progress update', async () => {
        const store = storage();
        const marker = createImportProgressMarker('backup.zip', store);
        await marker.beginWrite();
        const written = JSON.parse(store.items.get(IMPORT_IN_PROGRESS_KEY)!);
        expect(written).toMatchObject({ phase: 'database', source: 'backup.zip' });
        // 再调一次不重置开始时间，也不盖掉后面的进度。
        marker.update('assets', { current: '图片二进制 1/3' });
        await marker.beginWrite();
        expect(JSON.parse(store.items.get(IMPORT_IN_PROGRESS_KEY)!)).toMatchObject({ phase: 'assets', startedAt: written.startedAt, current: '图片二进制 1/3' });
    });

    it('写不进磁盘就不开始恢复，上一次留下的标记不动', async () => {
        const store = storage(), full = new DOMException('满了', 'QuotaExceededError');
        const marker = createImportProgressMarker('backup.zip', store, () => Promise.reject(full));
        await expect(marker.beginWrite()).rejects.toMatchObject({ message: expect.stringContaining('恢复尚未开始，本机数据未改动'), cause: full });
        expect(marker.writingStarted).toBe(false);
        const before = store.items.get(IMPORT_IN_PROGRESS_KEY);
        marker.update('error', { error: '满了' });
        expect(store.items.get(IMPORT_IN_PROGRESS_KEY)).toBe(before);
    });

    it('同一步里的进度节流，换了步骤立刻写', async () => {
        const store = storage(), write = vi.spyOn(store, 'setItem');
        const marker = createImportProgressMarker('backup.zip', store);
        await marker.beginWrite();
        for (let done = 1; done <= 200; done++) marker.update('database', { stage: '正在写入', current: '小明 · messages', itemDone: done });
        expect(write.mock.calls.length).toBeLessThan(6);
        marker.update('database', { stage: '正在写入', current: '小明 · memory_links', itemDone: 1 });
        expect(JSON.parse(store.items.get(IMPORT_IN_PROGRESS_KEY)!).current).toBe('小明 · memory_links');
    });

    it('records progress and failures once writing has begun, and clears on success', async () => {
        const store = storage();
        const marker = createImportProgressMarker('backup.zip', store);
        await marker.beginWrite();
        marker.update('database', { current: '聊天记录' });
        const written = JSON.parse(store.items.get(IMPORT_IN_PROGRESS_KEY)!);
        expect(written).toMatchObject({ phase: 'database', source: 'backup.zip', current: '聊天记录' });
        marker.update('error', { error: '写入失败' });
        expect(JSON.parse(store.items.get(IMPORT_IN_PROGRESS_KEY)!)).toMatchObject({ phase: 'error', startedAt: written.startedAt, error: '写入失败' });
        await marker.clear();
        expect(store.items.has(IMPORT_IN_PROGRESS_KEY)).toBe(false);
    });

    afterEach(() => { vi.unstubAllGlobals(); });

    it('reads back as log text after the page vanished mid-write: step, user · table, page and build, but not the file name', async () => {
        vi.stubGlobal('__APP_BUILD_ID__', 'build-test');
        const store = { ...storage(), getItem: (k: string) => store.items.get(k) ?? null };
        const marker = createImportProgressMarker('小明的备份.zip', store);
        await marker.beginWrite();
        marker.update('database', { sourceSize: 3 * 1024 * 1024, stage: '正在写入', current: '小明 · memory_links', itemDone: 37, itemTotal: 1000 });
        // 页面在这里没了：没有 clear()，也没有 error。
        const report = readImportMarkerReport(store)!;
        expect(report.title).toBe('上次备份恢复未完成');
        expect(report.detail.split('\n')).toEqual(expect.arrayContaining([
            '停在：写入数据库 · 正在写入', '当前部分：小明 · memory_links', '进度：37 / 1000', '备份文件大小：3.0 MB', '构建：build-test',
        ]));
        expect(report.detail).not.toContain('小明的备份');
        // 只读不删：重新导入的弹窗还要用它。
        expect(store.items.has(IMPORT_IN_PROGRESS_KEY)).toBe(true);
        marker.update('error', { current: '小明 · memory_links', error: '写入失败' });
        expect(readImportMarkerReport(store)).toMatchObject({ title: '上次备份恢复失败', detail: expect.stringContaining('报错：写入失败') });
        await marker.clear();
        expect(readImportMarkerReport(store)).toBeNull();
    });

    it('stays cleared when the failure is reported after a clean rollback', async () => {
        const store = storage();
        const marker = createImportProgressMarker('backup.zip', store);
        await marker.beginWrite();
        marker.update('database');
        await marker.clear();
        marker.update('error', { error: '满了' });
        expect(store.items.has(IMPORT_IN_PROGRESS_KEY)).toBe(false);
    });
});

describe('damaged assets noted for the next start', () => {
    const storage = () => {
        const items = new Map<string, string>();
        return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } };
    };
    const damaged = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `img_${i}`, locations: [], reason: 'damaged' as const }));

    it('round-trips the list once, and nothing is stored when nothing was skipped', () => {
        const store = storage();
        saveRestoreDamagedAssets([], store);
        expect(store.items.size).toBe(0);
        expect(readRestoreDamagedAssets(store)).toBeNull();
        saveRestoreDamagedAssets(damaged(2), store);
        expect(readRestoreDamagedAssets(store)).toEqual({ total: 2, items: damaged(2) });
        clearRestoreDamagedAssets(store);
        expect(readRestoreDamagedAssets(store)).toBeNull();
    });

    it('keeps the real count but only the first 200 entries', () => {
        const store = storage();
        saveRestoreDamagedAssets(damaged(1500), store);
        const read = readRestoreDamagedAssets(store)!;
        expect(read.total).toBe(1500);
        expect(read.items).toHaveLength(200);
    });

    it('keeps the names of custom apps that need a newer version, with or without damaged pictures', () => {
        const store = storage();
        saveRestoreDamagedAssets([], store, ['邮件']);
        expect(readRestoreDamagedAssets(store)).toEqual({ total: 0, items: [], outdatedApps: ['邮件'] });
        saveRestoreDamagedAssets(damaged(1), store, ['邮件']);
        expect(readRestoreDamagedAssets(store)).toEqual({ total: 1, items: damaged(1), outdatedApps: ['邮件'] });
    });

    it('ignores unreadable content and a full storage instead of throwing', () => {
        const store = storage();
        store.items.set(RESTORE_DAMAGED_ASSETS_KEY, '{not json');
        expect(readRestoreDamagedAssets(store)).toBeNull();
        expect(() => saveRestoreDamagedAssets(damaged(1), { setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } })).not.toThrow();
    });

    it('is shared by every user space, so it is still readable after migrating in as a new user', () => {
        expect(isSharedSpaceKey(RESTORE_DAMAGED_ASSETS_KEY)).toBe(true);
        // 「导入中」标记是按空间存的：中断时还没切换空间，重启后仍在原空间里。
        expect(isSharedSpaceKey(IMPORT_IN_PROGRESS_KEY)).toBe(false);
    });
});
