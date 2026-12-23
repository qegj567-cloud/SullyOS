// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Settings from '../apps/Settings';
import { markBackupDone } from './backupReminder';

// OSContext 是 5000 行的 Provider，没法直接跑；这里在语法树上检查调用顺序，不依赖缩进或文本位置。
const osContextSource = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
const dbSource = readFileSync(path.resolve(__dirname, './db.ts'), 'utf8');
const sourceFile = ts.createSourceFile('OSContext.tsx', osContextSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const findVariable = (name: string): ts.Expression => {
    let found: ts.Expression | undefined;
    const visit = (node: ts.Node) => {
        if (!found && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) found = node.initializer;
        else ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    expect(found, name).toBeDefined();
    return found!;
};
const calleeName = (call: ts.CallExpression) => {
    const callee = call.expression;
    return ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : callee.getText(sourceFile);
};
const callsIn = (root: ts.Node, name: string) => {
    const found: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && calleeName(node) === name) found.push(node);
        ts.forEachChild(node, visit);
    };
    visit(root);
    return found;
};
const insideProperty = (node: ts.Node, property: string) => {
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name) && parent.name.text === property) return true;
    }
    return false;
};

describe('single-space export store list', () => {
    const allStores = (findVariable('allStores') as ts.ArrayLiteralExpression).elements
        .filter(ts.isStringLiteral).map(element => element.text);
    const fieldByStore = Object.fromEntries((findVariable('backupArrayFieldByStore') as ts.ObjectLiteralExpression).properties
        .filter(ts.isPropertyAssignment)
        .map(property => [property.name.getText(sourceFile), (property.initializer as ts.StringLiteral).text]));

    it('exports xhs_owned_posts under the field the importer restores', () => {
        expect(allStores).toContain('xhs_owned_posts');
        expect(fieldByStore.xhs_owned_posts).toBe('xhsOwnedPosts');
        expect(dbSource).toContain('clearAndAdd(STORE_XHS_OWNED_POSTS, data.xhsOwnedPosts');
    });

    it('exports custom apps under the fields the importer restores; only the package row goes through image handling', () => {
        expect(fieldByStore.custom_apps).toBe('customApps');
        expect(fieldByStore.custom_app_data).toBe('customAppData');
        expect(fieldByStore.custom_app_writes).toBe('customAppWrites');
        expect(allStores).toContain('custom_app_writes');
        expect(dbSource).toContain('const rows = await loaded(data.customAppWrites)');
        expect(dbSource).toContain('clearAndAdd(STORE_CUSTOM_APP_WRITES,');
        expect(dbSource).toContain('const rows = await loaded(data.customApps)');
        expect(dbSource).toContain("clearAndAdd(STORE_CUSTOM_APPS, apps, '自定义 App', true)");
        expect(dbSource).toContain('const rows = await loaded(data.customAppData)');
        expect(dbSource).toContain('clearAndAdd(STORE_CUSTOM_APP_DATA,');
        const noImageStores = ((findVariable('noImageStores') as ts.NewExpression).arguments![0] as ts.ArrayLiteralExpression).elements
            .filter(ts.isStringLiteral).map(element => element.text);
        expect(noImageStores).toContain('custom_app_data');
        // 写入记录里的内容原文是 App 给的，可能以 data:image 开头，文字包不能把它清空
        expect(noImageStores).toContain('custom_app_writes');
        expect(noImageStores).not.toContain('custom_apps');
    });

    it('media-only exports carry only custom app icons, under the field the importer patches onto installed apps', () => {
        let mediaStores: string[] | undefined;
        const visit = (node: ts.Node) => {
            if (ts.isBinaryExpression(node) && node.left.getText(sourceFile) === 'storesToProcess' && ts.isArrayLiteralExpression(node.right)) {
                mediaStores = node.right.elements.filter(ts.isStringLiteral).map(element => element.text);
            }
            ts.forEachChild(node, visit);
        };
        visit(findVariable('exportSystem'));
        expect(mediaStores).toContain('custom_apps');
        expect(mediaStores).not.toContain('custom_app_data');
        expect(osContextSource).toContain("storeName === 'custom_apps' && mode === 'media_only' ? 'customAppIcons'");
        expect(dbSource).toContain('loaded(data.customAppIcons)');
    });

    it('media-only exports carry diary photos and theater avatars under their own fields, so older importers never replace whole records', () => {
        expect(osContextSource).toContain("'custom_apps', 'tracker_entries', 'story_theater_masks'];");
        expect(osContextSource).toContain("storeName === 'tracker_entries' && mode === 'media_only' ? 'trackerPhotos'");
        expect(osContextSource).toContain("storeName === 'story_theater_masks' && mode === 'media_only' ? 'storyMaskAvatars'");
    });

    it('only maps stores that are actually exported', () => {
        for (const store of Object.keys(fieldByStore)) expect(allStores, store).toContain(store);
    });
});

