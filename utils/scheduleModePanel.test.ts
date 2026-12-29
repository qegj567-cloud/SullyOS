// @vitest-environment jsdom
// 日程面板：生成方式两档、手动时的说明和生成入口；「今天停止过」只留在本机。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import ChatModals from '../components/chat/ChatModals';
import type { CharacterProfile, DailySchedule } from '../types';
import { canMigrateLocalKey } from './independentUserRemap';
import { isScheduleStoppedToday, markScheduleStoppedToday, SCHEDULE_STOPPED_KEY } from './scheduleFeature';
import { privateLocalExcluded } from './userSpaceBackup';
import { isSharedSpaceKey } from './userSpaces';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ theme: {}, addToast: vi.fn(), registerBackHandler: () => () => {} }) }));

it('生成方式默认自动，切换后交出新值；暂无日程或只有固定约定时有生成入口，已有日程时是重新生成和添加时段，生成期间不能改', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    const onMode = vi.fn(), onReroll = vi.fn();
    const render = (char: object, scheduleData: Partial<DailySchedule> | null = null, generating = false) => act(async () => root.render(
        createElement(ChatModals, { modalType: 'schedule', setModalType: vi.fn(), activeCharacter: { id: 'c', name: '小明', ...char }, isScheduleFeatureEnabled: true, isScheduleGenerating: generating,
            onScheduleModeChange: onMode, onScheduleStyleChange: vi.fn(), onScheduleReroll: onReroll, onScheduleAdd: vi.fn(), onScheduleEdit: vi.fn(), scheduleData,
            emojis: [], categories: [], allCharacters: [], archivePrompts: [], newCategoryName: '', editContent: '' } as any)));
    const text = () => document.body.textContent!;
    const buttons = (label: string) => [...document.body.querySelectorAll('button')].filter(node => node.textContent!.trim() === label);
    const checked = () => document.body.querySelector('[aria-label="日程生成方式"] [aria-checked="true"]')!.textContent;
    try {
        await render({});
        expect(checked()).toBe('自动');
        expect(text()).toContain('选择后会自动重新生成今日日程');
        act(() => buttons('手动')[0].click());
        expect(onMode.mock.calls).toEqual([['manual']]);

        await render({ scheduleGenerationMode: 'manual' });
        expect(checked()).toBe('手动');
        expect(text()).not.toContain('自动重新生成');
        act(() => buttons('生成今日日程')[0].click());
        expect(onReroll).toHaveBeenCalledOnce();

        await render({}, { slots: [{ startTime: '16:00', activity: '看展', contractSourceId: 'x' }], generatedAt: 0 } as any);
        expect(buttons('生成今日日程')).toHaveLength(1);
        expect(buttons('添加时段')).toHaveLength(0);
        await render({}, null, true);
        expect(buttons('生成今日日程')).toHaveLength(0);
        await render({}, { slots: [{ startTime: '08:00', activity: '跑步' }], generatedAt: 5 } as any);
        expect(buttons('生成今日日程')).toHaveLength(0);
        expect(buttons('↻ 重新生成')).toHaveLength(1);
        const add = () => buttons('添加时段')[0] as HTMLButtonElement;
        const row = () => document.body.querySelector<HTMLElement>('.sully-schedule-item')!;
        expect(add().disabled).toBe(false);

        // 生成期间改了日程，新生成的那份就不会写入，所以整段时间不让改
        const today = { slots: [{ startTime: '08:00', activity: '跑步' }], generatedAt: 5 } as any;
        await render({}, today, true);
        expect(add().disabled).toBe(true);
        act(() => row().click());
        expect(row().querySelector('input')).toBeNull();
        expect(text()).toContain('生成期间无法修改日程');
        await render({}, today);
        act(() => row().click());
        expect((buttons('保存')[0] as HTMLButtonElement).disabled).toBe(false);
        await render({}, today, true);
        expect((buttons('保存')[0] as HTMLButtonElement).disabled).toBe(true);
    } finally {
        await act(async () => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});

it('今天停止过生成：按用户空间存、重开还在，不进备份、不随迁入新用户带走；过期的记录不留，坏掉的当没有', () => {
    localStorage.clear();
    const char = { id: 'c' } as CharacterProfile;
    localStorage.setItem(SCHEDULE_STOPPED_KEY, JSON.stringify({ old: '2020-01-01' }));
    markScheduleStoppedToday(char);
    expect(isScheduleStoppedToday(char)).toBe(true);
    expect(isScheduleStoppedToday({ id: 'd' } as CharacterProfile)).toBe(false);
    expect(Object.keys(JSON.parse(localStorage.getItem(SCHEDULE_STOPPED_KEY)!))).toEqual(['c']);
    localStorage.setItem(SCHEDULE_STOPPED_KEY, '{oops');
    expect(isScheduleStoppedToday(char)).toBe(false);
    localStorage.clear();
    expect([isSharedSpaceKey(SCHEDULE_STOPPED_KEY), privateLocalExcluded(SCHEDULE_STOPPED_KEY), canMigrateLocalKey(SCHEDULE_STOPPED_KEY)]).toEqual([false, true, false]);
});
