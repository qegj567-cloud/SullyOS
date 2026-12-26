import { describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { stripBackupImages } from './backupExport';
import type { CustomAppDataRecord, CustomAppWriteRecord, InstalledCustomApp } from './customApps/types';
import { readLegacyFullData } from '../test/fixtures/legacyBackupWriter';

const ICON = 'data:image/png;base64,iVBORw0KGgo=';

const app: InstalledCustomApp = {
    id: 'demo.ledger', source: 'file', installedAt: 10, updatedAt: 20, disabled: false, storageQuotaBytes: 2 * 1024 * 1024,
    code: 'const note = "data:image/png;base64,AAAA"; sully.storage.set("k", note);',
    icon: ICON,
    manifest: { id: 'demo.ledger', name: '记账本', version: '1.0.0', author: '小明', description: '', api: 1, permissions: ['model'], requiredPermissions: [], modelPurposes: [{ id: 'sum', label: '总结本月账单', trigger: 'user' }] },
};
const record = (key: string, value: unknown): CustomAppDataRecord => {
    const text = JSON.stringify(value);
    return { appId: app.id, key, value: text, size: new TextEncoder().encode(key + text).length, updatedAt: 30 };
};
// 内容是 data:image 的字符串存进去带着引号，文字备份的剥图规则碰不到它。
const rows = [record('cover', ICON), record('list', [{ title: '早餐', amount: 12 }])];
// 写入记录的内容原文是 App 给的，可以是任何文字，包括 data:image 开头的。
const writeRecord: CustomAppWriteRecord = {
    id: 'write-1', appId: app.id, appName: '记账本', purposeId: 'say', purposeLabel: '替你说一句', target: 'chat.text', trigger: 'user',
    asked: true, createdAt: 40, content: ICON, characterId: 'c1', effects: [{ kind: 'message', id: '7' }],
};

describe('自定义 App 的单用户备份', () => {
    it('exportFullData → JSON → importFullData 后包、数据和写入记录原样回来', async () => {
        await DB.saveCustomApp(app);
        for (const row of rows) await DB.putCustomAppData(row);
        await DB.saveCustomAppWrite(writeRecord);
        const exported = JSON.parse(JSON.stringify(await readLegacyFullData()));
        expect(exported.customApps).toEqual([app]);
        expect(exported.customAppData).toEqual(rows);
        expect(exported.customAppWrites).toEqual([writeRecord]);

        // 卸载连写入记录一起删
        await DB.deleteCustomApp(app.id);
        expect(await DB.getCustomApps()).toEqual([]);
        expect(await DB.getCustomAppWrites(app.id)).toEqual([]);
        await DB.importFullData(exported);

        expect(await DB.getCustomApp(app.id)).toEqual(app);
        expect(await DB.getCustomAppWrites(app.id)).toEqual([writeRecord]);
        expect(await DB.getCustomAppData(app.id, 'cover')).toEqual(rows[0]);
        expect(await DB.listCustomAppDataKeys(app.id)).toEqual(['cover', 'list']);
        expect(await DB.getCustomAppDataUsage(app.id)).toBe(rows[0].size + rows[1].size);
    });

    it('媒体包只给已装的 App 补图标：代码和更新过的数据不动，没装的 App 不建出来', async () => {
        await DB.saveCustomApp(app);
        for (const row of rows) await DB.putCustomAppData(row);
        // 文字包恢复：图标被清空。
        const text = JSON.parse(JSON.stringify(await readLegacyFullData()));
        text.collaborationBackupMode = 'text_only';
        text.customApps = stripBackupImages(text.customApps);
        await DB.importFullData(structuredClone(text));
        expect((await DB.getCustomApp(app.id))!.icon, '本机的图标留着').toBe(ICON);
        await DB.deleteCustomApp(app.id);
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

    it('媒体包换了包里的图标：存着的指纹作废、记回未审，等拉到名单重新核对', async () => {
        const checked = { ...app, id: 'demo.checked', manifest: { ...app.manifest, id: 'demo.checked' }, icon: '', source: 'reviewed' as const, fingerprint: 'a'.repeat(64) };
        await DB.saveCustomApp(checked);
        await DB.importFullData({ collaborationBackupMode: 'media_only', customAppIcons: [{ id: checked.id, icon: ICON }] } as any);
        const saved = await DB.getCustomApp(checked.id);
        expect(saved).toMatchObject({ icon: ICON, source: 'file' });
        expect(saved).not.toHaveProperty('fingerprint');
    });

    it('用户换过图标的 App：文字包清空两张图，媒体包把用户选的和包里原来的一起补回来', async () => {
        const customized = { ...app, id: 'demo.customized', manifest: { ...app.manifest, id: 'demo.customized' }, icon: 'data:image/png;base64,MINE', packageIcon: ICON };
        await DB.saveCustomApp(customized);
        const text = JSON.parse(JSON.stringify(await readLegacyFullData()));
        text.collaborationBackupMode = 'text_only';
        text.customApps = stripBackupImages(text.customApps);
        await DB.importFullData(structuredClone(text));
        expect(await DB.getCustomApp(customized.id)).toMatchObject({ icon: customized.icon, packageIcon: ICON });
        await DB.deleteCustomApp(customized.id);
        await DB.importFullData(text);
        expect(await DB.getCustomApp(customized.id)).toMatchObject({ icon: '', packageIcon: '' });

        await DB.importFullData({
            collaborationBackupMode: 'media_only',
            customAppIcons: [{ id: customized.id, icon: customized.icon, packageIcon: ICON }],
        } as any);
        expect(await DB.getCustomApp(customized.id)).toEqual(customized);
    });

    it('恢复时清洗包里的行：逐次询问、写入不再询问和更新后的留底都不带回来、上限夹回档位、来源记成文件，manifest 不合法的连同数据和写入记录不入库', async () => {
        const broken = { ...app, id: 'demo.broken', manifest: { ...app.manifest, id: 'demo.broken', api: 999 } };
        const onOutdatedCustomApps = vi.fn();
        await DB.importFullData({
            customApps: [
                { ...app, source: 'reviewed', grants: { characters: ['c1'], modelNoAsk: true, writeNoAsk: ['say|c1'] }, heldGrants: { grants: { characters: ['c2'] } }, modelLimits: { autoPerDay: 1e9, autoWritePerDay: 1e9 } },
                broken,
            ],
            customAppData: [rows[0], { ...rows[1], appId: broken.id }],
            customAppWrites: [writeRecord, { ...writeRecord, id: 'write-broken', appId: broken.id }],
        } as any, { onOutdatedCustomApps });
        expect(onOutdatedCustomApps.mock.calls).toEqual([[['记账本']]]); // 要求更新版本应用的报给恢复流程去提示
        expect(await DB.getCustomApps()).toEqual([{ ...app, grants: { characters: ['c1'] }, modelLimits: { autoPerDay: 200, autoWritePerDay: 100 } }]);
        expect(await DB.listCustomAppDataKeys(app.id)).toEqual(['cover']);
        expect(await DB.listCustomAppDataKeys(broken.id)).toEqual([]);
        expect(await DB.getCustomAppWrites(app.id)).toEqual([writeRecord]);
        expect(await DB.getCustomAppWrites(broken.id)).toEqual([]);
    });

    it('文字备份的剥图规则只清空图标，代码和数据的 value 不受影响', () => {
        const strippedApp = stripBackupImages(app);
        expect(strippedApp.icon).toBe('');
        expect(strippedApp.code).toBe(app.code);
        expect(strippedApp.manifest).toEqual(app.manifest);
        for (const row of rows) expect(stripBackupImages(row)).toEqual(row);
    });
});

// 自定义 App 的两张表有几种来历：正式开发线上的 v75 库只补了桌面组件的索引；自定义 App 的测试站点在 v75 只建了两张表，
// 后来又有测试设备装着带这两张表的 v76 库，没有开发线 v76 的日程索引和 v78 的跟练动作本。
// 升到 v79 时都要补齐，所以建表和建索引都只看「有没有」，不看 oldVersion。v80 加的写入记录表同理。
describe('主库从几种旧库升到 v80', () => {
    const widgetIndexes = [['courses', 'widgetDigest'], ['games', 'widgetDigest'], ['guidebook', 'charId_lastPlayedAt'], ['memory_nodes', 'charId_pinnedUntil']] as const;
    const seedWidgetIndexes = (db: IDBDatabase) => {
        db.createObjectStore('courses', { keyPath: 'id' }).createIndex('widgetDigest', 'widgetDigest');
        db.createObjectStore('games', { keyPath: 'id' }).createIndex('widgetDigest', 'widgetDigest');
        db.createObjectStore('guidebook', { keyPath: 'id' }).createIndex('charId_lastPlayedAt', ['charId', 'lastPlayedAt']);
        const nodes = db.createObjectStore('memory_nodes', { keyPath: 'id' });
        nodes.createIndex('charId', 'charId');
        nodes.createIndex('charId_pinnedUntil', ['charId', 'pinnedUntil']);
    };
    const seedCustomAppTables = (db: IDBDatabase) => {
        db.createObjectStore('custom_apps', { keyPath: 'id' }).put(app);
        db.createObjectStore('custom_app_data', { keyPath: ['appId', 'key'] }).put(rows[0]);
    };
    const seeds: Record<string, { version: number; seed: (db: IDBDatabase) => void; hasApp: boolean }> = {
        'v75 只有组件索引': { version: 75, seed: seedWidgetIndexes, hasApp: false },
        'v75 只有自定义 App 的两张表': {
            version: 75,
            hasApp: true,
            seed: db => {
                for (const name of ['courses', 'games', 'guidebook']) db.createObjectStore(name, { keyPath: 'id' });
                db.createObjectStore('memory_nodes', { keyPath: 'id' }).createIndex('charId', 'charId');
                seedCustomAppTables(db);
            },
        },
        'v76 有组件索引和自定义 App 的两张表': {
            version: 76,
            hasApp: true,
            seed: db => {
                seedWidgetIndexes(db);
                db.createObjectStore('tasks', { keyPath: 'id' });
                db.createObjectStore('anniversaries', { keyPath: 'id' });
                seedCustomAppTables(db);
            },
        },
        'v79 有写入记录表、没有 appId 索引': {
            version: 79,
            hasApp: true,
            seed: db => {
                seedWidgetIndexes(db);
                for (const name of ['tasks', 'anniversaries']) db.createObjectStore(name, { keyPath: 'id' }).createIndex('appointmentCharId', 'appointmentCharId');
                seedCustomAppTables(db);
                db.createObjectStore('custom_app_writes', { keyPath: 'id' }).put(writeRecord);
            },
        },
    };
    it.each(Object.keys(seeds))('%s，升级后各张表和索引都在，已有数据不丢', async name => {
        const { version, seed, hasApp } = seeds[name];
        const { IDBFactory } = await import('fake-indexeddb');
        const factory = new IDBFactory();
        vi.stubGlobal('indexedDB', factory);
        try {
            await new Promise<void>((resolve, reject) => {
                const request = factory.open('AetherOS_Data', version);
                request.onupgradeneeded = () => seed(request.result);
                request.onsuccess = () => { request.result.close(); resolve(); };
                request.onerror = () => reject(request.error);
            });
            vi.resetModules();
            const { DB: freshDB, openDB } = await import('./db');
            const db = await openDB();
            try {
                expect(db.version).toBe(82);
                expect(Array.from(db.objectStoreNames)).toEqual(expect.arrayContaining(['custom_apps', 'custom_app_data', 'custom_app_writes', 'workout_routines']));
                expect(Array.from(db.transaction('custom_app_writes').objectStore('custom_app_writes').indexNames)).toContain('appId');
                for (const [store, index] of widgetIndexes) expect(Array.from(db.transaction(store).objectStore(store).indexNames)).toContain(index);
                for (const store of ['tasks', 'anniversaries']) expect(Array.from(db.transaction(store).objectStore(store).indexNames)).toContain('appointmentCharId');
                if (hasApp) {
                    expect(await freshDB.getCustomApp(app.id)).toEqual(app);
                    expect(await freshDB.getCustomAppData(app.id, 'cover')).toEqual(rows[0]);
                }
                await freshDB.saveCustomApp({ ...app, id: 'after.upgrade' });
                expect(await freshDB.getCustomApp('after.upgrade')).toBeTruthy();
                if (name.startsWith('v79')) expect(await freshDB.getCustomAppWrites(app.id)).toEqual([writeRecord]);
            } finally { db.close(); }
        } finally {
            vi.unstubAllGlobals();
            vi.resetModules();
        }
    });
});