describe('last backup time', () => {
    it('is not recorded while packing, only after a cloud upload succeeds', () => {
        expect(callsIn(findVariable('exportSystem'), 'markBackupDone')).toEqual([]);
        const cloud = findVariable('cloudBackupToWebDAV');
        const marks = callsIn(cloud, 'markBackupDone');
        expect(marks).toHaveLength(1);
        let okCheck: ts.IfStatement | undefined;
        const visit = (node: ts.Node) => {
            if (ts.isIfStatement(node) && node.expression.getText(sourceFile) === '!result.ok') okCheck = node;
            ts.forEachChild(node, visit);
        };
        visit(cloud);
        expect(marks[0].getStart()).toBeGreaterThan(okCheck!.getEnd());
        expect(marks[0].getEnd()).toBeLessThan(callsIn(cloud, 'releaseBackupBlob')[0].getStart());
        for (let parent = marks[0].parent; parent !== cloud; parent = parent.parent) expect(ts.isCatchClause(parent)).toBe(false);
    });
});

describe('import-in-progress marker', () => {
    const importSystem = findVariable('importSystem');
    const lastCall = (name: string) => Math.max(...callsIn(importSystem, name).map(call => call.getStart()));
    const firstCall = (name: string) => Math.min(...callsIn(importSystem, name).map(call => call.getStart()));

    it('single-space import starts the marker after every read-only check and before the first write, image store included', () => {
        const begins = callsIn(importSystem, 'beginWrite').filter(call => !insideProperty(call, 'onBeforeWrite'));
        expect(begins).toHaveLength(1);
        const begin = begins[0].getStart();
        for (const check of ['openBackupZip', 'openLegacyBackup', 'assertSupportedSullyBackup', 'readBlobsIndex', 'confirmBackendRestore', 'assertUniqueSpaceCharacters']) {
            expect(callsIn(importSystem, check).length, check).toBeGreaterThan(0);
            expect(begin, check).toBeGreaterThan(lastCall(check));
        }
        for (const write of ['restoreBlobsFromZip', 'importFullData', 'importBackup']) {
            expect(begin, write).toBeLessThan(firstCall(write));
        }
    });

    it('voice files are only restored from the field-read hook, which the pre-write validation pass runs for every field', () => {
        // 钩子在校验那一遍（写库前）和写库轮到 assets 时各跑一次，源码位置说明不了先后；
        // 「缺语音文件在写库前被拒绝」由 backupLegacyRestore.test.ts 的行为测试钉住，这里只钉接线。
        const open = callsIn(importSystem, 'openLegacyBackup')[0];
        const voice = callsIn(importSystem, 'restoreVoiceMessageBlobs');
        expect(voice).toHaveLength(1);
        expect(insideProperty(voice[0], 'onFieldRead')).toBe(true);
        expect(voice[0].getStart()).toBeGreaterThan(open.getStart());
        expect(voice[0].getEnd()).toBeLessThan(open.getEnd());
    });

    it('both user-space paths start the marker from the pre-write hook and clear it after a clean rollback', () => {
        const hooks = findVariable('userSpaceWriteHooks') as ts.ObjectLiteralExpression;
        const property = (name: string) => hooks.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(sourceFile) === name)!;
        expect(callsIn(property('onBeforeWrite'), 'beginWrite')).toHaveLength(1);
        expect(property('onRolledBack').getText(sourceFile)).toContain('importMarker.clear()');
        for (const entry of ['importUserSpaces', 'importLegacyAsIndependentUser']) {
            const calls = callsIn(importSystem, entry);
            expect(calls, entry).toHaveLength(1);
            expect(calls[0].arguments.some(arg => arg.getText(sourceFile).includes('userSpaceWriteHooks')), entry).toBe(true);
        }
    });

    it('multi-space restore hands its step (clearing / writing) to the marker, not only the table and page', () => {
        const hooks = findVariable('userSpaceWriteHooks') as ts.ObjectLiteralExpression;
        const onProgress = hooks.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(sourceFile) === 'onProgress')!;
        expect(onProgress.getText(sourceFile)).toMatch(/stage: p\.stage, current: p\.current/);
    });
});

