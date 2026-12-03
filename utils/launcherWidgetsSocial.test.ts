// @vitest-environment jsdom
/**
 * 桌面「社交」一组组件：纯函数、两种新的索引读法、每个尺寸的静态预览、私人数据只在文本节点里、未读一览的分区点击。
 */
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, PhoneEvidence, UserImpression } from '../types';
import { openDB } from './db';
import { readFirstPrivateMessageAt, readLatestMessageBySource } from './launcherWidgetReads/social';
import {
    chatDaysSince,
    dateSpriteFor,
    formatCallDuration,
    impressionView,
    latestPhoneRecords,
    relativeDaysText,
    resolveWidgetGroup,
    summarizeUnread,
} from './launcherWidgetData/social';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DAY = 86_400_000;
const POISON = { text: '毒药文本POISONTXT', name: '毒药名POISONNAME', unread: 4321, days: 9876, count: 13579, duration: 5025 } as const;
/** 属性里不许出现的片段：自由文本、未读数、天数、条数、时长。 */
const FORBIDDEN_IN_ATTRIBUTES = ['POISON', String(POISON.unread), String(POISON.days), String(POISON.count), '1:23:45'];

const calls = vi.hoisted(() => ({ openApp: [] as string[], setActive: [] as string[] }));
const state = vi.hoisted(() => ({ poison: false, os: {} as Record<string, unknown> }));

const previewOS = () => ({
    theme: {}, isDataLoaded: true, lastMsgTimestamp: 0, activeCharacterId: null, suspendedDate: null,
    characters: [{ id: 'c1', name: '小明', avatar: '', description: '' }],
    unreadMessages: {}, groups: [], userProfile: { name: '小明', avatar: '', bio: '' },
    virtualTime: { hours: 9, minutes: 0, day: 'Mon' },
    openApp: (id: string) => { calls.openApp.push(id); },
    setActiveCharacterId: (id: string) => { calls.setActive.push(id); },
});

vi.mock('../context/OSContext', () => ({ isPaperWallpaper: () => false, useOS: () => state.os }));

// 读库的 Hook 换成毒药数据；预览时走真实的 Hook（它们在 staticPreview 下直接给示例数据）
vi.mock('../components/launcher/widgetData/social', async importOriginal => {
    const actual = await importOriginal<typeof import('../components/launcher/widgetData/social')>();
    return {
        ...actual,
        useActiveAnticipations: (charId: string | undefined, preview: boolean) => state.poison ? [POISON.text, `${POISON.text}2`] : actual.useActiveAnticipations(charId, preview),
        useChatDays: (charId: string | undefined, preview: boolean) => state.poison
            ? { firstAt: Date.now() - (POISON.days - 1) * DAY, count: POISON.count } : actual.useChatDays(charId, preview),
        useLastCall: (charId: string | undefined, preview: boolean) => state.poison
            ? { endedAt: Date.now(), durationSec: POISON.duration, mode: 'video', keepsake: POISON.text } : actual.useLastCall(charId, preview),
        useLastDateAt: (charId: string | undefined, preview: boolean) => state.poison ? Date.now() - (POISON.days) * DAY : actual.useLastDateAt(charId, preview),
        useGroupLatest: (groupId: string | undefined, preview: boolean) => state.poison
            ? { sender: POISON.name, text: POISON.text, timestamp: Date.now() } : actual.useGroupLatest(groupId, preview),
    };
});

const impression = (patch: Partial<UserImpression> = {}): UserImpression => ({
    version: 1, lastUpdated: 1,
    value_map: { likes: [], dislikes: [], core_values: '' },
    behavior_profile: { tone_style: '', emotion_summary: '', response_patterns: '' },
    emotion_schema: { triggers: { positive: [], negative: [] }, comfort_zone: '', stress_signals: [] },
    personality_core: { observed_traits: ['细心', ' ', '嘴硬', '爱笑', '多余'], interaction_style: '', summary: ' 很温柔 ' },
    mbti_analysis: { type: 'ENFP', reasoning: '', dimensions: { e_i: 0, s_n: 0, t_f: 0, j_p: 0 } },
    ...patch,
});

