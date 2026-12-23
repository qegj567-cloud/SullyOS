// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { YearReviewNumbers } from './numbers';
import { YEAR_REVIEW_GUIDE_SEEN_KEY } from './opening';
import YearReviewReport from '../../components/yearReview/YearReviewReport';

const shared = vi.hoisted(() => vi.fn(async (_files: File[]) => 'shared'));
/** 每截一页记下当时页面上的字 */
const shots = vi.hoisted(() => [] as string[]);
vi.mock('../shareExport', () => ({ shareOrDownloadImages: shared }));
vi.mock('../../components/yearReview/capturePage', () => ({
    makePageImage: async (target: HTMLElement) => { shots.push(target.textContent!); return { width: 10, height: 20 }; },
    canvasBlob: async () => new Blob(['x']),
}));
vi.mock('../../components/yearReview/YearReviewShareSheet', () => ({ default: () => null }));
vi.mock('../../components/yearReview/YearPhotoEditor', () => ({ default: () => null, PhotoButton: () => null }));

const numbers: YearReviewNumbers = {
    year: 2026, computedAt: 0, firstDay: null,
    total: { messages: 0, chars: 0, userMessages: 0, chatDays: 0, book: null, allTimeMessages: 0, allTimeRank: null },
    topChars: [],
    hours: { distribution: Array(24).fill(0), peakHour: null, latestNight: null, busiestDay: null, longestStreak: 0 },
    meet: { encounters: 0, calls: 0, callSeconds: 0, encounterRank: null, callRank: null },
    memory: { newThisYear: 0, rank: null, topRoom: null },
    life: { items: [], topRank: null },
    everyone: null,
    achievements: [{ key: 'calls', count: 32, tier: 20, level: 4, percent: 99 }, { key: 'messages', count: 1200, tier: 1000, level: 1, percent: null }],
    bond: {
        name: 'Sully', memories: 3, links: 2, milestone: null, words: [], wordCounts: [], wordLinks: [],
        recalled: { total: 9, top: { count: 5, text: '第一个秘密', at: null } }, story: null, stories: 0, wishes: { fulfilled: 0, items: [], waiting: 0 },
    },
};

let root: Root;
let host: HTMLElement;
beforeEach(() => {
    localStorage.setItem(YEAR_REVIEW_GUIDE_SEEN_KEY, '1');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0));
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never);
    shots.length = 0;
    shared.mockClear();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const noop = () => {};
    act(() => root.render(createElement(YearReviewReport, {
        numbers, ai: null, userName: '小明', replies: { recalled: '我也记得' }, onReply: async () => true, char: null, failure: null, targets: [],
        onExit: noop, onRetry: noop, onChangeChar: noop, onHistory: noop,
    })));
    while (!button('下一页').disabled) act(() => button('下一页').click());
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const button = (name: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name || b.getAttribute('aria-label') === name)!;
const save = () => host.querySelector<HTMLButtonElement>('[role=dialog] footer > button')!;
/** act 里攒着的更新要等它结束才渲染，所以一小段一小段地等 */
const generated = async (count: number) => {
    const thumbs = () => host.querySelectorAll('[role=dialog] img').length;
    for (let i = 0; i < 200 && thumbs() < count; i++) await act(() => new Promise(resolve => setTimeout(resolve, 20)));
    expect(thumbs()).toBe(count);
};

it('海报默认挂等级最高的徽章，点一下换下一枚，到头再从第一枚来', () => {
    const badge = () => host.querySelector('.yr-badge')!.textContent;
    const swap = () => act(() => host.querySelector<HTMLElement>('.yr-poster button')!.click());
    expect(badge()).toContain('通话 第 4 级');
    swap();
    expect(badge()).toContain('聊天 第 1 级');
    swap();
    expect(badge()).toContain('通话 第 4 级');
});

it('按板块保存：只交出勾选的几页，具体内容默认收着，打开后只重新生成那几页，关掉回到末页', async () => {
    act(() => button('按板块保存').click());
    const pages = host.querySelectorAll('[role=dialog] [role=checkbox]').length;
    expect(save().disabled).toBe(true);
    await generated(pages);
    expect(shots).toHaveLength(pages);
    expect(shots.join()).toContain('一件只有你们知道的事');
    expect(shots.join()).not.toContain('第一个秘密');

    act(() => { button('年度成就').click(); button('想起你们的事').click(); });
    expect(save().textContent).toBe('保存 2 张');
    shots.length = 0;
    act(() => button('显示具体内容').click());
    expect(save().disabled).toBe(true);
    await generated(pages);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toContain('第一个秘密');

    // 评论默认带上，关掉只重新生成写过评论的那页
    expect(shots[0]).toContain('我也记得');
    shots.length = 0;
    act(() => button('带上评论').click());
    await generated(pages);
    expect(shots).toHaveLength(1);
    expect(shots[0]).not.toContain('我也记得');

    await act(async () => save().click());
    expect(shared.mock.calls[0][0].map(file => file.name.replace(/^.*报告-\d\d-/, ''))).toEqual(['想起你们的事.png', '年度成就.png']);

    act(() => button('返回').click());
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(host.querySelector('.yr-poster')).not.toBeNull();
    expect(host.textContent).not.toContain('第一个秘密');
}, 20000);
