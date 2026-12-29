// @vitest-environment jsdom
// 私聊日程面板：等小剧场时关掉播放器，写完后再点直接播放；改日程不会抹掉刚生成的演出。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MusicProvider } from '../context/MusicContext';
import { OSProvider, useOS } from '../context/OSContext';
import Chat from '../apps/Chat';
import { DB } from './db';
import { acquireChatReply } from './chatReplyLock';
import { getScheduleDateKey } from './scheduleTime';
import { settleTurns } from './testSettle';

const requests = vi.hoisted(() => [] as ((lines: string) => void)[]);
vi.mock('./safeApi', async original => ({
    ...await original<typeof import('./safeApi')>(),
    safeFetchJson: vi.fn(() => new Promise(resolve => requests.push(content => resolve({ choices: [{ message: { content } }] })))),
}));
vi.mock('./memoryPalace/pipeline', async original => ({ ...await original<typeof import('./memoryPalace/pipeline')>(), injectMemoryPalace: vi.fn() }));

const char = { id: 'c1', name: '角色', avatar: '', description: '', systemPrompt: '', memories: [], scheduleFeatureEnabled: true, scheduleStyle: 'lifestyle' } as any;
const date = getScheduleDateKey(char);
let host: HTMLElement, root: Root;
const settle = (ms = 0) => act(() => settleTurns(ms));
const click = async (match: (button: HTMLButtonElement) => boolean, name: string) => {
    const button = [...document.querySelectorAll('button')].filter(match).at(-1);
    expect(button, name).toBeTruthy(); await act(async () => button!.click()); await settle();
};
const named = (name: string) => click(button => (button.getAttribute('aria-label') || button.title || button.textContent || '').trim().includes(name), name);
const play = () => named('看书 · ');
const answer = async () => { await act(async () => requests.at(-1)!('[📖] 翻过一页。')); await settle(); };
/** 长按某个时段，菜单里点删除，停在确认框。 */
const askDelete = async (activity: string) => {
    const row = [...document.querySelectorAll('.sully-schedule-item')].find(item => item.textContent?.includes(activity))!;
    await act(async () => { row.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })); });
    await settle(600);
    await named('删除');
};
const stored = async () => (await DB.getDailySchedule('c1', date))!.slots;

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    Element.prototype.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; // jsdom 没有实现
    requests.length = 0;
    await DB.saveCharacter(char);
    await DB.saveDailySchedule({ id: `c1_${date}`, charId: 'c1', date, generatedAt: Date.now(), slots: [{ startTime: '00:00', activity: '看书' }, { startTime: '23:59', activity: '散步' }] });
    localStorage.setItem('os_last_active_char_id', 'c1');
    localStorage.setItem('os_api_config', JSON.stringify({ baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }));
    host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
    const Page = () => { const { isDataLoaded, characters } = useOS(); return isDataLoaded && characters.some(item => item.id === 'c1') ? createElement(Chat) : null; };
    await act(async () => root.render(createElement(OSProvider, null, createElement(MusicProvider, null, createElement(Page)))));
    for (let i = 0; i < 5; i++) await settle(50);
    await named('聊天功能'); await named('日程');
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('写完后再点同一时段直接播放，不再请求', async () => {
    await play(); await named('关闭');
    await answer();
    await play();
    expect(requests).toHaveLength(1);
    expect(document.body.textContent).toContain('同步仍在进行中');
});

it('写完后改别的时段，刚生成的演出还在', async () => {
    await play(); await named('关闭');
    await answer();
    await askDelete('散步'); await named('删除');
    expect(await stored()).toMatchObject([{ activity: '看书', theater: { lines: [{ text: '翻过一页。' }] } }]);
});

it('确认删除别的时段期间写完，刚生成的演出还在', async () => {
    await play(); await named('关闭');
    await askDelete('散步');
    await answer();
    await named('删除');
    expect(await stored()).toMatchObject([{ activity: '看书', theater: { lines: [{ text: '翻过一页。' }] } }]);
});

it('添加时段：时间重复时表单保留，改时间后存进日程；添加和修改都不能留空时间或活动', async () => {
    const fill = async (selector: string, value: string) => {
        const input = document.querySelector<HTMLInputElement>(`.sully-schedule-item ${selector}`)!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
    };
    const save = () => [...document.querySelectorAll<HTMLButtonElement>('.sully-schedule-item button')].find(button => button.textContent === '保存');
    await named('添加时段');
    expect(save()!.disabled).toBe(true);
    await fill('input[type="time"]', '23:59'); await fill('input[placeholder="活动"]', '健身');
    await act(async () => save()!.click()); await settle(50);
    expect(await stored()).toHaveLength(2);
    expect(save()).toBeTruthy();
    await fill('input[type="time"]', '15:00');
    await act(async () => save()!.click()); await settle(50);
    expect(await stored()).toMatchObject([{ activity: '看书' }, { startTime: '15:00', activity: '健身' }, { activity: '散步' }]);
    expect(save()).toBeUndefined();

    const row = [...document.querySelectorAll<HTMLElement>('.sully-schedule-item')].find(item => item.textContent?.includes('健身'))!;
    await act(async () => row.click());
    expect(save()!.disabled).toBe(false);
    await fill('input[placeholder="活动"]', ' ');
    expect(save()!.disabled).toBe(true);
    await fill('input[placeholder="活动"]', '游泳'); await fill('input[type="time"]', '');
    expect(save()!.disabled).toBe(true);
});

it('角色回复期间不能改日程也不能重新生成；确认框开着时才开始回复的，确认后也不执行', async () => {
    const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent!.trim() === name)!;
    let release!: () => void;
    const startReply = () => act(async () => { release = acquireChatReply('c1')!; });
    try {
        await askDelete('散步');
        await startReply();
        await named('删除');
        expect(await stored()).toHaveLength(2);
        expect([button('添加时段').disabled, button('↻ 重新生成').disabled]).toEqual([true, true]);
        expect(document.body.textContent).toContain('角色回复期间无法修改日程');
        await act(async () => release());
        expect([button('添加时段').disabled, button('↻ 重新生成').disabled]).toEqual([false, false]);

        await named('↻ 重新生成');
        await startReply();
        await click(item => item.textContent!.trim() === '重新生成', '确认重新生成');
        expect(requests).toHaveLength(0);
    } finally { await act(async () => release()); }
});
