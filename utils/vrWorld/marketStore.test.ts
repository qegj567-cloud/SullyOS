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

it('人造气候只按最新存档扣次，写入失败保留原原因，整合和文字备份都还原解锁与额度', async () => {
    localStorage.setItem(legacy, raw);
    const store = await import('./marketStore');
    await store.initializeMarketStore();
    const M = await import('./fishingMarket');
    const { changeFishingClimate, unlockFishingClimate } = await import('./fishingClimate');
    const { collectSARBackup, restoreSARBackup, sarTextBackup } = await import('./sarBackup');
    const unlocked = await M.mutateFishingMarket(unlockFishingClimate);
    const expected = { day: unlocked.fishingClimate!.day, remaining: 2 };
    const change = (kind: 'fog' | 'rain' | 'storm') => M.mutateFishingMarket(s => changeFishingClimate(s, kind, expected));
    const failure = new Error('quota test');
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw failure; });
    await expect(change('fog')).rejects.toBe(failure);
    expect(M.readFishingMarketState().fishingClimate?.used).toBe(0);
    const twoTabs = await Promise.allSettled([change('rain'), change('storm')]);
    expect(twoTabs.map(r => r.status)).toEqual(['fulfilled', 'rejected']);
    const saved = await collectSARBackup();
    for (const backup of [saved, sarTextBackup(saved)]) {
        await store.updateMarketRaw(() => null);
        await restoreSARBackup(JSON.parse(JSON.stringify(backup)), { replaceMissing: true });
        expect(M.readFishingMarketState().fishingClimate).toEqual({ kind: 'rain', day: expected.day, used: 1 });
    }
});

it('只读视图在彼方打开时复用，写入、恢复和离开彼方都不会留下可读旧档', async () => {
    localStorage.setItem(legacy, raw);
    const store = await import('./marketStore');
    await store.initializeMarketStore();
    const M = await import('./fishingMarket');
    const release = M.retainFishingMarketView();
    const first = M.readFishingMarketView();
    expect(M.readFishingMarketView()).toBe(first);
    const draft = M.readFishingMarketState();
    draft.accounts.user = 7;
    expect(first.accounts.user).toBe(300);
    await M.mutateFishingMarket(s => ({ ...s, accounts: { user: 120 } }));
    expect(M.readFishingMarketView().accounts.user).toBe(120);
    expect(first.accounts.user).toBe(300);
    await store.updateMarketRaw(() => '{broken');
    expect(() => M.readFishingMarketView()).toThrow(/无法读取/);
    await store.updateMarketRaw(() => raw);
    const restored = M.readFishingMarketView();
    expect(restored.accounts.user).toBe(300);
    release();
    expect(M.readFishingMarketView()).not.toBe(restored);
});

it('重复进入布告板只读，新增钱包、换日和到期挂单仍会持久化', async () => {
    const store = await import('./marketStore');
    await store.initializeMarketStore();
    const M = await import('./fishingMarket');
    const user = { id: 'user', name: '小雨', kind: 'user' as const };
    const actors = [user, { id: 'a', name: 'A', kind: 'character' as const }];
    const old = M.ensureMarketDay(M.ensureActorAccounts(M.createFishingMarketState(12), [user]), Date.now()-2*M.MARKET_DAY_MS);
    const listing = M.createListing(old, user, null, 10, '留言', Date.now()-2*M.MARKET_DAY_MS, '旧挂单');
    await M.saveFishingMarketState(listing);
    const release = M.retainFishingMarketView();
    await M.openFishingMarket(actors);
    const current = M.readFishingMarketView();
    expect(current.accounts.a).toBeGreaterThan(0);
    expect(current.priceDate).not.toBe(old.priceDate);
    expect(current.listings[0].status).toBe('expired');
    const parse = vi.spyOn(JSON, 'parse');
    const serialize = vi.spyOn(JSON, 'stringify');
    const opened = await M.openFishingMarket(actors);
    const parses = parse.mock.calls.filter(([s]) => typeof s === 'string' && s.includes('"inventory"')).length;
    const writes = serialize.mock.calls.filter(([o]) => o?.inventory && o.ledger).length;
    parse.mockRestore();
    serialize.mockRestore();
    expect(opened).toBe(current);
    expect([parses, writes]).toEqual([0,0]);
    release();
});

it('仓库、模块商店和扭蛋机重复进入不重存，换日、解锁和其他窗口新增的收藏仍会落库', async () => {
    const store = await import('./marketStore');
    await store.initializeMarketStore();
    const M = await import('./fishingMarket');
    const { ensureSARWarehouse, ensureSARCommerce } = await import('./sarCommerce');
    const release = M.retainFishingMarketView();
    const actors = [{ id: 'user', name: '小雨', kind: 'user' as const }];
    const first = await ensureSARWarehouse(actors, false);
    const view = M.readFishingMarketView();
    const { readSARGachaState } = await import('./sarGacha');
    const { readSARModuleShopState } = await import('./sarModuleShop');
    const parse = vi.spyOn(JSON, 'parse');
    const chips = readSARGachaState();
    const offers = readSARModuleShopState();
    const fullReads = parse.mock.calls.filter(([s]) => typeof s === 'string' && s.includes('"ledger"')).length;
    parse.mockRestore();
    expect(fullReads).toBe(0);
    chips.collection['story-01'] = 7;
    offers.market.offerIds.length = 0;
    expect(view.sarCommerce!.gacha.collection).toEqual({});
    expect(view.sarCommerce!.moduleShop.market.offerIds.length).toBeGreaterThan(0);
    const stringify = vi.spyOn(JSON, 'stringify');
    const again = await ensureSARWarehouse(actors, false);
    const shop = await ensureSARCommerce();
    const writes = stringify.mock.calls.filter(([o]) => o?.inventory && o.ledger).length;
    stringify.mockRestore();
    expect(writes).toBe(0);
    expect(again.inventory).toBe(view.inventory);
    expect(shop.market.inventory).toBe(view.inventory);
    expect(shop.shop.market).toEqual(first.sarCommerce!.moduleShop.market);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    await ensureSARCommerce(localStorage, tomorrow);
    expect(M.readFishingMarketState().sarCommerce!.moduleShop.market.dayKey).not.toBe(shop.shop.market.dayKey);
    const other = M.readFishingMarketState();
    other.sarCommerce!.gacha.collection['story-01'] = 2;
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('vr_settings', 'readwrite');
        tx.objectStore('vr_settings').put({ id: market, raw: JSON.stringify(other) });
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
    await ensureSARWarehouse(actors, true);
    const saved = M.readFishingMarketState();
    expect(saved.sarCommerce!.moduleShop.market.dayKey).toBe(shop.shop.market.dayKey);
    expect(saved.sarFamiliarity?.unlocks).toContain('titles');
    expect(saved.sarCollection?.actors.user.chips).toContain('story-01');
    release();
});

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
