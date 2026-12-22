import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB, openDB } from './db';
import { migrateLegacyAssetDocuments } from './legacyDocumentMigration';
import { migrateLegacyVRApi } from './vrWorld/vrApi';

const room = 'room_custom_assets';
const bank = 'bank_custom_furniture_assets_v1';
const assets = JSON.stringify([{ id: 'a', visibility: 'public', image: 'test' }]);
const bg = 'spark_user_bg';
const profile = 'spark_social_profile';
const config = { baseUrl: 'https://example.invalid', model: 'model', apiKey: 'key' };
const log = [{ room: '大厅', ts: 100 }];
const oldApi = 'vr_world_api', oldLog = 'vr_world_api_log';

beforeEach(async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['assets', 'vr_settings'], 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        for (const id of [room + '_list', bank, bg, profile]) tx.objectStore('assets').delete(id);
        for (const id of ['api', 'apilog']) tx.objectStore('vr_settings').delete(id);
    });
});
afterEach(() => {
    vi.restoreAllMocks();
    for (const key of [room, bank, bg, profile, oldApi, oldLog]) localStorage.removeItem(key);
});

it('旧房间素材已具备 id、可见性及图片时也会入库，备份前可补齐其余旧资产', async () => {
    const original = { [room]: assets, [bank]: assets, [bg]: 'data:image/png;base64,AA==', [profile]: '{"name":"甲"}' };
    for (const [key, raw] of Object.entries(original)) localStorage.setItem(key, raw);
    await migrateLegacyAssetDocuments(room);
    expect(await DB.getAsset(room + '_list')).toBe(assets);
    expect(localStorage.getItem(room)).toBeNull();
    expect(localStorage.getItem(bank)).toBe(assets);
    await migrateLegacyAssetDocuments();
    for (const key of [bank, bg, profile] as const) {
        expect(await DB.getAsset(key)).toBe(original[key]);
        expect(localStorage.getItem(key)).toBeNull();
    }
});

it('已有新资产以及损坏的原文都不被覆盖', async () => {
    await DB.saveAsset(room + '_list', '[]');
    localStorage.setItem(room, assets);
    localStorage.setItem(profile, '{');
    localStorage.setItem(bank, '[null]');
    await migrateLegacyAssetDocuments();
    expect(await DB.getAsset(room + '_list')).toBe('[]');
    expect(await DB.getAsset(bank)).toBeNull();
    expect(localStorage.getItem(room)).toBe(assets);
    expect(localStorage.getItem(profile)).toBe('{');
    expect(localStorage.getItem(bank)).toBe('[null]');
});

it('事务中途写满时一份也不删，重试后只清掉未被其他页面修改的原值', async () => {
    localStorage.setItem(room, assets);
    localStorage.setItem(bank, assets);
    const add = IDBObjectStore.prototype.add;
    const fault = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function(this: IDBObjectStore, row, key) {
        if (row.id === bank) throw new DOMException('storage full', 'QuotaExceededError');
        return add.call(this, row, key);
    });
    await expect(migrateLegacyAssetDocuments()).rejects.toThrow();
    expect(localStorage.getItem(room)).toBe(assets);
    expect(localStorage.getItem(bank)).toBe(assets);
    expect(await DB.getAsset(room + '_list')).toBeNull();
    fault.mockImplementation(function(this: IDBObjectStore, row, key) {
        if (row.id === bank) localStorage.setItem(bank, '[]');
        return add.call(this, row, key);
    });
    await migrateLegacyAssetDocuments();
    expect(localStorage.getItem(room)).toBeNull();
    expect(localStorage.getItem(bank)).toBe('[]');
});

it('旧彼方配置与记录均可恢复，重复、并发读取不重复写入', async () => {
    localStorage.setItem(oldApi, JSON.stringify(config));
    localStorage.setItem(oldLog, JSON.stringify(log));
    await Promise.all([migrateLegacyVRApi(), migrateLegacyVRApi()]);
    expect(await DB.getVRApiConfig()).toEqual(config);
    expect(await DB.getVRApiLog()).toEqual(log);
    expect(localStorage.getItem(oldApi)).toBeNull();
    expect(localStorage.getItem(oldLog)).toBeNull();
});

it('彼方的新配置或已主动清空的记录优先，旧值不强行覆盖，也不擅自删除', async () => {
    localStorage.setItem(oldApi, JSON.stringify(config));
    localStorage.setItem(oldLog, JSON.stringify(log));
    const latest = { ...config, model: 'latest' };
    await DB.saveVRApiConfig(latest);
    await DB.clearVRApiLog();
    await migrateLegacyVRApi();
    expect(await DB.getVRApiConfig()).toEqual(latest);
    expect(await DB.getVRApiLog()).toEqual([]);
    await DB.saveVRApiConfig(null);
    await migrateLegacyVRApi();
    expect(await DB.getVRApiConfig()).toBeNull();
    expect(localStorage.getItem(oldApi)).toBe(JSON.stringify(config));
    expect(localStorage.getItem(oldLog)).toBe(JSON.stringify(log));
});

it('写入抛错时交出原始原因，旧值留着下次再迁', async () => {
    localStorage.setItem(bank, assets);
    const full = new DOMException('full', 'QuotaExceededError');
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => { throw full; });
    await expect(migrateLegacyAssetDocuments()).rejects.toBe(full);
    expect(localStorage.getItem(bank)).toBe(assets);
});
