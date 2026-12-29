// @vitest-environment jsdom
// 群聊生成期间的数据保护：经真实的群聊页面和库走一遍，只把模型请求换成手动放行的假回复。
import { settleTurns } from '../testSettle';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB } from '../db';
import type { GroupProfile } from '../../types';

const { os, modelCalls } = vi.hoisted(() => ({ os: {} as any, modelCalls: [] as { body: string; purpose?: string; charId?: string; reply(content: string): void; fail(error: Error): void }[] }));
vi.mock('../../context/OSContext', () => ({ useOS: () => os }));
vi.mock('../safeApi', async importOriginal => ({
    ...await importOriginal<typeof import('../safeApi')>(),
    safeFetchJson: (_url: string, init: RequestInit, _r: number, _t: number, meta: any) => new Promise((resolve, reject) => {
        modelCalls.push({
            body: String(init.body), purpose: meta?.purpose, charId: meta?.charId, fail: reject,
            reply: content => resolve({ choices: [{ message: { content } }] }),
        });
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }),
}));
vi.mock('../memoryPalace/pipeline', async importOriginal => ({ ...await importOriginal<typeof import('../memoryPalace/pipeline')>(), injectMemoryPalace: async () => {} }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const { default: GroupChat } = await import('../../apps/GroupChat');
const members = ['m1', 'm2'].map((id, i) => ({ id, name: ['小明', '小红'][i], avatar: '', systemPrompt: '', description: '', memories: [], emotionConfig: { enabled: false }, memoryPalaceEnabled: false }));
let root: Root;
let host: HTMLDivElement;

const pause = () => settleTurns(40);
async function press(run: () => unknown) {
    await act(async () => { run(); await pause(); });
    await act(pause);
}
const until = async (check: () => void | Promise<void>) => { await act(async () => { await vi.waitFor(check, { timeout: 8000, interval: 30 }); }); await act(pause); };
const contents = async (groupId: string) => (await DB.getGroupMessages(groupId)).map(m => m.content);
const thread = () => host.querySelector('.sully-chat-messages')?.textContent || '';
const say = (groupId: string, charId: string, content: string) => DB.saveMessage({ charId, groupId, role: charId === 'user' ? 'user' : 'assistant', type: 'text', content });
const buttonBy = (match: (item: HTMLButtonElement) => boolean) => [...document.querySelectorAll('button')].find(match);
const clickText = (label: string) => press(() => {
    const found = buttonBy(item => item.textContent?.trim() === label);
    expect(found, label).toBeDefined();
    found!.click();
});

async function mount(groups: GroupProfile[]) {
    for (const group of groups) await DB.saveGroup(group);
    Object.assign(os, {
        closeApp: vi.fn(), groups, characters: members, characterGroups: [], customThemes: [], apiPresets: [],
        createGroup: vi.fn(), updateCharacter: vi.fn(), updateTheme: vi.fn(), addToast: vi.fn(), registerBackHandler: () => () => {},
        apiConfig: { baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model', stream: false }, memoryPalaceConfig: {},
        userProfile: { name: '用户', avatar: '', bio: '' }, theme: {}, realtimeConfig: {},
        updateGroup: async (id: string, updates: any) => {
            const next = await DB.updateGroup(id, updates);
            if (next) os.groups = os.groups.map((g: GroupProfile) => g.id === id ? next : g);
            return next;
        },
        deleteGroup: (id: string) => DB.deleteGroup(id),
    });
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await press(() => root.render(createElement(GroupChat)));
}
const enter = async (name: string) => {
    if (!host.querySelector('.sully-group-list')) await press(() => host.querySelector<HTMLButtonElement>('.sully-chat-back')!.click());
    await press(() => [...host.querySelectorAll<HTMLElement>('.sully-group-list-item')].find(item => item.textContent?.includes(name))!.click());
};
const generateKey = () => press(() => host.querySelector<HTMLButtonElement>('.sully-chat-trigger')!.click());
/** 点停止：一轮刚开始半秒内的点按不算停止。 */
const stop = async () => { await act(() => new Promise(resolve => setTimeout(resolve, 520))); await generateKey(); };
const reroll = async () => {
    const calls = modelCalls.length;
    if (!buttonBy(item => item.textContent?.trim() === '重新生成')) await press(() => host.querySelector<HTMLButtonElement>('.sully-chat-actions-button')!.click());
    await clickText('重新生成');
    await press(() => [...document.querySelectorAll('button')].filter(item => item.textContent?.trim() === '重新生成').at(-1)!.click());
    return calls;
};
const alertText = () => host.querySelector('.sully-chat-messages [role=alert]')?.textContent ?? undefined;
const requested = (count: number) => until(() => expect(modelCalls.length).toBe(count));
const director = (...lines: [string, string][]) => JSON.stringify(lines.map(([charId, content]) => ({ charId, content })));
const newGroup = (name: string, patch: Partial<GroupProfile> = {}): GroupProfile => ({ id: `${name}-${crypto.randomUUID()}`, name, members: ['m1', 'm2'], createdAt: 1, ...patch });

beforeEach(() => { modelCalls.length = 0; localStorage.clear(); HTMLElement.prototype.scrollTo = vi.fn(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('导演模式重新生成：停止、失败、没配 API 都留旧回复；整轮到手才替换', async () => {
    const group = newGroup('甲群');
    for (const [who, text] of [['user', '在吗'], ['m1', '旧回复一'], ['m2', '旧回复二']]) await say(group.id, who, text);
    await mount([group]);
    await enter('甲群');
    const old = ['在吗', '旧回复一', '旧回复二'];
    const kept = async () => {
        await act(pause);
        expect(thread()).toContain('旧回复二');
        expect(await contents(group.id)).toEqual(old);
    };

    await reroll();
    await requested(1);
    expect(thread()).not.toContain('旧回复一');
    // 旧回复只作为旧稿出现一次，不混在群历史里
    expect(modelCalls[0].body.split('旧回复一')).toHaveLength(2);
    await stop();
    await kept();

    await reroll();
    await requested(2);
    await press(() => modelCalls[1].fail(new TypeError('Failed to fetch')));
    await kept();
    // 原因留在消息流末尾，不弹提示条、不露英文原文；离开再回来还在，发新的一轮才清
    expect(alertText()).toContain('API 请求失败');
    expect(alertText()).not.toContain('Failed to fetch');
    expect(os.addToast).not.toHaveBeenCalledWith(expect.anything(), 'error');

    const configured = os.apiConfig;
    os.apiConfig = { baseUrl: '', apiKey: '', model: '' };
    await enter('甲群');
    expect(alertText()).toContain('API 请求失败');
    await clickText('重试');
    await kept();
    expect(alertText()).toContain('尚未配置 API');
    expect(modelCalls).toHaveLength(2);
    os.apiConfig = configured;
    await enter('甲群');

    await clickText('重试');
    await requested(3);
    expect(alertText()).toBeUndefined();
    await press(() => modelCalls[2].reply(director(['m1', '新回复'])));
    await until(async () => expect(await contents(group.id)).toEqual(['在吗', '新回复']));
    expect(thread()).toContain('新回复');
    expect(thread()).not.toContain('旧回复');
}, 30_000);

it('轮询模式重新生成：播放到一半点停止，撤掉半截留旧回复；全部发完才删旧的', async () => {
    const group = newGroup('乙群', { replyMode: 'roundRobin' });
    for (const [who, text] of [['user', '在吗'], ['m1', '旧回复']]) await say(group.id, who, text);
    await mount([group]);
    await enter('乙群');
    const play = async (from: number, a: string, b: string) => {
        await requested(from + 2);
        await press(() => modelCalls.slice(from).forEach(call => call.reply(call.charId === 'm1' ? a : b)));
        await requested(from + 3);
        await press(() => modelCalls[from + 2].reply('{"timeline":[{"ref":"A1"},{"ref":"B1"}],"callbacks":[]}'));
    };

    await play(await reroll(), '半截一', `半截二${'，还有'.repeat(20)}`);
    await until(async () => expect(await contents(group.id)).toEqual(['在吗', '旧回复', '半截一']));
    expect(thread()).toContain('半截一');
    expect(thread()).not.toContain('旧回复');
    await generateKey();
    await until(async () => expect(await contents(group.id)).toEqual(['在吗', '旧回复']));
    expect(thread()).toContain('旧回复');
    expect(thread()).not.toContain('半截');

    await play(await reroll(), '新的一', '新的二');
    await until(async () => expect(await contents(group.id)).toEqual(['在吗', '新的一', '新的二']));
}, 30_000);

it('一个群在重新生成时切到别的群：各写各的，离开页面后台跑完也照常替换', async () => {
    const [a, b] = [newGroup('甲群'), newGroup('乙群')];
    for (const group of [a, b]) { await say(group.id, 'user', `${group.name}在吗`); await say(group.id, 'm1', `${group.name}旧回复`); }
    await mount([a, b]);
    await enter('甲群');
    await reroll();
    await requested(1);
    await enter('乙群');
    expect(thread()).toContain('乙群旧回复');
    await reroll();
    await requested(2);
    await act(async () => root.unmount());
    root = createRoot(host);
    await press(() => root.render(createElement(GroupChat)));
    await enter('甲群');
    expect(thread()).not.toContain('甲群旧回复');
    await press(() => { modelCalls[0].reply(director(['m2', '甲群新回复'])); modelCalls[1].reply('不是 JSON'); });
    await until(async () => expect(await contents(a.id)).toEqual(['甲群在吗', '甲群新回复']));
    expect(await contents(b.id)).toEqual(['乙群在吗', '乙群旧回复']);
    expect(thread()).toContain('甲群新回复');
}, 30_000);

it('公共话题盒整理期间切群、改群、解散：不切回原群，不盖掉改动，不把解散的群写回来', async () => {
    const oldBox = { id: 'box-old', groupId: '', title: '旧盒', summary: '旧总结', sourceStartMessageId: 0, sourceEndMessageId: 0, messageCount: 1, participants: [], createdAt: 1, updatedAt: 1 };
    const [a, b] = [newGroup('甲群', { topicBoxes: [oldBox] }), newGroup('乙群')];
    for (let i = 0; i < 310; i++) await say(a.id, i % 2 ? 'm1' : 'user', `消息${i}`);
    await say(b.id, 'user', '乙群在吗');
    const topics = () => modelCalls.filter(call => call.purpose === '群话题归档总结');
    const finishTopic = () => topics().at(-1)!.reply('{"title":"新盒","summary":"新总结"}');
    await mount([a, b]);
    os.apiConfig = { ...os.apiConfig, maxTokens: 32000 };
    os.memoryPalaceConfig = { lightLLM: { baseUrl: 'https://memory.test/v1', model: 'memory-model', maxTokens: 16001 } };
    const round = async (nth: number) => {
        await enter('甲群');
        await generateKey();
        const rounds = () => modelCalls.filter(call => call.purpose === '群聊导演回复');
        await until(() => expect(rounds()).toHaveLength(nth));
        await press(() => rounds()[nth - 1].reply(director(['m1', '收到'])));
        await until(() => expect(topics()).toHaveLength(nth));
    };

    await round(1);
    expect(JSON.parse(topics()[0].body)).toMatchObject({ model: 'memory-model', max_tokens: 16001 });
    await enter('乙群');
    await DB.updateGroup(a.id, latest => ({ name: '甲群改名', topicBoxes: latest.topicBoxes!.map(box => ({ ...box, summary: '手改的总结' })) }));
    await press(() => finishTopic());
    const saved = (await DB.getGroups()).find(g => g.id === a.id)!;
    expect(saved.name).toBe('甲群改名');
    expect(saved.topicBoxes?.map(box => box.summary)).toEqual(['手改的总结', '新总结']);
    expect(thread()).toContain('乙群在吗');
    expect((await DB.getMessagesByCharId('m1', true)).filter(m => m.type === 'group_topic_card' && m.metadata.groupTopicBox.groupId === a.id)).toHaveLength(1);

    for (let i = 0; i < 110; i++) await say(a.id, 'user', `又一条${i}`);
    delete os.memoryPalaceConfig.lightLLM.maxTokens;
    await round(2);
    expect(JSON.parse(topics()[1].body)).toMatchObject({ model: 'memory-model', max_tokens: 4000 });
    await enter('乙群');
    await DB.deleteGroup(a.id);
    await press(() => finishTopic());
    expect((await DB.getGroups()).map(g => g.id)).not.toContain(a.id);
    expect((await DB.getMessagesByCharId('m1', true)).filter(m => m.type === 'group_topic_card' && m.metadata.groupTopicBox.groupId === a.id)).toHaveLength(1);
}, 30_000);

it('发送后这一轮失败：原因只在这个群里，重试不重复写入用户的话；全员没接上也有原因', async () => {
    const [a, b] = [newGroup('甲群', { replyMode: 'roundRobin' }), newGroup('乙群')];
    await say(a.id, 'user', '在吗'); await say(b.id, 'user', '乙群在吗');
    await mount([a, b]);
    await enter('甲群');
    await generateKey();
    await requested(2);
    await press(() => modelCalls.forEach(call => call.fail(new TypeError('Failed to fetch'))));
    expect(alertText()).toContain('API 请求失败');
    await enter('乙群');
    expect(alertText()).toBeUndefined();
    await enter('甲群');
    await clickText('重试');
    await requested(4);
    expect(await contents(a.id)).toEqual(['在吗']);
    expect(alertText()).toBeUndefined();
    await stop();
    expect(alertText()).toBeUndefined();
}, 30_000);

it('手动整理话题盒：能停；失败写在群设置里可重试，自动整理失败不显示', async () => {
    const group = newGroup('甲群');
    for (let i = 0; i < 310; i++) await say(group.id, 'user', `消息${i}`);
    await mount([group]);
    await enter('甲群');
    await press(() => host.querySelector<HTMLButtonElement>('.sully-chat-actions-button')!.click());
    await clickText('群设置');
    const start = async () => { await clickText('立即整理当前可归档内容'); };
    const settingsAlert = () => document.querySelector('[role=alert]')?.textContent;
    if (!buttonBy(item => item.textContent?.trim() === '立即整理当前可归档内容')) await press(() => [...document.querySelectorAll('button')].find(item => item.textContent?.includes('公共话题盒'))!.click());
    await start();
    await requested(1);
    await act(() => new Promise(resolve => setTimeout(resolve, 520)));
    await clickText('停止');
    expect(settingsAlert()).toBeUndefined();
    await start();
    await requested(2);
    await press(() => modelCalls[1].fail(new TypeError('Failed to fetch')));
    expect(settingsAlert()).toContain('API 请求失败');
    await clickText('重试');
    await requested(3);
    await press(() => modelCalls[2].reply('{"title":"新盒","summary":"新总结"}'));
    expect((await DB.getGroups()).find(g => g.id === group.id)!.topicBoxes).toHaveLength(1);
    expect(settingsAlert()).toBeUndefined();
}, 30_000);
