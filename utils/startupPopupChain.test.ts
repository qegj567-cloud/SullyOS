// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../context/OSContext', () => ({ useOS: () => ({}) }));
const { markUpdateNotificationsSeen, shouldShowUpdateNotification } = await import('./updateNoticeQueue');
const { AMSG_RECENT_UPDATE_KEY, HELP_STICKERS_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } = await import('./novemberNotices');

const phoneShell = readFileSync(path.resolve(__dirname, '../components/PhoneShell.tsx'), 'utf8');

describe('启动弹窗链', () => {
    beforeEach(() => {
        localStorage.clear();
        HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    });

    it('新设备确认使用说明后，版本公告记为已读，月度信留着', () => {
        markUpdateNotificationsSeen();
        expect(localStorage.getItem(HELP_STICKERS_UPDATE_KEY)).toBe('1');
        expect(localStorage.getItem(AMSG_RECENT_UPDATE_KEY)).toBe('1');
        expect(localStorage.getItem(SULLY_SUPPORT_NOTICE_KEY)).toBeNull();
        expect(shouldShowUpdateNotification()).toBe(true);
    });

    it('确认使用说明后，月度信等新手引导结束就接着弹，不留到下次启动', () => {
        const accept = phoneShell.slice(phoneShell.indexOf('const handleAcceptDisclaimer'), phoneShell.indexOf('const [importRecoveryMarker'));
        expect(accept).toContain('markUpdateNotificationsSeen()');
        expect(accept).not.toContain('updateNoticeAsked.current = true');
    });

    it('年度报告开场页排在版本公告之后、该备份啦之前', () => {
        expect(phoneShell).toContain('版本公告 → 年度报告开场页 → 该备份啦');
        // 只等这次启动该弹的那条公告（一次启动只弹一条），队列里剩下的不挡开场页；自己没处理完时让后面的该备份啦先等着
        expect(phoneShell).toContain('const pendingUpdate = useMemo(() => !beforeUpdateBlocked && !showUpdateNotification &&');
        expect(phoneShell).toContain('const beforeYearReviewBlocked = beforeUpdateBlocked || showUpdateNotification || (!updateNoticeAsked.current && pendingUpdate);');
        expect(phoneShell).toContain('const beforeBackupBlocked = beforeUpdateBlocked || showUpdateNotification || pendingUpdate || showYearReviewIntro || pendingYearReviewIntro;');
        const effect = phoneShell.slice(phoneShell.indexOf('const [showYearReviewIntro'), phoneShell.indexOf('const closeYearReviewIntro'));
        expect(effect).toContain('if (!isDataLoaded || isLocked || activeApp !== AppID.Launcher || nativeInstallLink || hasCustomAppInstallParam()) return;');
        expect(phoneShell).toContain('{!beforeYearReviewBlocked && showYearReviewIntro && (');
    });

    it('开场页两个按钮都记为已看', () => {
        const close = phoneShell.slice(phoneShell.indexOf('const closeYearReviewIntro'), phoneShell.indexOf('const beforeBackupBlocked'));
        expect(close.indexOf('markYearReviewIntroSeen()')).toBeLessThan(close.indexOf('if (!go) return;'));
    });

    it('过期的活动弹窗不再挂在启动链上', () => {
        for (const gone of ['AnniversaryGiftPopup', 'QixiLaunchPopup', 'Like520Controller', 'showAuthorLetter']) {
            expect(phoneShell).not.toContain(gone);
        }
    });
});