describe('纯函数', () => {
    it('impressionView：取 MBTI、总结、最多三个非空特质；什么都没有返回 null', () => {
        expect(impressionView(impression())).toEqual({ mbti: 'ENFP', summary: '很温柔', traits: ['细心', '嘴硬', '爱笑'], updatedAt: 1 });
        expect(impressionView(undefined)).toBeNull();
        expect(impressionView(impression({ mbti_analysis: undefined, personality_core: { observed_traits: [], interaction_style: '', summary: '' } }))).toBeNull();
    });

    it('chatDaysSince：第一条消息那天算第 1 天，按设备日期', () => {
        expect(chatDaysSince(new Date(2026, 10, 30, 23, 59).getTime(), '2026-11-30')).toBe(1);
        expect(chatDaysSince(new Date(2026, 10, 29, 23, 59).getTime(), '2026-11-30')).toBe(2);
        expect(chatDaysSince(0, '2026-11-30')).toBeNull();
    });

    it('relativeDaysText：今天、昨天、N 天前', () => {
        expect(relativeDaysText(new Date(2026, 10, 30, 1).getTime(), '2026-11-30')).toBe('今天');
        expect(relativeDaysText(new Date(2026, 10, 29, 23).getTime(), '2026-11-30')).toBe('昨天');
        expect(relativeDaysText(new Date(2026, 10, 20).getTime(), '2026-11-30')).toBe('10 天前');
    });

    it('summarizeUnread：条数多的在前，没有未读的和已删除的角色不列', () => {
        const chars = [{ id: 'a', name: 'A', avatar: '' }, { id: 'b', name: 'B', avatar: 'x' }, { id: 'c', name: 'C', avatar: '' }];
        expect(summarizeUnread(chars, { a: 1, b: 5, c: 0, gone: 9 })).toEqual({
            total: 6,
            entries: [{ id: 'b', name: 'B', avatar: 'x', count: 5 }, { id: 'a', name: 'A', avatar: '', count: 1 }],
        });
    });

    it('formatCallDuration：不到一小时 M:SS，否则 H:MM:SS', () => {
        expect(formatCallDuration(0)).toBe('0:00');
        expect(formatCallDuration(754)).toBe('12:34');
        expect(formatCallDuration(5025)).toBe('1:23:45');
        expect(formatCallDuration(Number.NaN)).toBe('0:00');
    });

    it('resolveWidgetGroup：指定的群还在用它，否则第一个群，没有群返回 null', () => {
        const groups = [{ id: 'g1' }, { id: 'g2' }];
        expect(resolveWidgetGroup(groups, 'g2')?.id).toBe('g2');
        expect(resolveWidgetGroup(groups, 'gone')?.id).toBe('g1');
        expect(resolveWidgetGroup([], 'g1')).toBeNull();
    });

    it('latestPhoneRecords：按时间新的在前取前几条', () => {
        const rec = (id: string, timestamp: number) => ({ id, type: 'chat', title: id, detail: '', timestamp }) as PhoneEvidence;
        expect(latestPhoneRecords([rec('a', 1), rec('b', 3), rec('c', 2)], 2).map(r => r.id)).toEqual(['b', 'c']);
        expect(latestPhoneRecords(undefined, 2)).toEqual([]);
    });

    it('dateSpriteFor：挂起时的皮肤和情绪键优先，找不到退回 normal、第一张非 chibi 的图，最后是头像', () => {
        const char: Pick<CharacterProfile, 'avatar' | 'sprites' | 'dateSkinSets' | 'activeSkinSetId'> = {
            avatar: 'avatar', sprites: { chibi: 'chibi', happy: 'base-happy' }, activeSkinSetId: 's2',
            dateSkinSets: [{ id: 's1', name: '一', sprites: { happy: 's1-happy', normal: 's1-normal' } }, { id: 's2', name: '二', sprites: {} }],
        };
        expect(dateSpriteFor(char, { currentSpriteKey: 'happy', activeSkinSetId: 's1' })).toBe('s1-happy');
        expect(dateSpriteFor(char, { currentSpriteKey: 'sad', activeSkinSetId: 's1' })).toBe('s1-normal');
        // 当前皮肤是空的，退回角色本身的立绘，跳过 chibi
        expect(dateSpriteFor(char)).toBe('base-happy');
        expect(dateSpriteFor({ avatar: 'avatar' })).toBe('avatar');
    });
});

