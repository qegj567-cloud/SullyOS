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

    it('只在少数重点页双人并排换到新地方，其余各页稳在顶部老地方不拆散', () => {
        const pet = (id: string, body?: string) => ({ id, name: id, look: { label: '桌宠', src: '/pet.png' }, ...(body && { project: { figure: { body } } }) });
        const withLights = {
            ...numbers,
            lights: '1'.repeat(365),
            withChar: { name: 'Sully', messages: 10, userChars: 50, charChars: 60, chatDays: 3, first: null, months: Array(12).fill(1), streak: null },
        };
        const pair = { user: pet('user', '01'), char: pet('c1', '02') };
        expect(perching('withChar', withLights, pair)).toBe(true);
        expect(perching('lights', withLights, pair)).toBe(true);
        expect(perching('letter', withLights, pair)).toBe(true);
        // 其余页不拆散乱钻，稳在顶部老地方
        expect(perching('total', { ...numbers, total: { ...numbers.total, messages: 5 } }, pair)).toBe(false);
        expect(perching('hours', { ...numbers, hours: { ...numbers.hours, peakHour: 22 } }, pair)).toBe(false);
        expect(perching('memory', withLights, pair)).toBe(false);
        // 有一个不是分片素体，或这一页没有对应元素时都留在顶部
        expect(perching('lights', withLights, { user: pet('user', '01'), char: pet('c1') })).toBe(false);
        expect(perching('lights', withLights, { user: pet('user', 'original') })).toBe(false);
        expect(perching('lights', numbers, pair)).toBe(false);
        expect(perching('withChar', numbers, pair)).toBe(false);
        expect(perching('letter', withLights, {})).toBe(false);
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

    it('轻戳顶部小人展示区不触发翻页，点正文区和横向滑动仍可翻页', () => {
        open({
            user: { id: 'user', name: '我', look: { label: '手办', src: '/u.png' } },
            char: { id: 'c1', name: 'Sully', look: { label: '手办', src: '/c.png' } },
        });
        const pageNum = () => host.querySelector('header')?.textContent ?? '';
        expect(pageNum()).toContain('01 /');
        const main = host.querySelector('main')!;
        vi.spyOn(main, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 390, height: 700, right: 390, bottom: 700, x: 0, y: 0, toJSON: () => {} });
        const scene = host.querySelector<HTMLElement>('.yr-scene')!;
        vi.spyOn(scene, 'getBoundingClientRect').mockReturnValue({ left: 24, top: 20, width: 342, height: 171, right: 366, bottom: 191, x: 24, y: 20, toJSON: () => {} });

        // 轻戳封面小人右半边：不翻页，只触发互动
        act(() => { scene.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 280, clientY: 90 })); });
        expect(pageNum()).toContain('01 /');
        expect(scene.dataset.pokeRight).toBe('a');

        // 轻触正文右半屏：正常翻到第 2 页
        const title = host.querySelector('main p')!;
        act(() => { title.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 400 })); });
        expect(pageNum()).toContain('02 /');

        // 第 2 页顶部紧凑小人区同样保护不误翻
        const topScene = host.querySelector<HTMLElement>('.yr-scene[data-compact]')!;
        vi.spyOn(topScene, 'getBoundingClientRect').mockReturnValue({ left: 24, top: 20, width: 342, height: 102, right: 366, bottom: 122, x: 24, y: 20, toJSON: () => {} });
        act(() => { topScene.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 60 })); });
        expect(pageNum()).toContain('02 /');
        expect(topScene.dataset.pokeRight).toBe('a');

        // 从顶部小人区横向左滑超过阈值：照常翻到第 3 页，且后续轻触正文不受残留状态影响
        act(() => {
            topScene.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 60, isPrimary: true }));
            topScene.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 180, clientY: 62 }));
            topScene.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 180, clientY: 62 }));
        });
        expect(pageNum()).toContain('03 /');
    });
});
