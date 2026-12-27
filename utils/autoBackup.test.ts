import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
    freeBytes: 10 * 1024 * 1024 * 1024,
    folders: [] as string[],
    background: [] as Array<'begin' | 'end'>,
    files: new Map<string, number>(),
    events: [] as Array<{ name: string; data?: Record<string, unknown> }>,
    backupDone: 0,
}));
const exportCalls = vi.hoisted(() => [] as Array<[string, Record<string, unknown>]>);
// useAutoBackupExport 只从 OSContext 拿 exportSystem，这里换成记录参数的假实现。
vi.mock('../context/OSContext', () => ({
    useOS: () => ({ exportSystem: async (mode: string, options: Record<string, unknown>) => { exportCalls.push([mode, options]); return { path: 'x', size: 1 }; } }),
}));
vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
vi.mock('./analytics', () => ({ trackEvent: (name: string, data?: Record<string, unknown>) => native.events.push({ name, data }) }));
vi.mock('./backupReminder', () => ({ markBackupDone: () => { native.backupDone++; } }));
vi.mock('@capacitor/core', () => ({
    registerPlugin: () => ({
        freeSpace: async () => ({ bytes: native.freeBytes }),
        prepareFolder: async ({ path }: { path: string }) => { native.folders.push(path); },
        beginBackgroundTask: async () => { native.background.push('begin'); },
        endBackgroundTask: async () => { native.background.push('end'); },
    }),
}));
vi.mock('@capacitor/filesystem', () => ({
    Directory: { Documents: 'DOCUMENTS' },
    Filesystem: {
        readdir: async ({ path }: { path: string }) => ({
            files: [...native.files.entries()]
                .filter(([p]) => p.startsWith(`${path}/`))
                .map(([p, size]) => ({ name: p.slice(path.length + 1), type: 'file', size })),
        }),
        deleteFile: async ({ path }: { path: string }) => { native.files.delete(path); },
    },
}));

import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { useAutoBackupExport } from '../hooks/useAutoBackup';
import { isAutoBackupRunning, listAutoBackupFiles, runAutoBackup, settleInterruptedAutoBackup, type ExportToNativeFile } from './autoBackup';
import { AUTO_BACKUP_KEY, readAutoBackupState, writeAutoBackupState } from './autoBackupState';
import { withSharedAssetLock } from './sharedAssetLock';

const MB = 1024 * 1024;
const folder = (name: string) => `自动备份/${name}`;
/** 假导出：在指定位置「写出」一个文件；可以卡住等测试放行，卡住期间收到中止就按导出那样抛出。 */
function fakeExport(size = 5 * MB) {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let hold = false;
    const exportToFile: ExportToNativeFile = async (target, signal) => {
        if (hold) await Promise.race([gate, new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))]);
        signal.throwIfAborted();
        native.files.set(target.path, size);
        return { path: target.path, size };
    };
    return { exportToFile, holdUntilReleased: () => { hold = true; }, release: () => release() };
}

beforeEach(() => {
    localStorage.removeItem(AUTO_BACKUP_KEY);
    native.freeBytes = 10 * 1024 * MB;
    native.folders = [];
    native.background = [];
    native.files.clear();
    native.events = [];
    native.backupDone = 0;
});

