// @vitest-environment jsdom
// 都市人生：角色思考期间重置、改设置都不会被发起时的旧城市盖回；离开后回合照常走完；停止保留已完成的行动；失败不自动重发、不写成剧情，从没行动的角色接着重试。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import LifeSimApp from '../apps/LifeSimApp';
import { DB, openDB } from './db';
import { createNewLifeSimState } from './lifeSimEngine';
import { settleTurns } from './testSettle';
import { dismissGeneration } from './generationRuns';

const os = vi.hoisted(() => ({
    characters: [{ id: 'c1', name: '角色', avatar: '' }] as any[], apiPresets: [], userProfile: { name: '小明' },
    apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }, addToast: vi.fn(), closeApp: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
// 像素地图和住户头像画在 canvas 上，jsdom 没有 2D 上下文
vi.mock('../apps/lifesim/WorldMap', () => ({ default: () => null }));
vi.mock('../apps/lifesim/NPCGrid', () => ({ default: () => null }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async (_: unknown, messages: unknown) => messages), buildCoreContext: vi.fn(async () => '') } }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {}; // jsdom 没有实现
let host: HTMLDivElement, root: Root;
let answers: Array<{ resolve: (response: Response) => void; reject: (error: Error) => void }>;
const settle = () => act(settleTurns);
const reply = async (content: unknown, index = answers.length - 1) => { answers[index].resolve(Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })); await settle(); };
const click = async (node: Element | null | undefined) => { expect(node).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim().includes(text));
const mount = async () => { root = createRoot(host); await act(async () => root.render(createElement(LifeSimApp))); await settle(); };
const load = async () => (await DB.getLifeSimState())!;
/** 0.9：吃瓜后轮到角色行动；0.1：走主线剧情 */
const roll = (value: number) => vi.spyOn(Math, 'random').mockReturnValue(value);
const decision = { type: 'TRIGGER_EVENT', eventType: 'gossip', eventDescription: '角色放出的消息', narrative: { innerThought: '想看热闹' } };

beforeEach(async () => {
    answers = []; os.addToast.mockClear(); os.characters = [{ id: 'c1', name: '角色', avatar: '' }];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise<Response>((resolve, reject) => { answers.push({ resolve, reject }); init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })));
    await DB.saveLifeSimState({ ...createNewLifeSimState(), createdAt: 1 });
    host = document.createElement('div'); document.body.append(host);
    await mount();
});
afterEach(async () => {
    // 生成状态留在模块里，收掉没答完的请求再清
    answers.forEach(item => item.reject(new Error('测试结束'))); await settle();
    dismissGeneration('lifesim:turn'); dismissGeneration('lifesim:archive');
    await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    (await openDB()).transaction('life_sim', 'readwrite').objectStore('life_sim').clear(); });

it('角色思考期间重置过的城市不会被旧城市写回', async () => {
    roll(0.9); await click(button('吃瓜'));
    expect(answers).toHaveLength(1);
    await DB.saveLifeSimState({ ...createNewLifeSimState(), createdAt: 2 });
    await reply(decision);
    const city = await load();
    expect(city.createdAt).toBe(2);
    expect(city.actionLog).toEqual([]);
});

it('角色思考期间改的设置保留，行动照常落在城市里', async () => {
    roll(0.9); await click(button('吃瓜'));
    await DB.saveLifeSimState({ ...await load(), useIndependentApiConfig: true, participantCharIds: [] });
    await reply(decision);
    const city = await load();
    expect(city).toMatchObject({ useIndependentApiConfig: true, participantCharIds: [], isProcessingCharTurn: false, currentActorId: 'user' });
    expect(city.actionLog.some(a => a.actorId === 'c1')).toBe(true);
});

it('离开后回合照常走完；回来时仍在进行的能看到、不能再发起行动', async () => {
    roll(0.9); await click(button('吃瓜'));
    await act(async () => root.unmount()); await mount();
    expect(button('停止')).toBeTruthy();
    expect(button('吃瓜')).toBeFalsy();
    await reply(decision);
    const city = await load();
    expect(city.actionLog.filter(a => a.actorId === 'c1')).toHaveLength(1);
    expect(city).toMatchObject({ isProcessingCharTurn: false, currentActorId: 'user' });
    expect(button('吃瓜')).toBeTruthy();
});