// 中断留痕的行为（正常结束删、报错删、中途没了留下）由 taskTrace.test.ts 钉住；exportSystem 跑不起来，这里钉它的接线。
describe('interrupt traces', () => {
    it('single-space export opens its trace after the multi-space branch returns and clears it in the outer finally', () => {
        const exportSystem = findVariable('exportSystem');
        const starts = callsIn(exportSystem, 'startStepTrace');
        expect(starts.map(call => call.arguments[0].getText(sourceFile))).toEqual(["'singleExport'"]);
        expect(starts[0].getStart()).toBeGreaterThan(callsIn(exportSystem, 'exportUserSpaces')[0].getStart());
        expect(starts[0].getStart()).toBeLessThan(callsIn(exportSystem, 'createBackupArchive')[0].getStart());
        let outer: ts.TryStatement | undefined;
        const visit = (node: ts.Node) => { if (!outer && ts.isTryStatement(node)) outer = node; else ts.forEachChild(node, visit); };
        visit(exportSystem);
        expect(starts[0].getStart()).toBeGreaterThan(outer!.tryBlock.getStart());
        expect(starts[0].getEnd()).toBeLessThan(outer!.tryBlock.getEnd());
        expect(outer!.finallyBlock?.getText(sourceFile)).toContain('exportTrace?.clear()');
    });

    it('startup reads every leftover trace through one call', () => {
        expect(callsIn(sourceFile, 'collectStartupTraceReports')).toHaveLength(1);
        expect(callsIn(sourceFile, 'consumeExportTrace')).toHaveLength(0);
    });
});