describe('索引读法', () => {
    const seed = async (rows: Record<string, unknown>[]) => {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            for (const row of rows) tx.objectStore('messages').add({ role: 'assistant', type: 'text', content: 'x', ...row });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    };

    it('第一条私聊消息跳过群消息；最后一条某来源的消息只看这个角色这个来源', async () => {
        await seed([
            { charId: 'rd1', groupId: 'g1', timestamp: 100 },
            { charId: 'rd1', timestamp: 200 },
            { charId: 'rd1', timestamp: 300, metadata: { source: 'call-end-popup', durationSec: 10 } },
            { charId: 'rd1', timestamp: 400, metadata: { source: 'call-end-popup', durationSec: 20 } },
            { charId: 'rd1', timestamp: 500, metadata: { source: 'date' } },
            { charId: 'rd2', timestamp: 600, metadata: { source: 'call-end-popup', durationSec: 30 } },
        ]);
        expect(await readFirstPrivateMessageAt('rd1')).toBe(200);
        expect((await readLatestMessageBySource('rd1', 'call-end-popup'))?.metadata?.durationSec).toBe(20);
        expect((await readLatestMessageBySource('rd1', 'date'))?.timestamp).toBe(500);
    });

    it('没有消息时返回 null（只有群消息也算没有私聊）', async () => {
        await seed([{ charId: 'rd3', groupId: 'g1', timestamp: 1 }]);
        expect(await readFirstPrivateMessageAt('rd3')).toBeNull();
        expect(await readFirstPrivateMessageAt('nobody')).toBeNull();
        expect(await readLatestMessageBySource('nobody', 'call-end-popup')).toBeNull();
    });
});

const WIDGETS = [
    ['charImpression', '../components/launcher/widgets/CharImpressionWidget', ['2x2', '4x2'], 'INFP', [POISON.text, 'ISFJ']],
    ['palaceAnticipation', '../components/launcher/widgets/PalaceAnticipationWidget', ['2x2', '4x2'], '周末一起去看海', [POISON.text]],
    ['chatDays', '../components/launcher/widgets/ChatDaysWidget', ['2x1', '2x2'], '128', [String(POISON.days)]],
    ['unreadSummary', '../components/launcher/widgets/UnreadSummaryWidget', ['2x2', '4x2'], '小雨', [String(POISON.unread)]],
    ['lastCall', '../components/launcher/widgets/LastCallWidget', ['2x1', '2x2'], '12:34', ['1:23:45']],
    ['groupLatest', '../components/launcher/widgets/GroupLatestWidget', ['2x2', '2x1', '4x2'], '明天几点集合呀', [POISON.text]],
    ['phoneSnoop', '../components/launcher/widgets/PhoneSnoopWidget', ['2x2', '4x2'], '和室友的聊天', [POISON.text]],
    ['dateResume', '../components/launcher/widgets/DateResumeWidget', ['2x2', '4x2'], '3 天前', [`${POISON.days} 天前`]],
    ['userCard', '../components/launcher/widgets/UserCardWidget', ['2x1', '2x2'], '今天也在认真生活', [POISON.name]],
] as const;

const sizeOf = (text: string) => {
    const [w, h] = text.split('x').map(Number);
    return { w, h };
};
const render = async (path: string, kind: string, size: string, staticPreview: boolean, config: Record<string, string> = {}) => {
    const Widget = (await import(path)).default as React.FC<Record<string, unknown>>;
    return renderToStaticMarkup(React.createElement(Widget, { id: `widget:${kind}#a1b2c`, size: sizeOf(size), config, editing: false, staticPreview }));
};

