// @vitest-environment jsdom
// 跑团：重新推演拿到新旁白才换掉旧的；等模型期间改的设置、别处写入的回合都保留。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import GameApp from '../apps/GameApp';
import { DB } from './db';
import { settleTurns } from './testSettle';
import { dismissGeneration } from './generationRuns';

const os = vi.hoisted(() => ({
    characters: [{ id: 'c1', name: '角色', avatar: '', memories: [] as any[] }], characterGroups: [], userProfile: { name: '小明' },
    apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }, addToast: vi.fn(), closeApp: vi.fn(), updateCharacter: vi.fn(async (_id: string, _updates: any) => {}),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: vi.fn(async () => []) }));
vi.mock('./context', () => ({ ContextBuilder: {
    buildGroupSharedScene: () => ({ text: '', worldviewIsShared: false, sharedWorldbookIds: new Set() }), buildCoreContext: async () => '',
    buildGroupWorldbookRequest: ({ history, render }: any) => render({ before: '', after: '' }, history),
} }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {}; // jsdom 没有实现
let host: HTMLDivElement, root: Root;
let answers: Array<(response: Response) => void>;
const settle = () => act(settleTurns);
const reply = async (content: unknown, index = answers.length - 1) => {
    answers[index](Response.json({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] })); await settle();
};
const fail = async () => { answers.at(-1)!(new Response('{}', { status: 504 })); await settle(); };
const click = async (node: Element | null | undefined) => { expect(node).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const button = (text: string) => [...document.querySelectorAll('button')].filter(item => item.textContent?.trim().includes(text)).at(-1);
const log = (id: string, role: string, content: string) => ({ id, role, content, timestamp: 1, ...(role === 'player' ? { speakerName: '小明' } : {}) });
const game = (extra: any = {}) => ({
    id: 'g1', title: '旧城', theme: 'fantasy', worldSetting: '设定', playerCharIds: ['c1'], logs: [log('l1', 'gm', '序章'), log('l2', 'player', '推门'), log('l3', 'gm', '旧旁白')],
    status: { location: '', health: 100, sanity: 100, gold: 5, inventory: [] }, suggestedActions: [{ label: '原来的建议', type: 'neutral' }], createdAt: 1, lastPlayedAt: 1, ...extra,
}) as any;
const load = async () => (await DB.getAllGames())[0];
const contents = async () => (await load()).logs.map(l => l.content);
const mount = async () => { await act(async () => root.render(createElement(GameApp))); await settle(); await click([...host.querySelectorAll('.cursor-pointer')].find(item => item.textContent?.includes('旧城'))); };
const act1 = () => click(button('原来的建议'));
const reroll = async () => { await click(host.querySelector('button[title="重新生成上一轮"]')); await click(button('重新生成')); };

beforeEach(() => {
    os.characters = [{ id: 'c1', name: '角色', avatar: '', memories: [] }];
    answers = []; os.addToast.mockClear(); os.updateCharacter.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise<Response>((resolve, reject) => { answers.push(resolve); init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
    // 生成状态留在模块里，收掉没答完的请求再清
    answers.forEach(resolve => resolve(new Response('{}', { status: 504 }))); await settle();
    for (const kind of ['turn', 'summary', 'archive']) dismissGeneration(`game:${kind}:g1`);
    await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    for (const g of await DB.getAllGames()) await DB.deleteGame(g.id);
});

it('重新推演失败时旧旁白还在界面和存档里', async () => {
    await DB.saveGame(game()); await mount(); await reroll();
    expect((fetch as any).mock.calls[0][1].body).not.toContain('旧旁白');
    await fail();
    expect(host.textContent).toContain('旧旁白');
    await act1();
    expect((await contents()).slice(0, 3)).toEqual(['序章', '推门', '旧旁白']);
});

it('重新推演成功后只换掉旧的那一轮', async () => {
    await DB.saveGame(game()); await mount(); await reroll();
    await reply({ gm_narrative: '新旁白' });
    expect(await contents()).toEqual(['序章', '推门', '新旁白']);
});

it('推演失败后行动建议还在', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    await fail();
    expect((await load()).suggestedActions).toEqual([{ label: '原来的建议', type: 'neutral' }]);
    expect(button('原来的建议')).toBeTruthy();
});

it('推演期间存档有别的改动，结果接在最新内容后面', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    const current = await load();
    await DB.saveGame({ ...current, diceDisabled: true, sanityLocked: true, status: { ...current.status, gold: 50 }, logs: [...current.logs, log('other', 'gm', '另一处写入') as any] });
    await reply({ gm_narrative: '新旁白', goldChange: 3, sanityChange: -20 });
    const saved = await load();
    expect(saved.logs.map(l => l.content)).toEqual(['序章', '推门', '旧旁白', '原来的建议', '另一处写入', '新旁白']);
    expect(saved).toMatchObject({ diceDisabled: true, sanityLocked: true, status: { gold: 53, sanity: 100 } });
});

it('推演期间被删除或重置的存档不会被写回', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    await DB.saveGame(game({ logs: [log('init', 'gm', '重置后') as any] }));
    await reply({ gm_narrative: '新旁白' });
    expect(await contents()).toEqual(['重置后']);
});

it('推演失败后重试只接着推演，不重复写玩家那一条；离开再回来仍能重试', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    await fail();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请求失败');
    await act(async () => root.unmount()); root = createRoot(host); await mount();
    await click(button('重试'));
    await reply({ gm_narrative: '新旁白' });
    expect(await contents()).toEqual(['序章', '推门', '旧旁白', '原来的建议', '新旁白']);
});