describe('backup package reading', () => {
    const importSystem = findVariable('importSystem');

    it('restore opens the package with the on-demand reader, never by loading the whole file through JSZip', () => {
        expect(callsIn(importSystem, 'loadAsync')).toEqual([]);
        expect(callsIn(importSystem, 'loadJSZip')).toEqual([]);
        const opens = callsIn(importSystem, 'openBackupZip');
        expect(opens).toHaveLength(1);
        expect(opens[0].arguments.map(arg => arg.getText(sourceFile))).toEqual(['fileOrJson']);
        // 多空间包和旧格式包读的都是这一个读取器。
        for (const entry of ['importUserSpaces', 'openLegacyBackup']) {
            expect(callsIn(importSystem, entry)[0].arguments[0].getText(sourceFile), entry).toBe('loadedZip');
        }
    });

    it('zip.js stays out of the main bundle: the reader module is only imported dynamically or for types', () => {
        const staticImports = sourceFile.statements.filter(ts.isImportDeclaration)
            .filter(node => (node.moduleSpecifier as ts.StringLiteral).text.endsWith('/backupZipReader'));
        for (const node of staticImports) expect(node.importClause?.isTypeOnly).toBe(true);
        const dynamic = callsIn(importSystem, 'import').filter(call => call.arguments[0].getText(sourceFile).includes('backupZipReader'));
        expect(dynamic).toHaveLength(1);
    });

    it('closes the reader when the restore ends, whether it succeeded or failed', () => {
        let closesInFinally = 0;
        const visit = (node: ts.Node) => {
            if (ts.isTryStatement(node) && node.finallyBlock) closesInFinally += callsIn(node.finallyBlock, 'close').length;
            ts.forEachChild(node, visit);
        };
        visit(importSystem);
        expect(closesInFinally).toBe(1);
    });

    it('judges the format by the file header, not by the file name', () => {
        expect(callsIn(importSystem, 'detectBackupFileKind').map(call => call.arguments[0].getText(sourceFile))).toEqual(['fileOrJson']);
        expect(callsIn(importSystem, 'endsWith')).toEqual([]);
        expect(callsIn(findVariable('importAppearancePreset'), 'isZipFile')).toHaveLength(1);
        // 云端下载落盘的文件原样交给恢复入口，不先读进内存。
        const cloud = findVariable('cloudRestoreFromWebDAV');
        expect(cloud.getText(sourceFile)).toContain('backup.blob instanceof File');
        expect(callsIn(cloud, 'importSystem')).toHaveLength(1);
    });

    it('skipped pictures are noted from both picture steps, with one shared file-still-readable guard for assets/*', () => {
        const restore = callsIn(importSystem, 'restoreBlobsFromZip')[0];
        expect(restore.arguments[3].getText(sourceFile)).toContain('onDamaged: entry => noteDamagedAsset(entry.id)');
        expect(callsIn(importSystem, 'createDamagedPictureGuard')).toHaveLength(1);
        const assets = callsIn(importSystem, 'restoreAssetFilesInPlace');
        expect(assets).toHaveLength(1);
        expect(assets[0].arguments[2].getText(sourceFile)).toContain('skipDamaged: skipDamagedAsset');
        expect(callsIn(assets[0], 'noteDamagedAsset')).toHaveLength(1);
        // importSystem 里不再自己 catch 图片读取错误，判断都在共用的那一处。
        const catches: ts.CatchClause[] = [];
        const visit = (node: ts.Node) => { if (ts.isCatchClause(node)) catches.push(node); ts.forEachChild(node, visit); };
        visit(findVariable('restoreAssetsInPlace'));
        expect(catches).toEqual([]);
    });

    it('stores the skipped-picture list and reloads without waiting for the user', () => {
        const report = findVariable('reportDamagedAssets') as ts.ArrowFunction;
        expect(report.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword) ?? false).toBe(false);
        expect(callsIn(report, 'saveRestoreDamagedAssets')).toHaveLength(1);
        const reports = callsIn(importSystem, 'reportDamagedAssets');
        const reloads = callsIn(importSystem, 'reload').map(call => call.getStart());
        expect(reports).toHaveLength(3);
        expect(reloads).toHaveLength(3);
        reloads.forEach((reload, index) => {
            expect(reports[index].getStart()).toBeLessThan(reload);
            if (index > 0) expect(reports[index].getStart()).toBeGreaterThan(reloads[index - 1]);
            expect(ts.isAwaitExpression(reports[index].parent)).toBe(false);
        });
        // 恢复入口不再接收任何「等用户确认损坏清单」的回调。
        expect(osContextSource).not.toContain('onDamagedAssets');
        expect(readFileSync(path.resolve(__dirname, '../apps/Settings.tsx'), 'utf8')).not.toContain('onDamagedAssets');
    });

    it('keeps the screen awake for the whole restore, cloud download included', () => {
        for (const name of ['importSystem', 'cloudRestoreFromWebDAV']) {
            const body = (findVariable(name) as ts.ArrowFunction).body;
            expect(ts.isCallExpression(body) && calleeName(body), name).toBe('withScreenAwake');
        }
        // 常亮模块动态加载，加载不到就照常执行。
        const awake = findVariable('withScreenAwake');
        expect(callsIn(awake, 'import')[0].arguments[0].getText(sourceFile)).toContain('backupTempFile');
        expect(sourceFile.statements.filter(ts.isImportDeclaration).some(node => (node.moduleSpecifier as ts.StringLiteral).text.endsWith('/backupTempFile'))).toBe(false);
        expect(awake.getText(sourceFile)).toContain('mod ? mod.withScreenWakeLock(task) : task()');
    });

    it('leftover temp files are cleaned once at startup, outside export and restore', () => {
        expect(callsIn(sourceFile, 'cleanupBackupTempFiles')).toHaveLength(1);
        for (const name of ['importSystem', 'exportSystem']) expect(callsIn(findVariable(name), 'cleanupBackupTempFiles')).toEqual([]);
    });
});

