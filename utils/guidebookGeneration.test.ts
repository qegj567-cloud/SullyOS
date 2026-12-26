// @vitest-environment jsdom
// 攻略本：停在开场的存档能继续；等模型期间换局、删局，结果不写错地方。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import GuidebookApp from '../apps/GuidebookApp';
import { DB } from './db';
import { settleTurns } from './testSettle';
import { dismissGeneration } from './generationRuns';

const os = vi.hoisted(() => ({
    characters: [{ id: 'g1', name: '角色', avatar: '' }], userProfile: { name: '小明' }, apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' },
    addToast: vi.fn(), closeApp: vi.fn(), updateCharacter: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async (_: unknown, messages: unknown) => messages), buildCoreContext: vi.fn(async () => '') } }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {}; // jsdom 没有实现
let host: HTMLDivElement, root: Root;
let answer: (response: Response) => void;
const settle = () => act(settleTurns);
const reply = async (content: unknown) => { answer(Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })); await settle(); };
const click = async (node: Element | null | undefined) => { expect(node).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim().includes(text));
const session = (id: string, extra: any = {}) => ({
    id, charId: 'g1', status: 'playing', initialAffinity: 50, currentAffinity: 50, currentRound: 0, maxRounds: 5, mode: 'manual', rounds: [], createdAt: 1, lastPlayedAt: 1,
    openingSequence: JSON.stringify([{ speaker: 'gm', text: `${id}的开场` }]), ...extra,
}) as any;
const load = async (id: string) => (await DB.getAllGuidebookSessions()).find(s => s.id === id);
const mount = async () => { await act(async () => root.render(createElement(GuidebookApp))); await settle(); };
const openArchive = (index = 0) => click(host.querySelectorAll('.cursor-pointer')[index]);
const back = () => click(host.querySelector('button'));