it('推演可以停止：请求中断，玩家那一条保留，行动建议放回来', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000); await click(button('停止')); vi.mocked(Date.now).mockRestore();
    expect((fetch as any).mock.calls[0][1].signal.aborted).toBe(true);
    expect(await contents()).toEqual(['序章', '推门', '旧旁白', '原来的建议']);
    expect((await load()).suggestedActions).toHaveLength(1);
    expect(host.querySelector('[role=alert]')).toBeNull();
});

const longGame = () => game({ logs: Array.from({ length: 24 }, (_, i) => log(`x${i}`, i === 22 ? 'player' : 'gm', `剧情${i}`)), archiveMode: 'auto' });
const options = [{ label: '原来的建议', type: 'neutral' }];

it('自动总结在后台进行，写记忆时接在角色最新的记忆后面', async () => {
    await DB.saveGame(longGame()); await mount(); await act1();
    await reply({ gm_narrative: '新旁白', suggested_actions: options });
    expect(answers).toHaveLength(2);
    expect(button('原来的建议')).toBeTruthy();
    await reply('一段前情');
    expect((await load()).summaries).toHaveLength(1);
    expect(os.updateCharacter.mock.calls[0][1]({ memories: [{ id: 'other' }] }).memories).toHaveLength(2);
});

it('自动总结失败不打扰、不折叠原文，隔 10 回合再试', async () => {
    await DB.saveGame(longGame()); await mount(); await act1();
    await reply({ gm_narrative: '新旁白', suggested_actions: options });
    await reply('');
    expect((await load()).logs.some(l => l.archived)).toBe(false);
    expect(host.querySelector('[role=alert]')).toBeNull();
    for (let turn = 1; turn <= 9; turn += 1) { await act1(); await reply({ gm_narrative: `第${turn}回合`, suggested_actions: options }); }
    expect(answers).toHaveLength(11);
    await act1(); await reply({ gm_narrative: '第10回合', suggested_actions: options });
    expect(answers).toHaveLength(13);
    await reply('一段前情');
    expect((await load()).summaries).toHaveLength(1);
}, 20_000);

it('失败后回退剧情，失败提示和重试一起收起', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    await fail();
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    await click([...host.querySelectorAll('button')].filter(item => /回退|Rollback/.test(item.textContent || '')).at(-2));
    await click(button('确认回退'));
    expect(await contents()).toEqual(['序章', '推门', '旧旁白']);
    expect(host.querySelector('[role=alert]')).toBeNull();
});

it('行动没能写进存档时，重试重新提交该行动，不去重推更早的一轮', async () => {
    await DB.saveGame(game()); await mount();
    vi.spyOn(DB, 'updateGame').mockRejectedValueOnce(new Error('磁盘已满'));
    await act1();
    expect(answers).toHaveLength(0);
    await click(button('重试'));
    await reply({ gm_narrative: '新旁白' });
    expect(await contents()).toEqual(['序章', '推门', '旧旁白', '原来的建议', '新旁白']);
});

it('归档写到一半失败后重试，不重新总结，已写过的角色不收到第二份', async () => {
    os.characters = [{ id: 'c1', name: '角色', avatar: '', memories: [] }, { id: 'c2', name: '另一角色', avatar: '', memories: [] }];
    const sent: string[] = [];
    let failOnce = true;
    vi.spyOn(DB, 'saveMessage').mockImplementation(async (msg: any) => {
        if (msg.charId === 'c2' && failOnce) { failOnce = false; throw new Error('磁盘已满'); }
        sent.push(msg.charId); return 1;
    });
    await DB.saveGame(game({ playerCharIds: ['c1', 'c2'] })); await mount();
    await click(host.querySelector('button.-mr-2')); await click(button('归档记忆并退出'));
    await reply('探索了地牢');
    expect(sent).toEqual(['c1']);
    await click(button('重试'));
    expect(answers).toHaveLength(1);
    expect(sent).toEqual(['c1', 'c2']);
    const memories = os.updateCharacter.mock.calls.filter(call => call[0] === 'c1').reduce((all, call) => call[1]({ memories: all }).memories, [] as any[]);
    expect(memories).toHaveLength(1);
});

const openSaved = () => click([...host.querySelectorAll('.cursor-pointer')].find(item => item.textContent?.includes('旧城')));

it('推演时返回大厅，完成后点开存档看得到新旁白，重新推演只换掉这一轮', async () => {
    await DB.saveGame(game()); await mount(); await act1();
    await click(host.querySelector('button.-mr-2')); await click(button('暂时离开'));
    await reply({ gm_narrative: '新旁白', goldChange: 3 });
    await openSaved();
    expect(host.textContent).toContain('新旁白');
    await reroll();
    expect(answers).toHaveLength(2);
    await reply({ gm_narrative: '再来旁白' });
    expect(await contents()).toEqual(['序章', '推门', '旧旁白', '原来的建议', '再来旁白']);
});

const rollbackButtons = () => [...host.querySelectorAll('button')].filter(item => /回退|Rollback/.test(item.textContent || ''));

it('确认回退前这条旁白已被新的一轮换掉：剧情不动，并说明原因', async () => {
    await DB.saveGame(game()); await mount(); await reroll();
    await click(rollbackButtons().at(-1));
    await reply({ gm_narrative: '新旁白' });
    await click(button('确认回退'));
    expect(await contents()).toEqual(['序章', '推门', '新旁白']);
    const toasts = os.addToast.mock.calls.map(call => call[0]).join();
    expect(toasts).toContain('该记录已被替换');
    expect(toasts).not.toContain('时间回溯成功');
});