const context = vi.hoisted(() => ({
    isDataLoaded: true, // 设置页要等数据读完才渲染
    apiConfig: { baseUrl: '', apiKey: '', model: '' }, theme: {}, realtimeConfig: {}, cloudBackupConfig: {}, characters: [], groups: [], userProfile: {},
    apiPresets: [], availableModels: [], sysOperation: { status: 'idle' }, addToast: vi.fn(), exportSystem: vi.fn(), importSystem: vi.fn(),
}));
const share = vi.hoisted(() => vi.fn());
const rescue = vi.hoisted(() => vi.fn());
vi.mock('./databaseRescueExport', () => ({ exportDamagedDatabaseRescue: rescue }));
vi.mock('../context/OSContext', () => ({ useOS: () => context }));
// 只渲染打开着的弹窗（标题、内容、底部按钮），好点到里面的链接和按钮。
vi.mock('../components/os/Modal', async () => {
    const { createElement: h } = await import('react');
    return { MODAL_PRIMARY_BUTTON_CLASS: '', MODAL_DANGER_BUTTON_CLASS: '', MODAL_SECONDARY_BUTTON_CLASS: '', default: ({ isOpen, title, onClose, children, footer }: { isOpen: boolean; title: string; onClose: () => void; children?: any; footer?: any }) =>
        (isOpen ? h('div', { role: 'dialog' }, h('h3', null, title), h('button', { type: 'button', 'aria-label': '关闭', onClick: onClose }), children, footer) : null) };
});
vi.mock('../components/settings/VersionInfo', () => ({ default: () => null }));
vi.mock('../components/settings/StorageUsagePanel', () => ({ default: () => null }));
vi.mock('../components/settings/ActiveMsgGlobalSettingsModal', () => ({ default: () => null }));
vi.mock('../components/settings/PushVapidSettingsModal', () => ({ PushVapidSettingsModal: () => null }));
vi.mock('../components/settings/ApiCallLogModal', () => ({ default: () => null }));
vi.mock('./avatarModelBackup', () => ({ getAvatarModelBackupInventory: async () => ({ models: [], totalBytes: 0 }) }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: share }));
vi.mock('./backupReminder', async importOriginal => {
    const actual = await importOriginal<typeof import('./backupReminder')>();
    return { ...actual, markBackupDone: vi.fn(actual.markBackupDone) };
});

