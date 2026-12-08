import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { createCustomAppStorage } from './storage';
import { STORAGE_DEFAULT_QUOTA_BYTES, STORAGE_KEY_MAX_LENGTH, STORAGE_VALUE_MAX_BYTES, STORAGE_WRITES_PER_WINDOW, STORAGE_WRITE_WINDOW_MS } from './limits';
import type { InstalledCustomApp } from './types';

let nextId = 0;
/** 每条用例用自己的 App 标识，共用一个库也互不影响。 */
const freshId = () => `test.app-${++nextId}`;
const open = (appId = freshId(), quota = STORAGE_DEFAULT_QUOTA_BYTES) => ({ appId, storage: createCustomAppStorage(appId, quota) });
const errorOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (error: Error) => error.message);

afterEach(() => { vi.restoreAllMocks(); });

describe('sully.storage 读写', () => {
  it('写进去的值原样读回，没有的键读到 null', async () => {
    const { storage } = open();
    const value = { name: '小明', tags: ['a', 'b'], n: 1.5, ok: true, none: null };
    await storage.call('storage.set', ['profile', value]);
    expect(await storage.call('storage.get', ['profile'])).toEqual(value);
    expect(await storage.call('storage.get', ['missing'])).toBeNull();
    await storage.call('storage.remove', ['profile']);
    expect(await storage.call('storage.get', ['profile'])).toBeNull();
    expect(await storage.call('storage.keys', [])).toEqual([]);
  });

  it('两个 App 用同一个键互不可见，keys 和 clear 只管自己那一份', async () => {
    // 第二个标识是第一个的前缀加后缀，按范围取数时不能把它算进来。
    const a = open('demo');
    const b = open('demo.extra');
    await a.storage.call('storage.set', ['k', 'A 的值']);
    await b.storage.call('storage.set', ['k', 'B 的值']);
    await b.storage.call('storage.set', ['only-b', 1]);
    expect(await a.storage.call('storage.get', ['k'])).toBe('A 的值');
    expect(await b.storage.call('storage.get', ['k'])).toBe('B 的值');
    expect(await a.storage.call('storage.keys', [])).toEqual(['k']);
    expect(await b.storage.call('storage.keys', [])).toEqual(['k', 'only-b']);

    await a.storage.call('storage.clear', []);
    expect(await a.storage.call('storage.keys', [])).toEqual([]);
    expect(await b.storage.call('storage.get', ['k'])).toBe('B 的值');
    expect(await b.storage.call('storage.keys', [])).toEqual(['k', 'only-b']);
    expect(await a.storage.call('storage.usage', [])).toEqual({ used: 0, quota: STORAGE_DEFAULT_QUOTA_BYTES });
  });

  it('用量已经超过配额（配额被调小）时，改小或不变的写入照常放行，变大的仍被拒', async () => {
    const appId = freshId();
    const forty = 'x'.repeat(40); // 每条 43 字节
    const roomy = createCustomAppStorage(appId, 1000);
    await roomy.call('storage.set', ['a', forty]);
    await roomy.call('storage.set', ['b', forty]);
    const { storage } = open(appId, 50);
    expect(await storage.call('storage.usage', [])).toEqual({ used: 86, quota: 50 });

    await storage.call('storage.set', ['a', 'x'.repeat(10)]);
    await storage.call('storage.set', ['a', 'y'.repeat(10)]);
    expect(await storage.call('storage.usage', [])).toEqual({ used: 56, quota: 50 });
    expect(await errorOf(storage.call('storage.set', ['a', 'x'.repeat(11)]))).toBe('quota_exceeded');
    expect(await errorOf(storage.call('storage.set', ['c', 1]))).toBe('quota_exceeded');
    expect(await storage.call('storage.get', ['a'])).toBe('y'.repeat(10));
    expect(await storage.call('storage.usage', [])).toEqual({ used: 56, quota: 50 });
  });

  it('超配额被拒，旧值和用量都不变；覆盖写按差额记账', async () => {
    const { appId, storage } = open(freshId(), 100);
    const forty = 'x'.repeat(40); // JSON 带两个引号，值 42 字节，加键 1 字节
    await storage.call('storage.set', ['a', forty]);
    await storage.call('storage.set', ['b', forty]);
    expect(await storage.call('storage.usage', [])).toEqual({ used: 86, quota: 100 });

    expect(await errorOf(storage.call('storage.set', ['c', forty]))).toBe('quota_exceeded');
    expect(await errorOf(storage.call('storage.set', ['a', 'x'.repeat(57)]))).toBe('quota_exceeded');
    expect(await storage.call('storage.get', ['a'])).toBe(forty);
    expect(await storage.call('storage.get', ['c'])).toBeNull();
    expect(await storage.call('storage.usage', [])).toEqual({ used: 86, quota: 100 });

    // a 从 43 字节缩到 13 字节，腾出的空间够再写一条。
    await storage.call('storage.set', ['a', 'x'.repeat(10)]);
    await storage.call('storage.set', ['c', forty]);
    expect(await storage.call('storage.usage', [])).toEqual({ used: 99, quota: 100 });
    await storage.call('storage.remove', ['b']);
    expect(await storage.call('storage.usage', [])).toEqual({ used: 56, quota: 100 });
    // 新实例从库里重新算，和内存里的账对得上。
    expect(await createCustomAppStorage(appId, 100).call('storage.usage', [])).toEqual({ used: 56, quota: 100 });
  });

  it('键按 UTF-8 字节记进用量', async () => {
    const { storage } = open();
    await storage.call('storage.set', ['中文键', '值']);
    // 键 9 字节，值 "值" 带引号 5 字节
    expect(await storage.call('storage.usage', [])).toMatchObject({ used: 14 });
  });

  it('单条按 UTF-8 字节数限大小，不按字符数', async () => {
    const { storage } = open(freshId(), STORAGE_VALUE_MAX_BYTES * 2);
    const wide = '中'.repeat(Math.ceil(STORAGE_VALUE_MAX_BYTES / 3)); // 字符数远小于上限，字节数超过
    expect(wide.length).toBeLessThan(STORAGE_VALUE_MAX_BYTES);
    expect(await errorOf(storage.call('storage.set', ['big', wide]))).toBe('value_too_large');
    expect(await storage.call('storage.get', ['big'])).toBeNull();
  });

  it('键不合规时拒绝', async () => {
    const { storage } = open();
    for (const key of ['', 123, null, undefined, { toString: () => 'k' }, 'k'.repeat(STORAGE_KEY_MAX_LENGTH + 1)]) {
      expect(await errorOf(storage.call('storage.set', [key, 1])), String(key)).toBe('invalid_key');
      expect(await errorOf(storage.call('storage.get', [key])), String(key)).toBe('invalid_key');
      expect(await errorOf(storage.call('storage.remove', [key])), String(key)).toBe('invalid_key');
    }
    await storage.call('storage.set', ['k'.repeat(STORAGE_KEY_MAX_LENGTH), 1]);
    expect(await storage.call('storage.keys', [])).toEqual(['k'.repeat(STORAGE_KEY_MAX_LENGTH)]);
  });

  it('序列化不了的值拒绝，库里不留东西', async () => {
    const { storage } = open();
    const circular: any = {}; circular.self = circular;
    for (const value of [undefined, () => 1, Symbol('s'), BigInt(10), circular]) {
      expect(await errorOf(storage.call('storage.set', ['k', value]))).toBe('not_serializable');
    }
    expect(await storage.call('storage.keys', [])).toEqual([]);
  });

  it('名单外的方法和不像样的参数一律拒绝', async () => {
    const { storage } = open();
    for (const method of ['storage.drop', 'chat.recent', '__proto__', 'constructor', 42 as any]) {
      expect(await errorOf(storage.call(method, []))).toBe('unknown_method');
    }
    expect(await errorOf(storage.call('storage.get', 'k' as any))).toBe('invalid_key');
  });

  it('写入频率超限就拒绝，过了窗口恢复', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { storage } = open();
    for (let i = 0; i < STORAGE_WRITES_PER_WINDOW; i++) await storage.call('storage.remove', ['nothing']);
    expect(await errorOf(storage.call('storage.set', ['k', 1]))).toBe('rate_limited');
    expect(await errorOf(storage.call('storage.clear', []))).toBe('rate_limited');
    // 读不受限
    expect(await storage.call('storage.get', ['k'])).toBeNull();
    now += STORAGE_WRITE_WINDOW_MS;
    await storage.call('storage.set', ['k', 1]);
    expect(await storage.call('storage.get', ['k'])).toBe(1);
  });

  it('并发的写按顺序执行，用量不会被写乱', async () => {
    const { appId, storage } = open(freshId(), 1000);
    await Promise.all(Array.from({ length: 20 }, (_, i) => storage.call('storage.set', [`k${i % 5}`, 'v'.repeat(i)])));
    const fromDb = await DB.getCustomAppDataUsage(appId);
    expect(await storage.call('storage.usage', [])).toEqual({ used: fromDb, quota: 1000 });
  });
});

describe('卸载', () => {
  it('deleteCustomApp 把包和它的数据一起删掉，别的 App 不受影响', async () => {
    const app = (id: string): InstalledCustomApp => ({
      id, source: 'file', installedAt: 1, updatedAt: 1, disabled: false, code: 'sully.storage', icon: '',
      manifest: { id, name: '小明的记账本', version: '1.0.0', author: '小明', description: '', api: 1, permissions: [], modelPurposes: [] },
    });
    const gone = open('ledger');
    const kept = open('ledger.backup');
    await DB.saveCustomApp(app('ledger'));
    await DB.saveCustomApp(app('ledger.backup'));
    await gone.storage.call('storage.set', ['k', 1]);
    await kept.storage.call('storage.set', ['k', 2]);

    await DB.deleteCustomApp('ledger');
    expect(await DB.getCustomApp('ledger')).toBeUndefined();
    expect(await DB.listCustomAppDataKeys('ledger')).toEqual([]);
    expect(await DB.getCustomAppDataUsage('ledger')).toBe(0);
    expect(await DB.getCustomApp('ledger.backup')).toEqual(app('ledger.backup'));
    expect(await kept.storage.call('storage.get', ['k'])).toBe(2);
  });
});
