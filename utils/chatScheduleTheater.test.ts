// @vitest-environment jsdom
// 私聊日程面板：等小剧场时关掉播放器，写完后再点直接播放；改日程不会抹掉刚生成的演出。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MusicProvider } from '../context/MusicContext';
import { OSProvider, useOS } from '../context/OSContext';
import Chat from '../apps/Chat';
import { DB } from './db';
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