describe('local export', () => {
    let host: HTMLDivElement, root: Root;
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        vi.stubGlobal('URL', class extends URL {
            static createObjectURL = () => 'blob:backup';
            static revokeObjectURL = vi.fn();
        });
        context.exportSystem.mockResolvedValue(new Blob(['zip']));
        host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    });
    afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    const exportButton = () => Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes('整合导出 (文字+媒体)'))!;
    const confirmExport = async () => {
        const confirmBtn = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === '继续导出')!;
        expect(confirmBtn).toBeTruthy();
        await act(async () => confirmBtn.click());
    };
    const openBackup = async () => {
        await act(async () => root.render(createElement(Settings)));
        const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
        await act(async () => section.querySelector('button')!.click());
    };
    const exportFull = async () => {
        await openBackup();
        await act(async () => exportButton().click());
        await confirmExport();
    };
    const clickManualDownload = async () => {
        const link = Array.from(host.querySelectorAll('a')).find(node => node.textContent?.includes('点击手动下载'))!;
        expect(link).toBeTruthy();
        link.addEventListener('click', event => event.preventDefault(), { once: true }); // jsdom 不支持真的下载
        await act(async () => link.click());
    };

    it.each(['downloaded', 'shared'] as const)('records the backup once the file is handed over (%s)', async outcome => {
        share.mockResolvedValue(outcome);
        const { getBackupReminderState, setBackupReminderIntervalDays, shouldShowBackupReminder } = await import('./backupReminder');
        const tenDaysAgo = Date.now() - 10 * 86400000;
        setBackupReminderIntervalDays(1, tenDaysAgo);
        markBackupDone(tenDaysAgo);
        vi.mocked(markBackupDone).mockClear();
        expect(shouldShowBackupReminder()).toBe(true);
        await exportFull();
        expect(share).toHaveBeenCalledWith(expect.objectContaining({ systemBackup: true }));
        expect(markBackupDone).toHaveBeenCalledOnce();
        expect(host.textContent).toContain('上次备份是在 0 天前');
        const completedAt = getBackupReminderState().lastBackupAt;
        expect(shouldShowBackupReminder(completedAt + 86400000 - 1)).toBe(false);
        expect(shouldShowBackupReminder(completedAt + 86400000)).toBe(true);
    });

    const readError = () => new Error('导出失败', { cause: new DOMException('Failed to read large IndexedDB value', 'UnknownError') });
    const button = (name: string) => [...host.querySelectorAll('button')].find(node => node.textContent === name)!;

    it.each([
        ['整合导出 (文字+媒体)', 'full', 'current', true, true],
        ['纯文字备份', 'text_only', 'all', false, false],
        ['媒体与美化素材', 'media_only', 'current', true, false],
    ] as const)('offers a separate, scoped rescue after %s fails, never marking a partial package as a completed backup', async (label, mode, scope, preference, includeApiKeys) => {
        const analytics = await import('./analytics');
        const track = vi.spyOn(analytics, 'trackEvent');
        const { saveUserSpaces } = await import('./userSpaces');
        const { updateBackupPreferences, readBackupPreferences } = await import('./backupPreferences');
        saveUserSpaces([{ id: 'default', name: '默认用户' }, { id: 'u_2', name: 'private-name' }]);
        const prefs = updateBackupPreferences({ includeApiKeys: preference, includeBackendConnection: true });
        context.exportSystem.mockRejectedValueOnce(readError());
        const blob = new Blob(['rescue']);
        rescue.mockResolvedValueOnce({ blob, fileName: 'private-file.zip', summaryText: '跳过 1 条记录' });
        await openBackup();
        if (scope === 'all') await act(async () => button('所有用户').click());
        await act(async () => (mode === 'full' ? exportButton() : button(label)).click());
        await confirmExport();
        expect(track.mock.calls.filter(call => call[0] === '导出备份失败')).toEqual([['导出备份失败', { mode }]]);
        const dialog = button('生成抢救备份包').closest('[role=dialog]')!;
        expect(dialog.textContent).toContain(scope === 'all' ? '所有用户' : '当前用户');
        expect(dialog.textContent).toContain(includeApiKeys ? '含明文 API 密钥' : '不含 API 密钥');
        expect(dialog.textContent).toContain('不含主动消息 2.0 的后端连接');
        expect(dialog.textContent).toContain('迁入独立用户');
        expect(rescue).not.toHaveBeenCalled();
        await act(async () => button('生成抢救备份包').click());
        expect(rescue).toHaveBeenCalledWith(expect.any(Function), { scope, includeApiKeys });
        expect(dialog.textContent).toContain('跳过 1 条记录');
        expect(share).not.toHaveBeenCalled();
        share.mockResolvedValueOnce('cancelled').mockResolvedValueOnce('downloaded');
        await act(async () => button('保存抢救备份 (.zip)').click());
        expect(dialog.textContent).toContain('已取消保存');
        await act(async () => button('保存抢救备份 (.zip)').click());
        expect(share).toHaveBeenCalledWith({ blob, fileName: 'private-file.zip', nativeChunked: true, shareTitle: 'SullyOS 紧急抢救备份' });
        expect(track.mock.calls.filter(call => call[0].endsWith('数据库抢救备份'))).toEqual([
            ['导出数据库抢救备份', { 结果: '成功' }],
            ['保存数据库抢救备份', { 结果: '取消' }],
            ['保存数据库抢救备份', { 结果: '已下载' }],
        ]);
        expect(JSON.stringify(track.mock.calls)).not.toMatch(/private-|IndexedDB/);
        expect(markBackupDone).not.toHaveBeenCalled();
        expect(readBackupPreferences()).toEqual(prefs);
        await act(async () => dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click());
        expect(host.contains(dialog)).toBe(false);
    });

    it('does not offer rescue for other failures or for a failed handover after a successful export', async () => {
        context.exportSystem.mockRejectedValueOnce(new Error('临时文件写满'));
        await exportFull();
        expect(context.addToast).toHaveBeenCalledWith('临时文件写满', 'error');
        expect(button('生成抢救备份包')).toBeUndefined();
        share.mockRejectedValueOnce(readError());
        await act(async () => exportButton().click());
        await confirmExport();
        expect(button('生成抢救备份包')).toBeUndefined();
        expect(rescue).not.toHaveBeenCalled();
    });

    it('does not record a cancelled save or a failed save', async () => {
        share.mockResolvedValue('cancelled');
        await exportFull();
        // 取消后导出弹窗不能还显示成功的样子；同一次中断只在弹窗里说一次，不再另弹提示条
        expect(document.body.textContent).toContain('备份保存中断');
        expect(document.body.textContent).not.toContain('备份文件已生成');
        expect(Array.from(document.querySelectorAll('a')).some(node => node.textContent?.includes('点击手动下载'))).toBe(true);
        expect(context.addToast).not.toHaveBeenCalledWith('备份保存中断', 'info');
        share.mockRejectedValue(new Error('无法拉起系统文件分享'));
        await act(async () => exportButton().click());
        await confirmExport();
        expect(share).toHaveBeenCalledTimes(2);
        expect(markBackupDone).not.toHaveBeenCalled();
    });

    it('records the manual download link once per export, without doubling a successful share', async () => {
        share.mockResolvedValue('cancelled');
        await exportFull();
        expect(markBackupDone).not.toHaveBeenCalled();
        await clickManualDownload();
        await clickManualDownload();
        expect(markBackupDone).toHaveBeenCalledTimes(1);

        share.mockResolvedValue('downloaded');
        await act(async () => exportButton().click());
        await confirmExport();
        expect(markBackupDone).toHaveBeenCalledTimes(2);
        // 上一次取消留下的未保存样子不能带到这次成功的弹窗上
        expect(document.body.textContent).toContain('备份文件已生成');
        expect(document.body.textContent).not.toContain('备份保存中断');
        await clickManualDownload();
        expect(markBackupDone).toHaveBeenCalledTimes(2);
    });

    it('jumping to restore switches the backup card to the local tab even when cloud is the default', async () => {
        const { requestSettingsFocus } = await import('./settingsNavigation');
        context.cloudBackupConfig = { enabled: true, provider: 'webdav' } as typeof context.cloudBackupConfig;
        const proto = HTMLElement.prototype as { scrollIntoView?: () => void };
        proto.scrollIntoView = () => {}; // jsdom 没有实现
        try {
            await act(async () => root.render(createElement(Settings)));
            expect(host.querySelector('[data-amsg-backup-restore]')).toBeNull();
            await act(async () => requestSettingsFocus('backup'));
            expect(host.querySelector('#settings-backup-tab-local')?.getAttribute('aria-selected')).toBe('true');
            expect(document.activeElement).toBe(host.querySelector('[data-amsg-backup-restore]'));
        } finally {
            context.cloudBackupConfig = {};
            delete proto.scrollIntoView;
        }
    });
});

