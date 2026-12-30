import { beforeEach, describe, expect, it } from 'vitest';
import { markBackupDone } from './backupReminder';
import { privateLocalExcluded } from './userSpaceBackup';
import { hasTruncatingCompression, markTruncatedBackupNoticeSeen, shouldShowTruncatedBackupNotice, TRUNCATED_BACKUP_NOTICE_KEY } from './truncatedBackupNotice';

const iphone = (os: string, tail = 'Version/16.4 Mobile/15E148 Safari/604.1') => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${tail}`;
const mac = (version: string) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Safari/605.1.15`;

beforeEach(() => localStorage.clear());

describe('哪些系统受影响', () => {
    it.each([iphone('16_4_1'), iphone('16_5'), iphone('16_4', 'Mobile/15E148'), iphone('16_5_1', 'CriOS/114.0 Mobile/15E148 Safari/604.1'), mac('16.4'), mac('16.5.2')])('受影响：%s', ua => {
        expect(hasTruncatingCompression(ua)).toBe(true);
    });
    it.each([iphone('16_3_1'), iphone('16_6'), iphone('17_4'), iphone('18_7'), mac('16.6'), mac('17.4'), mac('26.4'),
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
        'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36'])('不受影响：%s', ua => {
        expect(hasTruncatingCompression(ua)).toBe(false);
    });
});

describe('只提示一次', () => {
    const ua = iphone('16_4_1');

    it('以前备份过的提示，点掉后不再提示', () => {
        markBackupDone();
        expect(shouldShowTruncatedBackupNotice(ua)).toBe(true);
        expect(shouldShowTruncatedBackupNotice(ua)).toBe(true); // 没点就关掉应用，下次还在
        markTruncatedBackupNoticeSeen();
        expect(shouldShowTruncatedBackupNotice(ua)).toBe(false);
    });

    it('还没备份过的不提示，之后用新版本备份了也不提示', () => {
        expect(shouldShowTruncatedBackupNotice(ua)).toBe(false);
        markBackupDone();
        expect(shouldShowTruncatedBackupNotice(ua)).toBe(false);
    });

    it('正常系统不提示，也不留记录', () => {
        markBackupDone();
        expect(shouldShowTruncatedBackupNotice(iphone('18_7'))).toBe(false);
        expect(localStorage.getItem(TRUNCATED_BACKUP_NOTICE_KEY)).toBeNull();
    });
});

it('已读状态是设备状态，不进备份', () => {
    expect(privateLocalExcluded(TRUNCATED_BACKUP_NOTICE_KEY)).toBe(true);
});
