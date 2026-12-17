// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StorageUsagePanel from '../components/settings/StorageUsagePanel';
import { DB } from './db';
import { runBlobGc } from './blobGc';
import * as storageOptimize from './storageOptimize';

const largeValueError = () => new DOMException('Failed to read large IndexedDB value', 'UnknownError');

function failedRead<T>(tx: IDBTransaction, error: DOMException): IDBRequest<T> {
    const request = { error } as IDBRequest<T>;
    queueMicrotask(() => {
        request.onerror?.(new Event('error'));
        tx.abort();
    });
    return request;
}

function failAssetBatch(error = largeValueError()) {
    const original = IDBObjectStore.prototype.getAll;
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, query, count) {
        return this.name === 'assets' ? failedRead<any[]>(this.transaction, error) : original.call(this, query, count);
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('资源引用扫描遇到 IndexedDB 大记录读取失败', () => {
    const records = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, data: 'blobref:img_' + id }));

    it('按原页大小从上一页末键后逐条重读，直到完整读完表尾', async () => {
        await DB.putStoreRows('assets', records);
        failAssetBatch();
        const first = await DB.getStoreRowsPage('assets', null, 2);
        expect(first).toEqual({ rows: records.slice(0, 2), lastKey: 'b' });
        const second = await DB.getStoreRowsPage('assets', first.lastKey, 2);
        expect(second).toEqual({ rows: records.slice(2, 4), lastKey: 'd' });
        expect(await DB.getStoreRowsPage('assets', second.lastKey, 2)).toEqual({ rows: records.slice(4), lastKey: 'e' });
        expect(await DB.getStoreRowsPage('assets', 'e', 2)).toEqual({ rows: [], lastKey: null });
    });

    it('中间一条仍不可读时拒绝整页，孤图清理不删任何图片', async () => {
        await DB.putStoreRows('assets', records);
        await DB.putBlobAsset('img_orphan', new Blob(['keep']));
        vi.stubGlobal('navigator', { locks: { query: async () => ({
            held: [{ name: 'sully-user-space-session:default', clientId: 'here' }],
        }) } });
        failAssetBatch();
        const unreadable = largeValueError();
        const original = IDBObjectStore.prototype.get;
        vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
            return this.name === 'assets' && key === 'c'
                ? failedRead(this.transaction, unreadable) : original.call(this, key);
        });
        await expect(DB.getStoreRowsPage('assets', null, 5)).rejects.toBe(unreadable);
        const remove = vi.spyOn(DB, 'deleteUnreferencedBlobAssets');
        expect(await runBlobGc({ minAgeMs: 0 })).toMatchObject({ aborted: true, deleted: 0 });
        expect(remove).not.toHaveBeenCalled();
    });

    it('其他错误照常抛出，不逐条重试', async () => {
        const error = new DOMException('unrelated', 'UnknownError');
        failAssetBatch(error);
        const single = vi.spyOn(IDBObjectStore.prototype, 'get');
        await expect(DB.getStoreRowsPage('assets', null, 5)).rejects.toBe(error);
        expect(single).not.toHaveBeenCalled();
    });
});

it('优化失败明确提示先保留本机数据，其他错误仍原样展示', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(storageOptimize, 'optimizeResourceStorage')
        .mockRejectedValueOnce(largeValueError())
        .mockRejectedValueOnce(new Error('另一项存储维护正在进行'));
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(StorageUsagePanel)));
        const optimize = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '一键优化')!;
        await act(async () => optimize.click());
        expect(host.textContent).toMatch(/关闭其他糯米机页面后重试.*备份与恢复.*不要清理本机数据/);
        expect(host.textContent).not.toContain('Failed to read large IndexedDB value');
        await act(async () => optimize.click());
        expect(host.textContent).toContain('另一项存储维护正在进行');
        expect(host.textContent).not.toContain('优化已停止');
    } finally {
        act(() => root.unmount());
    }
});