describe('GitHub 备份连接时的中转询问', () => {
    const source = readFileSync(path.resolve(__dirname, '../apps/Settings.tsx'), 'utf8');
    const handler = source.slice(source.indexOf('const handleTestGithub'), source.indexOf('const handleGithubProxyToggle'));

    it('网页端没开中转时先弹应用内询问，不直接连接', () => {
        const ask = handler.indexOf('setGhRelayAsk(true);');
        expect(ask).toBeGreaterThan(handler.indexOf('!ghUseProxy && !Capacitor.isNativePlatform()'));
        expect(handler.slice(ask, handler.indexOf('await connectGithub(ghUseProxy)'))).toContain('return;');
        expect(handler).not.toContain('window.confirm(');
    });

    it('同意后立即保存中转并连接；取消不连接，说明功能保持关闭', () => {
        const accept = handler.slice(handler.indexOf('const acceptGithubRelay'), handler.indexOf('const declineGithubRelay'));
        expect(accept).toContain('handleGithubProxyToggle(true)');
        expect(accept).toContain('connectGithub(true)');
        const decline = handler.slice(handler.indexOf('const declineGithubRelay'), handler.indexOf('const connectGithub'));
        expect(decline).not.toContain('connectGithub(');
        expect(decline).toContain('保持关闭');
        // 连接和保存都用传进来的线路，不读可能还没更新的勾选状态
        expect(handler.match(/githubUseProxy: useProxy,/g)).toHaveLength(2);
    });
});

describe('standalone model backup', () => {
    it('does not toast success after the share sheet was cancelled', () => {
        const settings = readFileSync(path.resolve(__dirname, '../apps/Settings.tsx'), 'utf8');
        const handler = settings.slice(settings.indexOf('const handleAvatarModelExport'), settings.indexOf('const handleAvatarModelExport') + 1200);
        expect(handler).toMatch(/if \(await deliverStandaloneBackup\([^)]*\) !== 'cancelled'\) \{\s*addToast\(`模型备份已生成/);
    });
});
