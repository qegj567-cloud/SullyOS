import { describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { stripBackupImages } from './backupExport';
import type { CustomAppDataRecord, InstalledCustomApp } from './customApps/types';

const ICON = 'data:image/png;base64,iVBORw0KGgo=';

const app: InstalledCustomApp = {
    id: 'demo.ledger', source: 'file', installedAt: 10, updatedAt: 20, disabled: false, storageQuotaBytes: 2 * 1024 * 1024,
    code: 'const note = "data:image/png;base64,AAAA"; sully.storage.set("k", note);',
    icon: ICON,
    manifest: { id: 'demo.ledger', name: '记账本', version: '1.0.0', author: '小明', description: '', api: 1, permissions: ['model'], modelPurposes: [{ id: 'sum', label: '总结本月账单', trigger: 'user' }] },
};
const record = (key: string, value: unknown): CustomAppDataRecord => {
    const text = JSON.stringify(value);
    return { appId: app.id, key, value: text, size: new TextEncoder().encode(key + text).length, updatedAt: 30 };
};
// 内容是 data:image 的字符串存进去带着引号，文字备份的剥图规则碰不到它。
const rows = [record('cover', ICON), record('list', [{ title: '早餐', amount: 12 }])];

describe('自定义 App 的单用户备份', () => {
    it('exportFullData → JSON → importFullData 后包和数据原样回来', async () => {
        await DB.saveCustomApp(app);
        for (const row of rows) await DB.putCustomAppData(row);
        const exported = JSON.parse(JSON.stringify(await DB.exportFullData()));
        expect(exported.customApps).toEqual([app]);
        expect(exported.customAppData).toEqual(rows);

        await DB.deleteCustomApp(app.id);
        expect(await DB.getCustomApps()).toEqual([]);
        await DB.importFullData(exported);

        expect(await DB.getCustomApp(app.id)).toEqual(app);
        expect(await DB.getCustomAppData(app.id, 'cover')).toEqual(rows[0]);
        expect(await DB.listCustomAppDataKeys(app.id)).toEqual(['cover', 'list']);
        expect(await DB.getCustomAppDataUsage(app.id)).toBe(rows[0].size + rows[1].size);
    });

    it('媒体包只给已装的 App 补图标：代码和更新过的数据不动，没装的 App 不建出来', async () => {
        await DB.saveCustomApp(app);
        for (const row of rows) await DB.putCustomAppData(row);
        // 文字包恢复：图标被清空。
        const text = JSON.parse(JSON.stringify(await DB.exportFullData()));
        text.collaborationBackupMode = 'text_only';
        text.customApps = stripBackupImages(text.customApps);
        await DB.importFullData(text);
        expect((await DB.getCustomApp(app.id))!.icon).toBe('');

        // 之后 App 又写了新数据；媒体包里即使夹带了旧的包和数据，也只认图标。
        const fresh = record('fresh', '恢复文字包之后才写的');
        await DB.putCustomAppData(fresh);
        await DB.importFullData({
            collaborationBackupMode: 'media_only',
            customAppIcons: [{ id: app.id, icon: ICON }, { id: 'not.installed', icon: ICON }],
            customApps: [{ ...app, code: '旧代码' }],
            customAppData: [record('cover', '旧数据')],
        } as any);

        expect(await DB.getCustomApp(app.id)).toEqual(app);
        expect(await DB.getCustomApp('not.installed')).toBeUndefined();
        expect(await DB.listCustomAppDataKeys(app.id)).toEqual(['cover', 'fresh', 'list']);
        expect(await DB.getCustomAppData(app.id, 'cover')).toEqual(rows[0]);
        expect(await DB.getCustomAppData(app.id, 'fresh')).toEqual(fresh);
    });

    it('用户换过图标的 App：文字包清空两张图，媒体包把用户选的和包里原来的一起补回来', async () => {
        const customized = { ...app, id: 'demo.customized', icon: 'data:image/png;base64,MINE', packageIcon: ICON };
        await DB.saveCustomApp(customized);
        const text = JSON.parse(JSON.stringify(await DB.exportFullData()));
        text.collaborationBackupMode = 'text_only';
        text.customApps = stripBackupImages(text.customApps);
        await DB.importFullData(text);
        expect(await DB.getCustomApp(customized.id)).toMatchObject({ icon: '', packageIcon: '' });

        await DB.importFullData({
            collaborationBackupMode: 'media_only',
            customAppIcons: [{ id: customized.id, icon: customized.icon, packageIcon: ICON }],
        } as any);
        expect(await DB.getCustomApp(customized.id)).toEqual(customized);
    });

    it('文字备份的剥图规则只清空图标，代码和数据的 value 不受影响', () => {
        const strippedApp = stripBackupImages(app);
        expect(strippedApp.icon).toBe('');
        expect(strippedApp.code).toBe(app.code);
        expect(strippedApp.manifest).toEqual(app.manifest);
        for (const row of rows) expect(stripBackupImages(row)).toEqual(row);
    });
});

// v75 有两种来历：正式开发线上的库只补了桌面组件的索引，自定义 App 的测试站点在 v75 只建了两张表。
// 升到 v76 时两种都要补齐，所以建表和建索引都只看「有没有」，不看 oldVersion。
describe('主库从两种 v75 升到 v76', () => {
    const widgetIndexes = [['courses', 'widgetDigest'], ['games', 'widgetDigest'], ['guidebook', 'charId_lastPlayedAt'], ['memory_nodes', 'charId_pinnedUntil']] as const;
    const seeds: Record<string, (db: IDBDatabase) => void> = {
        '只有组件索引': db => {
            db.createObjectStore('courses', { keyPath: 'id' }).createIndex('widgetDigest', 'widgetDigest');
            db.createObjectStore('games', { keyPath: 'id' }).createIndex('widgetDigest', 'widgetDigest');
            db.createObjectStore('guidebook', { keyPath: 'id' }).createIndex('charId_lastPlayedAt', ['charId', 'lastPlayedAt']);
            const nodes = db.createObjectStore('memory_nodes', { keyPath: 'id' });
            nodes.createIndex('charId', 'charId');
            nodes.createIndex('charId_pinnedUntil', ['charId', 'pinnedUntil']);
        },
        '只有自定义 App 的两张表': db => {
            for (const name of ['courses', 'games', 'guidebook']) db.createObjectStore(name, { keyPath: 'id' });
            db.createObjectStore('memory_nodes', { keyPath: 'id' }).createIndex('charId', 'charId');
            db.createObjectStore('custom_apps', { keyPath: 'id' }).put(app);
            db.createObjectStore('custom_app_data', { keyPath: ['appId', 'key'] }).put(rows[0]);
        },
    };
    it.each(Object.keys(seeds))('%s的 v75 库升级后两张表和四个索引都在，已有数据不丢', async seed => {
        const { IDBFactory } = await import('fake-indexeddb');
        const factory = new IDBFactory();
        vi.stubGlobal('indexedDB', factory);
        try {
            await new Promise<void>((resolve, reject) => {
                const request = factory.open('AetherOS_Data', 75);
                request.onupgradeneeded = () => seeds[seed](request.result);
                request.onsuccess = () => { request.result.close(); resolve(); };
                request.onerror = () => reject(request.error);
            });
            vi.resetModules();
            const { DB: freshDB, openDB } = await import('./db');
            const db = await openDB();
            try {
                expect(db.version).toBe(76);
                expect(Array.from(db.objectStoreNames)).toEqual(expect.arrayContaining(['custom_apps', 'custom_app_data']));
                for (const [store, index] of widgetIndexes) expect(Array.from(db.transaction(store).objectStore(store).indexNames)).toContain(index);
                if (seed === '只有自定义 App 的两张表') {
                    expect(await freshDB.getCustomApp(app.id)).toEqual(app);
                    expect(await freshDB.getCustomAppData(app.id, 'cover')).toEqual(rows[0]);
                }
                await freshDB.saveCustomApp({ ...app, id: 'after.upgrade' });
                expect(await freshDB.getCustomApp('after.upgrade')).toBeTruthy();
            } finally { db.close(); }
        } finally {
            vi.unstubAllGlobals();
            vi.resetModules();
        }
    });
});
