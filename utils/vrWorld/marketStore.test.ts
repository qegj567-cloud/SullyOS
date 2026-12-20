import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { FishingCatch } from './fishingMarket';

let db: IDBDatabase;
vi.mock('../db', () => ({ openDB: async () => db }));
const legacy = 'vr_fishing_market_v1';
const market = 'sar_market_v1';
const mirror = 'ls_mirror_v1';
const raw = JSON.stringify({ version: 1, seed: 17, accounts: { user: 300 }, inventory: [], listings: [], requests: [], ledger: [] });

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = new IDBFactory().open('market');
        req.onupgradeneeded = () => {
            for (const name of ['vr_settings', 'assets']) req.result.createObjectStore(name, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

const seedMirror = (value: string) => db.transaction('assets', 'readwrite').objectStore('assets')
    .put({ id: mirror, data: { savedAt: 1, data: { [legacy]: value, os_theme: 'keep' } } });

it.each([false, true])('按原串迁移，移除旧键，保留镜像中的其他项（只剩镜像 %s）', async mirrorOnly => {
    const { initializeMarketStore, marketSnapshot } = await import('./marketStore');
    seedMirror(mirrorOnly ? raw : 'older');
    if (!mirrorOnly) localStorage.setItem(legacy, raw);
    await initializeMarketStore();
    expect(localStorage.getItem(legacy)).toBeNull();
    expect(marketSnapshot(localStorage)).toBe(raw);
    const check = db.transaction(['vr_settings', 'assets']);
    const saved = check.objectStore('vr_settings').get(market);
    const settings = check.objectStore('assets').get(mirror);
    await new Promise(resolve => { check.oncomplete = resolve; });
    expect(saved.result).toEqual({ id: market, raw });
    expect(settings.result.data.data).toEqual({ os_theme: 'keep' });
});

it('事务中断不删除原档，也不偷偷回退到小容量存储；重试后可继续迁入', async () => {
    const store = await import('./marketStore');
    localStorage.setItem(legacy, raw);
    seedMirror(raw);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(store.initializeMarketStore()).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(localStorage.getItem(legacy)).toBe(raw);
    expect(() => store.marketSnapshot(localStorage)).toThrow('IndexedDB 存储空间不足');
    expect(await store.readMarketForBackup()).toBe(raw);
    expect(localStorage.getItem(legacy)).toBe(raw);
    expect(() => store.marketSnapshot(localStorage)).toThrow('IndexedDB 存储空间不足');
    put.mockRestore();
    await store.initializeMarketStore();
    expect(store.marketSnapshot(localStorage)).toBe(raw);
});

it('迁入后旧键不可读不影响使用，数据库写满也不会提前更新余额', async () => {
    localStorage.setItem(legacy, raw);
    await (await import('./marketStore')).initializeMarketStore();
    vi.resetModules();
    const store = await import('./marketStore');
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    await store.initializeMarketStore();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
        throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(store.updateMarketRaw(() => 'changed')).rejects.toThrow('IndexedDB 存储空间不足');
    expect(store.marketSnapshot(localStorage)).toBe(raw);
    expect(await store.readMarketRaw()).toBe(raw);
});

it('localStorage 拒绝一切写入时，钓鱼和商城仍写入 IndexedDB，重开后读到最新档', async () => {
    localStorage.setItem(legacy, raw);
    const writes = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
    });
    const store = await import('./marketStore');
    await store.initializeMarketStore();
    const M = await import('./fishingMarket');
    const { drawSARModuleWithPayment } = await import('./sarCommerce');
    const { readSARGachaState } = await import('./sarGacha');
    const caught: FishingCatch = {
        id: 'first', speciesId: 'glass-minnow', ownerId: 'user', ownerName: '我', caughtAt: Date.now(),
        weather: 'rain', weatherLabel: '雨', weatherSource: 'simulated', sizeCm: 20, quality: 1,
    };
    await M.mutateFishingMarket(state => M.addCatchToState(state, caught));
    const draw = (requestId: string) => drawSARModuleWithPayment('story', { requestId, maxCost: 90, random: () => 0 });
    await draw('free');
    await Promise.all([draw('paid'), draw('paid')]);
    const saved = M.readFishingMarketState();
    expect(saved.accounts.user).toBe(210);
    expect(saved.inventory).toContainEqual(caught);
    expect(saved.ledger.filter(e => e.id === 'paid')).toHaveLength(1);
    expect(readSARGachaState()).toEqual(saved.sarCommerce!.gacha);
    expect(writes.mock.calls.map(([key]) => key)).not.toContain(legacy);
    vi.resetModules();
    await (await import('./marketStore')).initializeMarketStore();
    expect((await import('./fishingMarket')).readFishingMarketState()).toEqual(saved);
});

it('两个页面从同一个最新值依次结算，失败的变更不会污染已提交快照', async () => {
    const a = await import('./marketStore');
    vi.resetModules();
    const b = await import('./marketStore');
    localStorage.setItem(legacy, '0');
    await Promise.all([a.initializeMarketStore(), b.initializeMarketStore()]);
    const increment = (s: string | null) => String(Number(s) + 1);
    await Promise.all([a.updateMarketRaw(increment), b.updateMarketRaw(increment)]);
    expect(await a.readMarketRaw()).toBe('2');
    await expect(a.updateMarketRaw(() => { throw Error('拒绝重复付款'); })).rejects.toThrow('拒绝重复付款');
    expect(a.marketSnapshot(localStorage)).toBe('2');
    expect(await b.readMarketRaw()).toBe('2');
});

it('损坏原串可抢救，不允许当作新档覆盖；明确清空后旧镜像不会复活', async () => {
    const store = await import('./marketStore');
    const { mutateFishingMarket } = await import('./fishingMarket');
    localStorage.setItem(legacy, '{broken');
    await store.initializeMarketStore();
    await expect(mutateFishingMarket(s => s)).rejects.toThrow('没有覆盖');
    expect(await store.readMarketRaw()).toBe('{broken');
    await store.updateMarketRaw(() => null);
    seedMirror(raw);
    vi.resetModules();
    expect(await (await import('./marketStore')).readMarketRaw()).toBeNull();
});
