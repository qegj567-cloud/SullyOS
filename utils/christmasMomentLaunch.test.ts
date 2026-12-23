import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChristmasMomentPopup } from '../components/os/ChristmasMomentPopup';
import { MIRRORED_KEYS } from './lsMirror';
import {
    CHRISTMAS_MOMENT_LAUNCH_KEY,
    CHRISTMAS_UPDATE_KEY,
    SULLY_SUPPORT_NOTICE_KEY,
} from './novemberNotices';
import {
    isNoticePending,
    markUpdateNotificationsSeen,
    shouldShowUpdateNotification,
    UPDATE_QUEUE_KEYS,
} from './updateNoticeQueue';
import { isSharedSpaceKey } from './userSpaces';
import { isChristmasMomentLaunchWindow } from './vrWorld/christmasCalendar';

describe('圣诞限定时光首登弹窗（12.24–12.25）', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.stubGlobal('HTMLDialogElement', class {
            showModal() {}
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        localStorage.clear();
    });

    it('仅在设备本地日期 2026-12-24 至 2026-12-25 生效，过时不补弹', () => {
        expect(isChristmasMomentLaunchWindow('2026-12-23')).toBe(false);
        expect(isChristmasMomentLaunchWindow('2026-12-24')).toBe(true);
        expect(isChristmasMomentLaunchWindow('2026-12-25')).toBe(true);
        expect(isChristmasMomentLaunchWindow('2026-12-26')).toBe(false);
    });

    it('排在启动队列首位，跨用户空间共用且进 lsMirror，新装设备 12.24–25 同样收到一次', () => {
        expect(UPDATE_QUEUE_KEYS[0]).toBe(CHRISTMAS_MOMENT_LAUNCH_KEY);
        expect(isSharedSpaceKey(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBe(true);
        expect(MIRRORED_KEYS).toContain(CHRISTMAS_MOMENT_LAUNCH_KEY);

        vi.setSystemTime(new Date(2026, 11, 23, 23, 59));
        expect(isNoticePending(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBe(false);

        vi.setSystemTime(new Date(2026, 11, 24, 0, 1));
        expect(isNoticePending(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBe(true);
        markUpdateNotificationsSeen();
        expect(localStorage.getItem(CHRISTMAS_UPDATE_KEY)).toBe('1');
        expect(localStorage.getItem(SULLY_SUPPORT_NOTICE_KEY)).toBeNull();
        expect(localStorage.getItem(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBeNull();
        expect(shouldShowUpdateNotification()).toBe(true);

        localStorage.setItem(CHRISTMAS_MOMENT_LAUNCH_KEY, '1');
        expect(isNoticePending(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBe(false);

        vi.setSystemTime(new Date(2026, 11, 26, 0, 0));
        localStorage.removeItem(CHRISTMAS_MOMENT_LAUNCH_KEY);
        expect(isNoticePending(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBe(false);
    });

    it('渲染平安夜/圣诞夜文案与赴约入口，不默认猜测或写死任何角色名', () => {
        const eve = renderToStaticMarkup(
            React.createElement(ChristmasMomentPopup, {
                onDone: () => {},
                onVisit: () => {},
                dateKey: '2026-12-24',
                preview: true,
            }),
        );
        expect(eve).toContain('圣诞前夕，好像有人在找你');
        expect(eve).toContain('2026 · 12 · 24');
        expect(eve).toContain('去赴约');
        expect(eve).not.toContain('Sully');
        expect(eve).not.toContain('xmas-moment-handwritten');

        const day = renderToStaticMarkup(
            React.createElement(ChristmasMomentPopup, {
                onDone: () => {},
                onVisit: () => {},
                dateKey: '2026-12-25',
                preview: true,
            }),
        );
        expect(day).toContain('圣诞夜，好像有人在找你');
        expect(day).toContain('2026 · 12 · 25');
        expect(day).not.toContain('Sully');
    });
});
