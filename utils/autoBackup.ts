/**
 * 自动备份：把整份备份不出声地写进 App 的 Documents/自动备份，留最近几份。设计见 docs/auto-backup.md。
 *
 * 这一版只有 iOS 安装包有。原生的部分（可用空间、后台续时、建文件夹）在
 * ios/App/App/AutoBackupPlugin.swift；以后给安卓做，补一个同名插件、放开 isAutoBackupSupported 即可，
 * 写文件走的 @capacitor/filesystem 两边都有。
 */
import { registerPlugin } from '@capacitor/core';
import type { NativeBackupFile, NativeBackupFileTarget } from './backupArchiveWriter';
import { markBackupDone } from './backupReminder';
import { trackEvent } from './analytics';
import { IS_IOS_PACKAGE } from './iosPackage';
import { yieldToExclusiveLease } from './sharedAssetLock';
import {
    AUTO_BACKUP_FOLDER, autoBackupFileName, autoBackupFileTime, autoBackupSizeBucket, isAutoBackupDue,
    isAutoBackupFileName, isStaleAutoBackupPartial, readAutoBackupState, requiredFreeBytes,
    selectExpiredAutoBackups, writeAutoBackupState, type AutoBackupResult,
} from './autoBackupState';

/**
 * 自动备份带不带主动消息 2.0 的后端连接（后台地址、密钥、原用户身份）。
 * 和个人云备份一样带上：这份文件是给这台设备出事时自己恢复用的，不带的话恢复后连不上原来的后台。
 * 想改成不带，把这里改成 false。
 */
export const AUTO_BACKUP_INCLUDE_BACKEND_CONNECTION = true;

interface AutoBackupNativePlugin {
    /** 系统给「重要数据」留的可用空间（字节）。 */
    freeSpace(): Promise<{ bytes: number }>;
    /** 建好 Documents 下的文件夹，并标成不进 iCloud 设备备份。 */
    prepareFolder(options: { path: string }): Promise<void>;
    /** 切到后台时向系统多要一段时间把这次写完。 */
    beginBackgroundTask(): Promise<void>;
    endBackgroundTask(): Promise<void>;
}
const AutoBackupNative = registerPlugin<AutoBackupNativePlugin>('AutoBackup');

export const isAutoBackupSupported = (): boolean => IS_IOS_PACKAGE;

/** 由调用方（拿得到 OSContext 的地方）接上 exportSystem。 */
export type ExportToNativeFile = (target: NativeBackupFileTarget, signal: AbortSignal) => Promise<NativeBackupFile>;
export type AutoBackupTrigger = '自动' | '立即备份';

export interface AutoBackupFileInfo {
    name: string;
    size: number;
    /** 文件名里的本地时间 */
    time: number;
}

let running: Promise<AutoBackupResult> | null = null;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