describe('静态预览', () => {
    it.each(WIDGETS)('%s 每个尺寸都同步排出示例内容', async (kind, path, sizes, expected) => {
        state.poison = false;
        state.os = previewOS();
        for (const size of sizes) {
            const html = await render(path, kind, size, true);
            expect(html, `${kind} ${size}`).toContain(expected);
            expect(html).toContain(`data-widget-kind="${kind}"`);
            expect(html).toMatch(/^<button[^>]*class="sully-widget-card/);
        }
    });
});

describe('私人数据只在文本节点里', () => {
    const poisonOS = () => ({
        ...previewOS(),
        characters: [{
            id: 'c1', name: '小明', avatar: '', memoryPalaceEnabled: true,
            impression: impression({
                mbti_analysis: { type: 'ISFJ', reasoning: POISON.text, dimensions: { e_i: 0, s_n: 0, t_f: 0, j_p: 0 } },
                personality_core: { observed_traits: [POISON.text], interaction_style: '', summary: POISON.text },
            }),
            phoneState: { records: [{ id: 'r1', type: 'chat', title: POISON.text, detail: POISON.text, timestamp: Date.now() }], contacts: [{ id: 'p1' }] },
        }],
        unreadMessages: { c1: POISON.unread },
        groups: [{ id: 'g1', name: POISON.name, members: [], createdAt: 0 }],
        userProfile: { name: POISON.name, avatar: '', bio: POISON.text },
    });
    const inspect = (markup: string) => {
        const root = document.createElement('div');
        root.innerHTML = markup;
        const attributes = [...root.querySelectorAll('*')].flatMap(element => [...element.attributes].map(attr => `${element.tagName.toLowerCase()} ${attr.name}="${attr.value}"`));
        return { attributes, text: root.textContent || '' };
    };

    it.each(WIDGETS)('%s', async (kind, path, sizes, _expected, shown) => {
        state.poison = true;
        state.os = poisonOS();
        for (const size of sizes) {
            const { attributes, text } = inspect(await render(path, kind, size, false));
            // 数据确实渲染出来了，否则这条测试什么也没测到
            for (const value of shown) expect(text, `${kind} ${size}`).toContain(value);
            for (const attribute of attributes) {
                for (const forbidden of FORBIDDEN_IN_ATTRIBUTES) expect(attribute, `${kind} ${size}`).not.toContain(forbidden);
            }
        }
        state.poison = false;
    });
});

describe('未读消息的点击', () => {
    const mount = async (editing: boolean) => {
        calls.openApp.length = 0;
        calls.setActive.length = 0;
        state.poison = false;
        state.os = { ...previewOS(), unreadMessages: { c1: 2 } };
        const Widget = (await import('../components/launcher/widgets/UnreadSummaryWidget')).default;
        const container = document.createElement('div');
        const root = createRoot(container);
        await act(async () => { root.render(React.createElement(Widget, { id: 'widget:unreadSummary#a1b2c', size: { w: 2, h: 2 }, config: {}, editing, staticPreview: false })); });
        return { container, root };
    };

    it('点角色那一行进 TA 的聊天，点卡片别处只打开 Message', async () => {
        const { container, root } = await mount(false);
        const row = [...container.querySelectorAll('.sully-widget-row')].find(el => el.textContent?.includes('小明')) as HTMLElement;
        await act(async () => { row.click(); });
        expect(calls.setActive).toEqual(['c1']);
        expect(calls.openApp).toEqual(['chat']);

        calls.openApp.length = 0;
        calls.setActive.length = 0;
        await act(async () => { (container.querySelector('.sully-widget-card') as HTMLElement).click(); });
        expect(calls.setActive).toEqual([]);
        expect(calls.openApp).toEqual(['chat']);
        await act(async () => { root.unmount(); });
    });

    it('整理模式下点哪都不响应', async () => {
        const { container, root } = await mount(true);
        await act(async () => { (container.querySelector('.sully-widget-row') as HTMLElement).click(); });
        expect(calls.setActive).toEqual([]);
        expect(calls.openApp).toEqual([]);
        await act(async () => { root.unmount(); });
    });
});