describe('跑一次自动备份', () => {
    it('成功：写进自动备份文件夹，记成功、推进「该备份啦」，删掉超出份数的旧文件和残留，其他文件不动', async () => {
        writeAutoBackupState({ keep: 2 });
        native.files.set(folder('SullyOS-自动备份-20261201-090000.zip'), 1);
        native.files.set(folder('SullyOS-自动备份-20261202-090000.zip'), 1);
        native.files.set(folder('SullyOS-自动备份-20261203-090000.zip.partial'), 1);
        native.files.set(folder('我自己放的.zip'), 1);

        const result = await runAutoBackup(fakeExport().exportToFile, '自动');

        expect(result).toBe('成功');
        expect(native.folders).toEqual(['自动备份']);
        expect(native.background).toEqual(['begin', 'end']);
        expect(native.backupDone).toBe(1);
        const names = (await listAutoBackupFiles()).map(f => f.name);
        expect(names).toHaveLength(2);
        expect(names[1]).toBe('SullyOS-自动备份-20261202-090000.zip');
        expect(native.files.has(folder('我自己放的.zip'))).toBe(true);
        expect(native.files.has(folder('SullyOS-自动备份-20261203-090000.zip.partial'))).toBe(false);
        const state = readAutoBackupState();
        expect(state).toMatchObject({ lastResult: '成功', lastSize: 5 * MB, runningSince: undefined });
        expect(state.lastSuccessAt).toBeGreaterThan(0);
        expect(native.events).toEqual([{ name: '自动备份', data: { 结果: '成功', 触发: '自动', 大小: '<50MB' } }]);
    });

    it('没到点不跑；「立即备份」不看间隔', async () => {
        writeAutoBackupState({ lastSuccessAt: Date.now() - 1000, lastResult: '成功' });
        expect(await runAutoBackup(fakeExport().exportToFile, '自动')).toBeNull();
        expect(await runAutoBackup(fakeExport().exportToFile, '立即备份')).toBe('成功');
    });

    it('可用空间不够：不导出，记「空间不足」，不推进「该备份啦」', async () => {
        native.freeBytes = 100 * MB;
        const exporter = vi.fn(fakeExport().exportToFile);
        expect(await runAutoBackup(exporter, '自动')).toBe('空间不足');
        expect(exporter).not.toHaveBeenCalled();
        expect(native.backupDone).toBe(0);
        expect(readAutoBackupState().lastResult).toBe('空间不足');
    });

    it('导出失败记「失败」，冷却期内不再自动重试', async () => {
        const failing: ExportToNativeFile = async () => { throw new Error('写坏了'); };
        expect(await runAutoBackup(failing, '自动')).toBe('失败');
        expect(native.backupDone).toBe(0);
        expect(await runAutoBackup(fakeExport().exportToFile, '自动')).toBeNull();
    });

    it('同一时间只跑一次：连着触发拿到的是同一次', async () => {
        const exporter = fakeExport();
        exporter.holdUntilReleased();
        const first = runAutoBackup(exporter.exportToFile, '自动');
        const second = runAutoBackup(exporter.exportToFile, '立即备份');
        expect(second).toBe(first);
        expect(isAutoBackupRunning()).toBe(true);
        exporter.release();
        expect(await first).toBe('成功');
        expect(isAutoBackupRunning()).toBe(false);
    });

    it('有人要独占共享素材锁（导入、一键优化、删图）：正在跑的自动备份立刻中止，记「中断」，独占操作不用等它', async () => {
        const exporter = fakeExport();
        exporter.holdUntilReleased();
        const run = runAutoBackup(exporter.exportToFile, '自动');
        await new Promise(resolve => setTimeout(resolve, 0));
        const exclusive = withSharedAssetLock('exclusive', async () => 'done');
        expect(await run).toBe('中断');
        expect(await exclusive).toBe('done');
        expect(readAutoBackupState().lastResult).toBe('中断');
        expect(native.backupDone).toBe(0);
    });

    it('上次跑到一半 App 被关掉：下次启动补记「中断」', () => {
        writeAutoBackupState({ runningSince: Date.now() - 60_000 });
        settleInterruptedAutoBackup();
        expect(readAutoBackupState()).toMatchObject({ lastResult: '中断', runningSince: undefined });
        expect(native.events).toEqual([{ name: '自动备份', data: { 结果: '中断', 触发: '上次没跑完' } }]);
    });
});

it('带不带后端连接和 API 密钥不在自动备份里写死，交给 exportSystem 按用户的两个开关', async () => {
    let exportToFile: ExportToNativeFile | undefined;
    const Probe = () => { exportToFile = useAutoBackupExport(); return null; };
    renderToString(createElement(Probe));
    await exportToFile!({ path: '自动备份/a.zip' }, new AbortController().signal);
    expect(exportCalls).toHaveLength(1);
    const [mode, options] = exportCalls[0];
    expect(mode).toBe('full');
    expect(options).toMatchObject({ userScope: 'all', nativeFile: { path: '自动备份/a.zip' } });
    expect(options).not.toHaveProperty('includeBackendConnection');
    expect(options).not.toHaveProperty('includeApiKeys');
});
