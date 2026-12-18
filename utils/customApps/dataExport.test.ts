import { describe, expect, it } from 'vitest';
import { DB } from '../db';
import { buildCustomAppDataExport } from './dataExport';
import { createCustomAppStorage } from './storage';
import { STORAGE_DEFAULT_QUOTA_BYTES } from './limits';

describe('导出一个 App 自己存的数据', () => {
  it('只导这个 App 名下的键值，值解开成原来的样子；文件名不带 App 的名字', async () => {
    await createCustomAppStorage('test.export-a', STORAGE_DEFAULT_QUOTA_BYTES).call('storage.set', ['notes', [{ text: '小明的第一笔' }]]);
    await createCustomAppStorage('test.export-a', STORAGE_DEFAULT_QUOTA_BYTES).call('storage.set', ['count', 3]);
    await createCustomAppStorage('test.export-b', STORAGE_DEFAULT_QUOTA_BYTES).call('storage.set', ['other', '别的 App']);
    const manifest = { id: 'test.export-a', name: '../小明/记账', version: '1.0.0' } as never;
    const { blob, fileName } = await buildCustomAppDataExport({ id: 'test.export-a', manifest }, Date.UTC(2026, 11, 16, 4));
    const parsed = JSON.parse(await blob.text());
    expect(parsed.data).toEqual({ notes: [{ text: '小明的第一笔' }], count: 3 });
    expect(parsed.app).toEqual({ id: 'test.export-a', name: '../小明/记账', version: '1.0.0' });
    expect(fileName).toMatch(/^SullyOS-App数据-\d{8}\.json$/);
    expect(await DB.listCustomAppDataKeys('test.export-a')).toHaveLength(2);
  });
});