/** 状态或文件有变化时通知界面。返回注销函数。 */
export function subscribeAutoBackup(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export const isAutoBackupRunning = (): boolean => running !== null;

/** 中止正在跑的那次（用户开始了手动导出、导入这类操作）。没在跑就什么都不做。 */
export function abortAutoBackup(): void {
    controller?.abort(new DOMException('有别的备份或恢复操作开始了，自动备份让路', 'AbortError'));
}

/** 改设置。设置界面和首次设置弹窗共用。 */
export function updateAutoBackupSettings(patch: Partial<Pick<ReturnType<typeof readAutoBackupState>, 'enabled' | 'intervalDays' | 'keep' | 'setupDialogSeen'>>) {
    const next = writeAutoBackupState(patch);
    notify();
    return next;
}

const track = (结果: AutoBackupResult, 触发: AutoBackupTrigger | '上次没跑完', size?: number) =>
    trackEvent('自动备份', { 结果, 触发, ...(结果 === '成功' && size !== undefined ? { 大小: autoBackupSizeBucket(size) } : {}) });

/** 启动时调用一次：上次跑到一半 App 被关掉了，补记一次「中断」。 */
export function settleInterruptedAutoBackup(): void {
    const state = readAutoBackupState();
    if (!state.runningSince || running) return;
    writeAutoBackupState({ runningSince: undefined, lastResult: '中断' });
    track('中断', '上次没跑完');
}

async function readFolder(): Promise<Array<{ name: string; size: number }>> {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    try {
        const { files } = await Filesystem.readdir({ path: AUTO_BACKUP_FOLDER, directory: Directory.Documents });
        return files.filter(f => f.type === 'file').map(f => ({ name: f.name, size: f.size }));
    } catch {
        return []; // 文件夹还没建
    }
}

async function deleteInFolder(names: readonly string[]): Promise<void> {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    for (const name of names) {
        await Filesystem.deleteFile({ path: `${AUTO_BACKUP_FOLDER}/${name}`, directory: Directory.Documents }).catch(error => {
            console.warn('[AutoBackup] 删除旧文件失败', error);
        });
    }
}

/** 文件夹里现有的自动备份，新的在前。只列自动备份命名的文件。 */
export async function listAutoBackupFiles(): Promise<AutoBackupFileInfo[]> {
    if (!isAutoBackupSupported()) return [];
    return (await readFolder())
        .filter(f => isAutoBackupFileName(f.name))
        .map(f => ({ name: f.name, size: f.size, time: autoBackupFileTime(f.name)!.getTime() }))
        .sort((a, b) => b.time - a.time);
}

/**
 * 跑一次。同一时间只跑一次：已经在跑就返回那一次。
 * 自动触发时没到点直接返回 null；「立即备份」不看开关、不看间隔。
 */
export function runAutoBackup(exportToFile: ExportToNativeFile, trigger: AutoBackupTrigger): Promise<AutoBackupResult | null> {
    if (running) return running;
    if (!isAutoBackupSupported()) return Promise.resolve(null);
    if (trigger === '自动' && !isAutoBackupDue(readAutoBackupState(), Date.now())) return Promise.resolve(null);
    const own = new AbortController();
    controller = own;
    running = runOnce(exportToFile, trigger, own).finally(() => {
        running = null;
        if (controller === own) controller = null;
        notify();
    });
    notify();
    return running;
}

async function runOnce(exportToFile: ExportToNativeFile, trigger: AutoBackupTrigger, own: AbortController): Promise<AutoBackupResult> {
    const startedAt = Date.now();
    const state = writeAutoBackupState({ runningSince: startedAt, lastAttemptAt: startedAt });
    // 用户要导入、一键优化、删图时直接让路，不让他们等一份后台备份写完。
    const unregister = yieldToExclusiveLease(own);
    let result: AutoBackupResult;
    let size = 0;
    await AutoBackupNative.beginBackgroundTask().catch(() => undefined);
    try {
        await AutoBackupNative.prepareFolder({ path: AUTO_BACKUP_FOLDER });
        // 上次被关掉时留下的半截文件
        await deleteInFolder((await readFolder()).map(f => f.name).filter(isStaleAutoBackupPartial));
        own.signal.throwIfAborted();
        const { bytes } = await AutoBackupNative.freeSpace();
        if (bytes < requiredFreeBytes(state)) {
            result = '空间不足';
        } else {
            const file = await exportToFile({ path: `${AUTO_BACKUP_FOLDER}/${autoBackupFileName(new Date())}` }, own.signal);
            size = file.size;
            result = '成功';
            markBackupDone();
            const names = (await readFolder()).map(f => f.name);
            await deleteInFolder(selectExpiredAutoBackups(names, readAutoBackupState().keep));
        }
    } catch (error) {
        result = own.signal.aborted ? '中断' : '失败';
        console.warn('[AutoBackup]', result, error);
    } finally {
        unregister();
        await AutoBackupNative.endBackgroundTask().catch(() => undefined);
    }
    writeAutoBackupState({
        runningSince: undefined,
        lastResult: result,
        ...(result === '成功' ? { lastSuccessAt: Date.now(), lastSize: size } : {}),
    });
    track(result, trigger, size);
    return result;
}
