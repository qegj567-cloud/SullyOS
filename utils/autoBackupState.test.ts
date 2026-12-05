import { beforeEach, describe, expect, it } from 'vitest';
import {
    AUTO_BACKUP_KEY, AUTO_BACKUP_MIN_FREE_BYTES, autoBackupIntervalEventLabel, autoBackupKeepEventLabel, AUTO_BACKUP_RETRY_COOLDOWN_MS, autoBackupFileName, autoBackupFileTime,
    autoBackupSnapshotValue, autoBackupStatusText, clampKeep, isAutoBackupDue, isAutoBackupFileName, isStaleAutoBackupPartial,
    normalizeAutoBackupState, readAutoBackupState, requiredFreeBytes, selectExpiredAutoBackups, shouldShowAutoBackupSetup,
    writeAutoBackupState,
} from './autoBackupState';
import { isSharedSpaceKey } from './userSpaces';
import { privateLocalExcluded } from './userSpaceBackup';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 5, 9, 30, 0).getTime();

beforeEach(() => localStorage.removeItem(AUTO_BACKUP_KEY));

describe('设置的默认值与收敛', () => {
    it('没存过：开、每天、留 3 份、没看过设置弹窗', () => {
        const state = readAutoBackupState();
        expect(state).toMatchObject({ enabled: true, intervalDays: 1, keep: 3, lastSuccessAt: 0, setupDialogSeen: false });
    });

    it('坏值收敛：份数夹在 1–10，频率只认 1/3/7 天，结果只认四种', () => {
        expect(clampKeep(0)).toBe(1);
        expect(clampKeep(99)).toBe(10);
        expect(clampKeep('abc')).toBe(3);
        const state = normalizeAutoBackupState({ enabled: 'no', intervalDays: 5, keep: 4.6, lastResult: '<script>', lastSuccessAt: -5 });
        expect(state).toMatchObject({ enabled: true, intervalDays: 1, keep: 5, lastResult: undefined, lastSuccessAt: 0 });
        localStorage.setItem(AUTO_BACKUP_KEY, '{broken');
        expect(readAutoBackupState().enabled).toBe(true);
    });

    it('写入只改给的字段', () => {
        writeAutoBackupState({ keep: 7, intervalDays: 3 });
        writeAutoBackupState({ enabled: false });
        expect(readAutoBackupState()).toMatchObject({ enabled: false, intervalDays: 3, keep: 7 });
    });
});

describe('到点判断', () => {
    const base = normalizeAutoBackupState({});

    it('没成功过就到点；关着永远不到点', () => {
        expect(isAutoBackupDue(base, NOW)).toBe(true);
        expect(isAutoBackupDue({ ...base, enabled: false }, NOW)).toBe(false);
    });

    it('距上次成功满一个间隔才到点', () => {
        const weekly = { ...base, intervalDays: 7 as const, lastSuccessAt: NOW - 6 * DAY, lastResult: '成功' as const };
        expect(isAutoBackupDue(weekly, NOW)).toBe(false);
        expect(isAutoBackupDue(weekly, NOW + DAY)).toBe(true);
    });

    it('失败、中断、空间不足之后过了冷却期才再试', () => {
        for (const lastResult of ['失败', '中断', '空间不足'] as const) {
            const failed = { ...base, lastResult, lastAttemptAt: NOW - 10 * 60 * 1000 };
            expect(isAutoBackupDue(failed, NOW)).toBe(false);
            expect(isAutoBackupDue(failed, NOW - 10 * 60 * 1000 + AUTO_BACKUP_RETRY_COOLDOWN_MS)).toBe(true);
        }
    });

    it('空间要求：上次大小的 1.2 倍，不低于下限', () => {
        expect(requiredFreeBytes(base)).toBe(AUTO_BACKUP_MIN_FREE_BYTES);
        expect(requiredFreeBytes({ ...base, lastSize: 1000 * 1024 * 1024 })).toBe(1200 * 1024 * 1024);
    });
});

