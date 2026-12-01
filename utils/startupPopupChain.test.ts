// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../context/OSContext', () => ({ useOS: () => ({}) }));
const { markUpdateNotificationsSeen, shouldShowUpdateNotification } = await import('../components/UpdateNotificationEvent');

const phoneShell = readFileSync(path.resolve(__dirname, '../components/PhoneShell.tsx'), 'utf8');

describe('启动弹窗链', () => {
    beforeEach(() => localStorage.clear());

    it('新设备确认使用说明后，现有版本公告全部记为已读', () => {
        expect(shouldShowUpdateNotification()).toBe(true);
        markUpdateNotificationsSeen();
        expect(shouldShowUpdateNotification()).toBe(false);
    });

    it('确认使用说明的处理里调用了公告已读', () => {
        const accept = phoneShell.slice(phoneShell.indexOf('const handleAcceptDisclaimer'), phoneShell.indexOf('const [importRecoveryMarker'));
        expect(accept).toContain('markUpdateNotificationsSeen()');
    });

    it('过期的活动弹窗不再挂在启动链上', () => {
        for (const gone of ['AnniversaryGiftPopup', 'QixiLaunchPopup', 'Like520Controller', 'showAuthorLetter']) {
            expect(phoneShell).not.toContain(gone);
        }
    });
});