beforeEach(() => {
    os.addToast.mockClear(); os.updateCharacter.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise<Response>((resolve, reject) => { answer = resolve; init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    for (const id of ['play:甲', 'play:乙', 'play:丙', 'opening']) dismissGeneration(`guidebook:${id}`);
    for (const s of await DB.getAllGuidebookSessions()) await DB.deleteGuidebookSession(s.id);
});

it('停在开场的旧存档重新打开后接着开场，跳过即可继续玩', async () => {
    await DB.saveGuidebookSession(session('stuck', { status: 'opening' }));
    await mount(); await openArchive();
    await click(button('跳过'));
    expect(button('提交本回合')).toBeTruthy();
    expect((await load('stuck'))!.status).toBe('playing');
});

it('开场内容损坏的旧存档直接进入游戏', async () => {
    await DB.saveGuidebookSession(session('stuck', { status: 'opening', openingSequence: undefined }));
    await mount(); await openArchive();
    expect(button('提交本回合')).toBeTruthy();
    expect((await load('stuck'))!.status).toBe('playing');
});

it('生成开场期间退回大厅，不被拉走，存档之后能继续', async () => {
    await mount();
    await click([...host.querySelectorAll('button')].find(item => item.textContent?.includes('角色')));
    await click([...host.querySelectorAll('button')].at(-1));
    expect(fetch).toHaveBeenCalledOnce();
    await back();
    await reply({ segments: [{ speaker: 'gm', text: '雨夜开场' }, { speaker: 'char', text: '你好' }] });
    expect(host.textContent).toContain('选择攻略你的角色');
    await openArchive(); await click(button('跳过'));
    expect(button('提交本回合')).toBeTruthy();
});

const options = [0, 1, 2].map(i => ({ text: `选项${i}`, affinity: i }));
const round = (id: string) => ({ id, roundNumber: 1, scenario: '场景', options, gmNarration: '旁白', charInnerThought: '', charChoice: 0, charReaction: '', affinityBefore: 50, affinityAfter: 50, timestamp: 1 });

it('结算期间打开另一局，结果只写回原局，也不改界面', async () => {
    await DB.saveGuidebookSession(session('甲', { rounds: [round('r1')], currentRound: 1, lastPlayedAt: 2 }));
    await DB.saveGuidebookSession(session('乙'));
    await mount(); await openArchive(0);
    await click(button('生成结算卡片'));
    await back(); await click(button('返回大厅') || button('退出') || button('离开'));
    await openArchive(1);
    expect(host.textContent).toContain('乙的开场');
    await reply({ verdict: '很开心', title: '结局', highlights: [], charNewInsight: '新认识' });
    expect((await load('甲'))!.status).toBe('ended');
    expect((await load('乙'))!.status).toBe('playing');
    expect(host.textContent).toContain('乙的开场');
    expect(os.updateCharacter.mock.calls[0][1]({ guidebookInsights: ['旧认识'] })).toEqual({ guidebookInsights: ['旧认识', '新认识'] });
});

it('结算期间删除的存档不会被写回', async () => {
    await DB.saveGuidebookSession(session('甲', { rounds: [round('r1')], currentRound: 1 }));
    await mount(); await openArchive();
    await click(button('生成结算卡片'));
    await DB.deleteGuidebookSession('甲');
    await reply({ verdict: '很开心', title: '结局', highlights: [], charNewInsight: '新认识' });
    expect(await load('甲')).toBeUndefined();
    expect(os.updateCharacter).not.toHaveBeenCalled();
});

const next = { choice: 0, gm_narration: '旁白', inner_thought: '', reaction: '好', next_options: { options, scenario: '下一幕' } };

it('提交回合失败后离开再回来，选项和原因都在，可直接重试且只记一个回合', async () => {
    await DB.saveGuidebookSession(session('甲'));
    await mount(); await openArchive();
    await click(button('AI 一键填入'));
    await act(async () => root.unmount());
    await reply({ options, scenario: '雨天' });
    root = createRoot(host); await mount(); await openArchive();
    expect(host.textContent).toContain('选项2');
    await click(button('提交本回合'));
    answer(new Response('{}', { status: 504 })); await settle();
    await act(async () => root.unmount()); root = createRoot(host); await mount(); await openArchive();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请求失败');
    await click(button('重试'));
    await reply(next);
    const saved = (await load('甲'))!;
    expect(saved.rounds).toHaveLength(1);
    expect(saved.rounds[0].options.map(o => o.text)).toEqual(['选项0', '选项1', '选项2']);
});

it('回合可以停止：请求中断、不写入，选项还在', async () => {
    await DB.saveGuidebookSession(session('丙'));
    await mount(); await openArchive();
    await click(button('AI 一键填入')); await reply({ options });
    await click(button('提交本回合'));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000); await click(button('停止')); vi.mocked(Date.now).mockRestore();
    expect((fetch as any).mock.calls[1][1].signal.aborted).toBe(true);
    expect((await load('丙'))!.rounds).toEqual([]);
    expect(host.textContent).toContain('选项2');
    expect(host.querySelector('[role=alert]')).toBeNull();
});

it('回合在大厅期间完成，点开存档是最新进度，能接着提交', async () => {
    await DB.saveGuidebookSession(session('甲'));
    await mount(); await openArchive();
    await click(button('AI 一键填入')); await reply({ options });
    await click(button('提交本回合'));
    await back();
    await reply(next);
    await openArchive();
    expect(host.textContent).toContain('1/5');
    await click(button('提交本回合')); await reply(next);
    expect((await load('甲'))!.rounds).toHaveLength(2);
    expect(host.querySelector('[role=alert]')).toBeNull();
});

it('结算在大厅期间完成，点开存档是结算后的样子', async () => {
    await DB.saveGuidebookSession(session('甲', { rounds: [round('r1')], currentRound: 1 }));
    await mount(); await openArchive();
    await click(button('生成结算卡片'));
    await back(); await click(button('返回大厅') || button('退出') || button('离开'));
    await reply({ verdict: '很开心', title: '结局', highlights: [], charNewInsight: '新认识' });
    await openArchive();
    expect(button('生成结算卡片')).toBeUndefined();
    expect(button('提交本回合')).toBeUndefined();
});