describe('设置弹窗只弹一次', () => {
    it('看过就不再弹', () => {
        expect(shouldShowAutoBackupSetup(readAutoBackupState())).toBe(true);
        writeAutoBackupState({ setupDialogSeen: true });
        expect(shouldShowAutoBackupSetup(readAutoBackupState())).toBe(false);
    });
});

describe('文件名与保留份数', () => {
    it('文件名按本地时间，读得回来', () => {
        const name = autoBackupFileName(new Date(NOW));
        expect(name).toBe('SullyOS-自动备份-20261205-093000.zip');
        expect(isAutoBackupFileName(name)).toBe(true);
        expect(autoBackupFileTime(name)?.getTime()).toBe(NOW);
    });

    it('只删超出份数的旧自动备份，别的文件和 .partial 一概不碰', () => {
        const names = [
            'SullyOS-自动备份-20261201-090000.zip',
            'SullyOS-自动备份-20261205-090000.zip',
            'SullyOS-自动备份-20261203-090000.zip',
            'SullyOS-自动备份-20261204-090000.zip.partial',
            '我自己放的.zip',
            'SullyOS-自动备份-20261202-090000 (1).zip',
            'Sully_Backup_full_1733380000000.zip',
        ];
        expect(selectExpiredAutoBackups(names, 2)).toEqual(['SullyOS-自动备份-20261201-090000.zip']);
        expect(selectExpiredAutoBackups(names, 10)).toEqual([]);
        expect(selectExpiredAutoBackups(names, 0)).toEqual([
            'SullyOS-自动备份-20261203-090000.zip', 'SullyOS-自动备份-20261201-090000.zip',
        ]);
    });

    it('残留只认自动备份命名的 .partial', () => {
        expect(isStaleAutoBackupPartial('SullyOS-自动备份-20261204-090000.zip.partial')).toBe(true);
        expect(isStaleAutoBackupPartial('别的.zip.partial')).toBe(false);
        expect(isStaleAutoBackupPartial('SullyOS-自动备份-20261204-090000.zip')).toBe(false);
    });
});

describe('状态文字与统计取值', () => {
    it('状态文字', () => {
        const base = normalizeAutoBackupState({});
        expect(autoBackupStatusText({ ...base, enabled: false })).toBe('自动备份已关');
        expect(autoBackupStatusText(base)).toBe('还没有自动备份');
        expect(autoBackupStatusText({ ...base, lastSuccessAt: NOW })).toBe('上次自动备份 12月5日 09:30');
    });

    it('设置弹窗事件的取值只来自写死的表', () => {
        const odd = { enabled: true, intervalDays: 'x', keep: '<script>' } as unknown as Parameters<typeof autoBackupKeepEventLabel>[0];
        expect(autoBackupIntervalEventLabel(odd)).toBe('每天');
        expect(autoBackupKeepEventLabel(odd)).toBe('3份');
        expect(autoBackupIntervalEventLabel({ enabled: true, intervalDays: 3, keep: 1 })).toBe('每3天');
        expect(autoBackupKeepEventLabel({ enabled: true, intervalDays: 3, keep: 10 })).toBe('10份');
    });

    it('快照一格只出写死的组合', () => {
        expect(autoBackupSnapshotValue(normalizeAutoBackupState({}))).toBe('每天 3份');
        expect(autoBackupSnapshotValue(normalizeAutoBackupState({ intervalDays: 7, keep: 10 }))).toBe('每周 10份');
        expect(autoBackupSnapshotValue(normalizeAutoBackupState({ enabled: false, keep: 5 }))).toBe('关');
    });
});

describe('备份范围', () => {
    it('状态键各用户空间共用，但不进备份', () => {
        expect(isSharedSpaceKey(AUTO_BACKUP_KEY)).toBe(true);
        expect(privateLocalExcluded(AUTO_BACKUP_KEY)).toBe(true);
    });
});
