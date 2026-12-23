// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { YearReviewAi } from './ai';
import type { YearReviewNumbers } from './numbers';
import type { YearPhoto } from './photo';
import { perching } from '../../components/yearReview/YearPerch';
import YearReviewReport from '../../components/yearReview/YearReviewReport';
import YearSnowBackdrop from '../../components/yearReview/YearSnowBackdrop';

vi.mock('../../components/yearReview/YearReviewShareSheet', () => ({ default: (props: { page: { plainText: string } }) => createElement('p', { className: 'sheet' }, props.page.plainText) }));
vi.mock('../../components/yearReview/YearPhotoEditor', () => ({ default: () => null, PhotoButton: () => null }));
vi.mock('../../components/os/TokenImg', () => ({ default: () => null }));

const numbers: YearReviewNumbers = {
    year: 2026, computedAt: 0, firstDay: null,
    total: { messages: 0, chars: 0, userMessages: 0, chatDays: 0, book: null, allTimeMessages: 0, allTimeRank: null },
    topChars: [],
    hours: { distribution: Array(24).fill(0), peakHour: null, latestNight: null, busiestDay: null, longestStreak: 0 },
    meet: { encounters: 0, calls: 0, callSeconds: 0, encounterRank: null, callRank: null },
    memory: { newThisYear: 0, rank: null, topRoom: null },
    life: { items: [], topRank: null },
    everyone: null,
};

let root: Root;
let host: HTMLElement;
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const noop = () => {};
const open = (photo: YearPhoto, shown = numbers, ai: YearReviewAi | null = null) => act(() => root.render(createElement(YearReviewReport, {
    initialPhoto: photo, preferredId: 'c1', numbers: shown, ai, userName: '小明', replies: {}, onReply: async () => true, char: ai && { name: 'Sully' }, failure: null, targets: [],
    onExit: noop, onRetry: noop, onChangeChar: noop, onHistory: noop,
})));
const next = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '下一页')!;

describe('整页雪景', () => {
    it('每页都铺，到末页海报为止', () => {
        open({});
        while (!next().disabled) {
            expect(host.querySelectorAll('.yr-backdrop')).toHaveLength(1);
            expect(host.querySelector('.yr-scene')).toBeNull();
            // 背景图里放 SVG，iOS 上这一页就存不出图片
            expect(host.querySelector('.yr-backdrop')!.innerHTML).not.toContain('background');
            act(() => next().click());
        }
        expect(host.querySelector('.yr-poster')).not.toBeNull();
        expect(host.querySelector('.yr-backdrop')).toBeNull();
    });

    it('有人出镜时直接站在雪景上，不再套一张带画框的雪景', () => {
        open({ char: { id: 'c1', name: 'Sully', look: { label: '桌宠', src: '/pet.png' } } });
        while (!next().disabled) {
            expect(host.querySelectorAll('.yr-backdrop')).toHaveLength(1);
            expect(host.querySelectorAll('.yr-scene[data-open]')).toHaveLength(1);
            expect(host.querySelector('.yr-snow')).toBeNull();
            act(() => next().click());
        }
        expect(host.querySelectorAll('.yr-scene')).toHaveLength(1);
    });

    it('能摆姿势的桌宠才和数字待在一起，有一个不是就都留在雪堆上', () => {
        const pet = (id: string, body?: string) => ({ id, name: id, look: { label: '桌宠', src: '/pet.png' }, ...(body && { project: { figure: { body } } }) });
        const busy = { ...numbers, total: { ...numbers.total, messages: 5 } };
        expect(perching('total', busy, { user: pet('user', '01'), char: pet('c1', '02') })).toBe(true);
        expect(perching('total', busy, { user: pet('user', '01'), char: pet('c1') })).toBe(false);
        expect(perching('total', busy, { user: pet('user', 'original') })).toBe(false);
        expect(perching('total', busy, {})).toBe(false);
        // 没有大数字可趴、或者这一页没有排位置
        expect(perching('total', numbers, { user: pet('user', '01') })).toBe(false);
        expect(perching('memory', busy, { user: pet('user', '01') })).toBe(false);
    });

    it('具体的记忆默认收着，翻页和打开分享面板时重新收起来', () => {
        open({}, { ...numbers, bond: {
            name: 'Sully', memories: 3, links: 2, milestone: null, words: ['搬家'], wordCounts: [1], wordLinks: [],
            recalled: { total: 9, top: { count: 5, text: '第一个秘密', at: null } }, story: null, stories: 0, wishes: { fulfilled: 0, items: [], waiting: 0 },
        } });
        const button = (name: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name || b.getAttribute('aria-label') === name)!;
        while (!button('打开看看')) act(() => next().click());
        expect(host.textContent).not.toContain('第一个秘密');
        act(() => button('打开看看').click());
        expect(host.textContent).toContain('第一个秘密');
        act(() => button('分享这一页').click());
        expect(host.querySelector('.sheet')!.textContent).toContain('一件只有你们知道的事');
        expect(host.textContent).not.toContain('第一个秘密');
    });

    it('寄语先封着，往后翻先拆信，拆完才翻过去；分享时直接是拆开的', () => {
        const ai: YearReviewAi = { opening: '', comments: { total: '', topChar: '', time: '', meet: '', life: '' }, memories: [], keywords: [], title: '', letter: '小明：\n明年见。' };
        open({}, numbers, ai);
        while (!host.querySelector('.yr-envelope')) act(() => next().click());
        expect(host.querySelector('.yr-letter')).toBeNull();
        act(() => next().click());
        expect(host.querySelector('.yr-opening')).not.toBeNull();
        act(() => { vi.advanceTimersByTime(1500); });
        expect(host.querySelector('.yr-letter')!.textContent).toContain('明年见。');
        act(() => next().click());
        expect(host.querySelector('.yr-poster')).not.toBeNull();

        act(() => root.unmount());
        root = createRoot(host);
        open({}, numbers, ai);
        while (!host.querySelector('.yr-envelope')) act(() => next().click());
        act(() => (host.querySelector('[aria-label="分享这一页"]') as HTMLElement).click());
        expect(host.querySelector('.yr-envelope')).toBeNull();
        expect(host.querySelector('.yr-letter')!.textContent).toContain('明年见。');
    });

    it('滚动的大数字不往文字里塞别的数字', () => {
        open({}, { ...numbers, total: { ...numbers.total, messages: 16929 } });
        act(() => next().click());
        act(() => next().click());
        expect(host.querySelector('main')!.textContent).toContain('16,929');
        expect(host.querySelectorAll('.yr-roll')).toHaveLength(5);
    });

    it('航线换算到屏幕尺寸：沿雪地飞的贴着底边，下一架换一条航线', () => {
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(780);
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1000);
        vi.spyOn(Math, 'random').mockReturnValue(0);
        act(() => root.render(createElement(YearSnowBackdrop, { page: 'hours', full: true })));
        const route = () => host.querySelector('animateMotion')!.getAttribute('path')!;
        const numbersIn = (path: string) => path.match(/-?[\d.]+/g)!.map(Number);
        const first = route();
        // 「M-50 752」在 390×844 里离底边 92；780 宽时横向翻倍，高低最多放大 1.15 倍
        expect(numbersIn(first)[0]).toBe(-100);
        expect(numbersIn(first)[1]).toBeCloseTo(1000 - 92 * 1.15);
        act(() => { vi.advanceTimersByTime(12_000); });
        expect(route()).not.toBe(first);
    });
});
