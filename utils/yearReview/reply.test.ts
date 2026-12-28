// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import YearReviewReport from '../../components/yearReview/YearReviewReport';
import type { YearReviewReplies } from './copy';
import type { YearReviewNumbers } from './numbers';
import { YEAR_REVIEW_GUIDE_SEEN_KEY } from './opening';

const send = vi.hoisted(() => vi.fn(async (_id: string, _card: { pages: { name: string }[]; summary: string }) => 1));
vi.mock('./chatCard', async original => ({ ...await original<typeof import('./chatCard')>(), sendYearReviewCard: send }));
vi.mock('../../context/OSContext', () => ({ useOS: () => ({ addToast: vi.fn() }) }));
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
};

let root: Root;
let host: HTMLElement;
const onReply = vi.fn(async () => true);
const render = (replies: YearReviewReplies = {}) => act(() => root.render(createElement(YearReviewReport, {
    numbers, ai: null, userName: '小明', replies, onReply, char: null, failure: null, targets: [{ id: 'c1', name: 'Sully' }],
    onExit: () => {}, onRetry: () => {}, onChangeChar: () => {}, onHistory: () => {},
})));
const button = (name: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name || b.getAttribute('aria-label') === name);
const type = (text: string) => act(() => {
    const box = host.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    localStorage.setItem(YEAR_REVIEW_GUIDE_SEEN_KEY, '1');
    onReply.mockReset().mockResolvedValue(true);
    send.mockClear();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('指引只在第一次翻开时出一次', () => {
    localStorage.removeItem(YEAR_REVIEW_GUIDE_SEEN_KEY);
    render();
    act(() => button('知道了')!.click());
    expect(button('知道了')).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    render();
    expect(button('知道了')).toBeUndefined();
});

it('写评论：存的是当前这一页；没存上时内容留着，点外面关掉也会先存', async () => {
    render();
    act(() => button('下一页')!.click());
    act(() => button('写评论')!.click());
    type(' 原来这么久了 ');
    onReply.mockResolvedValueOnce(false);
    await act(async () => button('保存')!.click());
    expect(host.querySelector('textarea')!.value).toBe(' 原来这么久了 ');
    type('原来这么久了，真的');
    await act(async () => button('关闭评论')!.click());
    expect(onReply).toHaveBeenLastCalledWith('firstDay', '原来这么久了，真的');
    expect(host.querySelector('textarea')).toBeNull();
});

it('删除评论要点两下', async () => {
    render({ cover: '开始了' });
    act(() => button('修改评论')!.click());
    await act(async () => button('删除')!.click());
    expect(onReply).not.toHaveBeenCalled();
    await act(async () => button('确认删除')!.click());
    expect(onReply).toHaveBeenCalledWith('cover', '');
});

it('发这一页默认带评论，关掉就不带；末页发的是全部页', async () => {
    render({ cover: '开始了', hours: '困' });
    const share = async (withReply: boolean) => {
        act(() => button('分享这一页')!.click());
        if (!withReply) act(() => button('带上评论')!.click());
        await act(async () => button('发给 Sully')!.click());
        return send.mock.calls.at(-1)![1].summary;
    };
    expect(await share(true)).toContain('小明 的评论：开始了');
    expect(await share(false)).not.toContain('开始了');
    while (!(button('下一页') as HTMLButtonElement).disabled) act(() => button('下一页')!.click());
    act(() => button('发送整份报告')!.click());
    await act(async () => button('发给 Sully')!.click());
    const card = send.mock.calls.at(-1)![1];
    expect(card.pages.map(page => page.name)).toEqual(['封面', '初遇', '这一年说了多少', '最常聊的人', '时间习惯', '见面与通话', '记忆', '生活记录', '汇总卡']);
    expect(card.summary).toContain('小明 的评论：困');
});

it('触屏左右滑动能翻页，滑完紧接着的轻触不会被吞掉，双指不翻页', () => {
    render();
    const main = host.querySelector('main')!;
    main.getBoundingClientRect = () => new DOMRect(0, 0, 400, 800);
    const point = (kind: string, x: number, isPrimary = true) => act(() => {
        main.dispatchEvent(new PointerEvent(kind, { bubbles: true, clientX: x, clientY: 400, pointerType: 'touch', isPrimary, pointerId: isPrimary ? 1 : 2 }));
    });
    const at = () => host.querySelector('header')!.textContent!.match(/(\d+) \/ /)![1];
    // jsdom 不模拟浏览器抢走手势，横向手势留给页面这一条只能看声明
    expect(main.classList.contains('touch-pan-y')).toBe(true);
    // 触屏滑动后浏览器不补发 click
    point('pointerdown', 320);
    point('pointerup', 80);
    expect(at()).toBe('02');
    point('pointerdown', 330);
    point('pointerup', 330);
    point('click', 330);
    expect(at()).toBe('03');
    point('pointerdown', 80);
    point('pointerup', 320);
    expect(at()).toBe('02');
    point('pointerdown', 320);
    point('pointerdown', 80, false);
    point('pointerup', 320);
    point('pointerup', 80, false);
    expect(at()).toBe('02');
});