const twoCharacters = async () => {
    os.characters = [{ id: 'c1', name: '角色', avatar: '' }, { id: 'c2', name: '另一角色', avatar: '' }];
    await mount(); roll(0.9); await click(button('吃瓜'));
};
const actors = async () => (await load()).actionLog.filter(a => a.actorId.startsWith('c')).length;

it('停止时停在当前角色，已完成的行动保留，轮回到用户', async () => {
    await act(async () => root.unmount()); await twoCharacters();
    await reply(decision);
    expect(answers).toHaveLength(2);
    const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now + 10_000); await click(button('停止')); vi.mocked(Date.now).mockRestore();
    expect((fetch as any).mock.calls[1][1].signal.aborted).toBe(true);
    expect(await actors()).toBe(1);
    expect(await load()).toMatchObject({ isProcessingCharTurn: false, currentActorId: 'user', charQueue: [] });
    expect(host.querySelector('[role=alert]')).toBeNull();
});

it('失败只请求一次，原处显示原因；重试从没行动的角色接着走', async () => {
    await act(async () => root.unmount()); await twoCharacters();
    await reply(decision);
    answers[1].reject(new TypeError('Failed to fetch')); await settle();
    expect(answers).toHaveLength(2);
    expect(await actors()).toBe(1);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('没能行动');
    expect(os.addToast).not.toHaveBeenCalled();
    await click(button('重试'));
    expect(answers).toHaveLength(3);
    await reply(decision);
    expect(await actors()).toBe(2);
    expect(host.querySelector('[role=alert]')).toBeNull();
});

it('主线剧情生成失败可重试，等待期间不能再发起行动', async () => {
    roll(0.1); await click(button('吃瓜'));
    expect(answers).toHaveLength(1);
    expect(button('吃瓜')).toBeFalsy();
    answers[0].resolve(new Response('{}', { status: 401 })); await settle();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('主线编剧室卡壳了');
    expect((await load()).actionLog).toEqual([]);
    await click(button('重试'));
    await reply({ headline: '大新闻', eventType: 'gossip', eventDescription: '主线', involvedNpcIds: [] });
    expect((await load()).actionLog.some(a => a.storyKind === 'main_plot')).toBe(true);
});

const openResetDialog = async () => { for (const item of [...host.querySelectorAll('button')].slice(0, 4)) { if (button('直接结束游戏')) return; if (!item.textContent) await click(item); } };

it('小结生成失败时城市不重置，弹窗里显示原因', async () => {
    await openResetDialog();
    await click(button('确定'));
    answers[0].resolve(new Response('{}', { status: 504 })); await settle();
    expect(host.querySelector('.retro-window [role=alert]')).toBeTruthy();
    expect((await load()).createdAt).toBe(1);
});

it('主线剧情生成期间重置过的城市不会被旧城市写回', async () => {
    roll(0.1); await click(button('吃瓜'));
    await DB.saveLifeSimState({ ...createNewLifeSimState(), createdAt: 2 });
    await reply({ headline: '大新闻', eventType: 'gossip', eventDescription: '主线', involvedNpcIds: [] });
    expect((await load()).createdAt).toBe(2);
});

it('主线剧情失败后重置城市，失败提示和重试不带到新城市', async () => {
    roll(0.1); await click(button('吃瓜'));
    answers[0].resolve(new Response('{}', { status: 504 })); await settle();
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    vi.mocked(Math.random).mockRestore();
    await openResetDialog(); await click(button('直接结束游戏'));
    expect((await load()).createdAt).not.toBe(1);
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(button('重试')).toBeFalsy();
    expect(answers).toHaveLength(1);
});

it('小结卡片发到一半失败后重试，不重新请求，已发过的角色不收到第二张', async () => {
    await act(async () => root.unmount());
    os.characters = [{ id: 'c1', name: '角色', avatar: '' }, { id: 'c2', name: '另一角色', avatar: '' }];
    await mount();
    const sent: string[] = [];
    let failOnce = true;
    vi.spyOn(DB, 'saveMessage').mockImplementation(async (msg: any) => {
        if (msg.charId === 'c2' && failOnce) { failOnce = false; throw new Error('磁盘已满'); }
        sent.push(msg.charId); return 1;
    });
    await openResetDialog(); await click(button('确定'));
    await reply({ summary: '热闹的一局' });
    expect(sent).toEqual(['c1']);
    await click(button('重试'));
    expect(answers).toHaveLength(1);
    expect(sent).toEqual(['c1', 'c2']);
    expect((await load()).createdAt).not.toBe(1);
});
