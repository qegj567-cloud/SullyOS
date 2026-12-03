import { describe, expect, it } from 'vitest';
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
