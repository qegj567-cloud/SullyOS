// @vitest-environment jsdom
// 查手机的生成：等待期间的删改不被旧内容盖回；失败不发卡、不提示成功、不归档，原因写在原处并能重试；停止后不写入；离开再回来仍能停。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CheckPhone from '../apps/CheckPhone';
import { AppID, type CharacterProfile } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { DB } from './db';
import { dismissGeneration } from './generationRuns';

const mocks = vi.hoisted(() => ({ useOS: vi.fn(), toast: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: mocks.useOS }));
vi.mock('../apps/PersonaSim', () => ({ default: () => null, LifeLog: () => null, generatePersonaScript: vi.fn() }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_input: unknown, messages: unknown[]) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let characters: CharacterProfile[];
let writes: Promise<unknown>[];
/** 这个角色的下一次 updateCharacter 写库失败；和真实实现一样，内存此时已经改了。 */
let failUpdate = '';
/** 每次模型请求按顺序等在这里，由用例决定何时返回什么。 */
let calls: Array<{ resolve: (content: string) => void; fail: () => void }>;

const phone = (id: string) => characters.find(c => c.id === id)!.phoneState!;
const patchPhone = (id: string, patch: (state: any) => any) => {
    characters = characters.map(c => c.id === id ? { ...c, phoneState: patch(c.phoneState) } : c);
    writes.push(DB.saveCharacter(characters.find(c => c.id === id)!));
};
const chat = (id: string, detail: string, contactId: string, title: string) => ({ id, type: 'chat', title, detail, timestamp: 1, contactId });
const contact = (id: string, name: string, extra = {}) => ({ id, name, affinity: 0, status: 'friend', kind: 'npc', createdAt: 1, ...extra });

const button = (label: string) => Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes(label))!;
const settle = () => act(async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); });
const render = () => act(async () => { root.render(React.createElement(CheckPhone)); });
const open = async (entryId: string) => {
    await act(async () => {
        appShortcutLaunch.request({ appId: AppID.CheckPhone, entryId, characterId: 'a' });
        root.render(React.createElement(CheckPhone));
    });
};
const clickText = async (text: string) => {
    const node = Array.from(host.querySelectorAll('span,div,button')).reverse().find(el => el.textContent === text)!;
    await act(async () => { node.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
// 发请求之前要现加载模块，是真的读文件，机器忙时要等上几秒，不能只数轮次
const waitCall = async (index: number) => { for (const end = Date.now() + 20_000; calls.length <= index && Date.now() < end;) await settle(); expect(calls.length).toBeGreaterThan(index); };
const statusText = () => [...host.querySelectorAll('[role=alert]')].map(node => node.textContent).join('');
const press = (label: string) => act(async () => button(label).click());
/** 刚发起半秒内的停止不算，测试里把时钟往后拨。 */
const stop = async () => { const now = Date.now(); const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1000); await press('停止'); clock.mockRestore(); };
const successToasts = () => mocks.toast.mock.calls.filter(([, kind]) => kind === 'success');
const cards = async (charId: string) => (await DB.getMessagesByCharId(charId)).filter(m => m.type === 'phone_card');

beforeEach(async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await DB.importFullData({ characters: [], messages: [] } as any);
    calls = []; writes = [];
    // 生成状态存在模块里，不随用例清空
    ['talk:a:b', 'a:contact:ct-n', 'a:session:s', 'a:order'].forEach(part => dismissGeneration(`checkphone:${part}`));
    characters = [
        { id: 'a', name: '小明', phoneState: { contacts: [contact('ct-n', '同事'), contact('ct-b', '小红', { kind: 'real', linkedCharId: 'b' })], records: [] } },
        { id: 'b', name: '小红', phoneState: { contacts: [contact('ct-a', '小明', { kind: 'real', linkedCharId: 'a' })], records: [] } },
    ] as unknown as CharacterProfile[];
    await Promise.all(characters.map(c => DB.saveCharacter(c)));
    failUpdate = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(resolve => calls.push({
        resolve: content => resolve(Response.json({ choices: [{ message: { content } }] })),
        fail: () => resolve(new Response('busy', { status: 504 })),
    })));
    mocks.useOS.mockImplementation(() => ({
        characters, activeCharacterId: 'a', characterGroups: [], apiPresets: [],
        apiConfig: { apiKey: 'test', baseUrl: 'https://example.test/v1', model: 'test' },
        userProfile: { name: '用户' }, closeApp: vi.fn(), addToast: mocks.toast,
        updateCharacter: (id: string, update: any) => {
            const current = characters.find(c => c.id === id);
            if (!current) return Promise.resolve();
            const next = { ...current, ...(typeof update === 'function' ? update(current) : update) };
            characters = characters.map(c => c.id === id ? next : c);
            if (failUpdate === id) { failUpdate = ''; return Promise.reject(new Error('磁盘已满')); }
            const write = DB.saveCharacter(next);
            writes.push(write);
            return write;
        },
    }));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    await Promise.all(writes);
    host.remove(); vi.clearAllMocks(); vi.restoreAllMocks();
});

describe('虚构联系人对话', () => {
    const start = async (detail?: string) => {
        if (detail) patchPhone('a', s => ({ ...s, records: [chat('r', detail, 'ct-n', '同事')] }));
        await open('contacts'); await clickText('同事');
        await act(async () => button(detail ? '偷看后续对话' : '偷看对话').click());
        await waitCall(0);
    };

    it('生成期间删掉的消息不恢复，新内容接在最新原文后面', async () => {
        await start('我: 第一句\n对方: 第二句');
        patchPhone('a', s => ({ ...s, records: [{ ...s.records[0], detail: '对方: 第二句' }] }));
        calls[0].resolve('我: 第三句\n对方: 第四句'); await settle();
        expect(phone('a').records[0].detail).toBe('对方: 第二句\n我: 第三句\n对方: 第四句');
        expect((await cards('a')).map(m => m.metadata.phoneCard.detail)).toEqual([phone('a').records[0].detail]);
        expect((await DB.getCharacter('a'))!.phoneState!.records[0].systemMessageId).toBe((await cards('a'))[0].id);
    });

    it('生成期间清空了对话：不写回，也不往私聊发卡', async () => {
        await start('我: 第一句');
        patchPhone('a', s => ({ ...s, records: [] }));
        calls[0].resolve('对方: 第二句'); await settle();
        expect(phone('a').records).toEqual([]);
        expect(await cards('a')).toEqual([]);
        expect(successToasts()).toEqual([]);
    });

    it('请求失败：旧对话和旧卡片原样保留，不提示成功', async () => {
        await start('我: 第一句');
        const before = phone('a');
        calls[0].fail(); await settle();
        expect(phone('a')).toEqual(before);
        expect(await cards('a')).toEqual([]);
        expect(mocks.toast).not.toHaveBeenCalled();
        expect(statusText()).toContain('本次对话未保存');
        // 重试从原来的原文接着来
        await press('重试'); await waitCall(1); calls[1].resolve('对方: 第二句'); await settle();
        expect(phone('a').records[0].detail).toBe('我: 第一句\n对方: 第二句');
        expect(statusText()).toBe('');
    });

    it('连点只发一次；停止后请求中断、不写入、不提示', async () => {
        await start('我: 第一句');
        const signal = vi.mocked(fetch).mock.calls[0][1]!.signal!;
        const before = phone('a');
        await stop();
        expect(signal.aborted).toBe(true);
        calls[0].resolve('对方: 迟到的一句'); await settle();
        expect(phone('a')).toEqual(before);
        expect(await cards('a')).toEqual([]);
        expect(mocks.toast).not.toHaveBeenCalled();
        expect(button('偷看后续对话')).toBeDefined();
        await act(async () => { const again = button('偷看后续对话'); again.click(); again.click(); });
        await waitCall(1); expect(calls).toHaveLength(2);
        calls[1].resolve('对方: 第二句'); await settle();
        expect(phone('a').records[0].detail).toBe('我: 第一句\n对方: 第二句');
    });

    it('离开查手机再回来：列表和对话里都看得出还在生成，完成后有结果', async () => {
        await start('我: 第一句');
        await act(async () => root.render(null));
        await open('contacts');
        expect(host.textContent).toContain('生成中');
        await clickText('同事');
        expect(button('停止')).toBeDefined();
        calls[0].resolve('对方: 第二句'); await settle();
        expect(host.textContent).toContain('第二句');
        expect(button('停止')).toBeUndefined();
    });
});

describe('真实角色互聊', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `${i % 2 ? '对方' : '我'}: 第${i}句`).join('\n');
    const mirror = (detail: string) => detail.split('\n').map(l => l.startsWith('我') ? l.replace('我', '对方') : l.replace('对方', '我')).join('\n');
    const start = async (detail: string) => {
        patchPhone('a', s => ({ ...s, records: [chat('ra', detail, 'ct-b', '小红')] }));
        patchPhone('b', s => ({ ...s, records: [chat('rb', mirror(detail), 'ct-a', '小明')] }));
        await open('contacts'); await clickText('小红');
        await act(async () => button('继续真实对话').click());
        await waitCall(0);
    };

    it('期间双方删掉的消息都不恢复', async () => {
        await start('我: 旧的\n对方: 留下的');
        patchPhone('a', s => ({ ...s, records: [{ ...s.records[0], detail: '对方: 留下的' }] }));
        patchPhone('b', s => ({ ...s, records: [{ ...s.records[0], detail: '我: 留下的' }] }));
        calls[0].resolve('去吗'); await waitCall(1); calls[1].resolve('去'); await settle();
        expect(phone('a').records[0].detail).toBe('对方: 留下的\n我: 去吗\n对方: 去');
        expect(phone('b').records[0].detail).toBe('我: 留下的\n对方: 去吗\n我: 去');
    });

    it('期间删掉的联系人不恢复，双方都不写', async () => {
        await start('我: 旧的');
        patchPhone('a', s => ({ ...s, contacts: [], records: [] }));
        patchPhone('b', s => ({ ...s, contacts: [], records: [] }));
        calls[0].resolve('去吗'); await waitCall(1); calls[1].resolve('去'); await settle();
        for (const id of ['a', 'b']) {
            expect(phone(id)).toMatchObject({ contacts: [], records: [] });
            expect(await cards(id)).toEqual([]);
        }
        expect(successToasts()).toEqual([]);
    });

    it.each([0, 1])('第 %i 次请求失败：双方都不写、不发卡、不提示成功', async failing => {
        await start('我: 旧的');
        const before = [phone('a'), phone('b')];
        if (failing) { calls[0].resolve('去吗'); await waitCall(1); }
        calls[failing].fail(); await settle();
        expect([phone('a'), phone('b')]).toEqual(before);
        expect([...await cards('a'), ...await cards('b')]).toEqual([]);
        expect(mocks.toast).not.toHaveBeenCalled();
        expect(statusText()).toContain('本次对话未保存');
    });

    it('对方那侧保存失败：双方一起成败，不会一边写了却说未保存', async () => {
        await start('我: 旧的');
        failUpdate = 'b';
        calls[0].resolve('去吗'); await waitCall(1); calls[1].resolve('去'); await settle();
        const details = async () => Promise.all(['a', 'b'].map(async id => (await DB.getCharacter(id))!.phoneState!.records[0].detail));
        expect(await details()).toEqual(['我: 旧的\n我: 去吗\n对方: 去', '对方: 旧的\n对方: 去吗\n我: 去']);
        expect(statusText()).toBe('');
        expect(successToasts()).toHaveLength(1);
    });

    it('写库整体失败：双方都不变，重试只写一段', async () => {
        await start('我: 旧的');
        vi.spyOn(DB, 'updatePhoneStates').mockRejectedValueOnce(new Error('磁盘已满'));
        calls[0].resolve('去吗'); await waitCall(1); calls[1].resolve('去'); await settle();
        expect(phone('a').records[0].detail).toBe('我: 旧的');
        expect(statusText()).toContain('本次对话未保存');
        await press('重试'); await waitCall(2); calls[2].resolve('走吗'); await waitCall(3); calls[3].resolve('走'); await settle();
        expect(phone('a').records[0].detail).toBe('我: 旧的\n我: 走吗\n对方: 走');
        expect(phone('b').records[0].detail).toBe('对方: 旧的\n对方: 走吗\n我: 走');
    });

    it('总结成功：双方各记一条并推进归档位置', async () => {
        await start(lines(98));
        calls[0].resolve('第98句'); await waitCall(1); calls[1].resolve('第99句');
        await waitCall(3); calls[2].resolve('甲的印象'); calls[3].resolve('乙的印象'); await settle();
        const of = (id: string, contactId: string) => phone(id).contacts!.find(c => c.id === contactId)!;
        expect(of('a', 'ct-b')).toMatchObject({ archivedThru: 100, topicBox: [{ text: '甲的印象', span: 100 }] });
        expect(of('b', 'ct-a')).toMatchObject({ archivedThru: 100, topicBox: [{ text: '乙的印象', span: 100 }] });
    });

    it('总结期间删过消息：本次不归档，删掉的不恢复', async () => {
        await start(lines(98));
        calls[0].resolve('第98句'); await waitCall(1); calls[1].resolve('第99句');
        await waitCall(3);
        patchPhone('a', s => ({ ...s, records: [{ ...s.records[0], detail: '我: 只剩这句' }] }));
        calls[2].resolve('甲的印象'); calls[3].resolve('乙的印象'); await settle();
        expect(phone('a').records[0].detail).toBe('我: 只剩这句');
        expect(phone('a').contacts!.find(c => c.id === 'ct-b')!.archivedThru ?? 0).toBe(0);
        expect(phone('b').contacts![0].topicBox ?? []).toEqual([]);
    });

    it('满 100 条但总结失败：不移出上下文，也不留下单边记忆', async () => {
        await start(lines(98));
        calls[0].resolve('第98句'); await waitCall(1); calls[1].resolve('第99句');
        await waitCall(3); calls[2].resolve('这段的印象'); calls[3].fail(); await settle();
        expect(phone('a').records[0].detail.split('\n')).toHaveLength(100);
        for (const id of ['a', 'b']) for (const c of phone(id).contacts!) {
            expect(c.archivedThru ?? 0).toBe(0);
            expect(c.topicBox ?? []).toEqual([]);
        }
        // 之后 9 轮不再自动总结，免得每聊一次多花两次请求；第 10 轮再试一次
        for (let round = 1; round <= 10; round++) {
            const next = calls.length;
            await press('继续真实对话'); await waitCall(next); calls[next].resolve('再聊'); await waitCall(next + 1); calls[next + 1].resolve('好'); await settle();
            expect(calls).toHaveLength(next + (round < 10 ? 2 : 4));
        }
        calls.at(-2)!.resolve('甲的印象'); calls.at(-1)!.resolve('乙的印象'); await settle();
        for (const id of ['a', 'b']) expect(phone(id).contacts!.find(c => c.linkedCharId)!.archivedThru).toBe(100);
    }, 20_000);
});

describe('智能体会话', () => {
    const session = (transcript: string) => ({ id: 's', service: 'assistant', serviceName: '助手', title: '一段对话', transcript, updatedAt: 1 });
    const setTranscript = (transcript: string) => patchPhone('a', s => ({ ...s, aiAgent: { ...s.aiAgent, sessions: [{ ...s.aiAgent.sessions[0], transcript }] } }));
    const transcript = () => phone('a').aiAgent!.sessions![0].transcript;
    const start = async (text: string) => {
        patchPhone('a', s => ({ ...s, aiAgent: { cards: [], sessions: [session(text)] } }));
        await open('aiagent'); await clickText('一段对话');
    };
    const typeAndSend = async (text: string) => {
        const input = host.querySelector('textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => (input.parentElement!.querySelector('button') as HTMLButtonElement).click());
    };

    it('等回复期间编辑、删除的内容保留，回复接在最新内容后面', async () => {
        await start('我: 第一句\n对方: 第二句');
        await typeAndSend('第三句'); await waitCall(0);
        expect(transcript()).toBe('我: 第一句\n对方: 第二句\n对方: 第三句');
        setTranscript('对方: 改过的第二句\n对方: 第三句');
        calls[0].resolve('第四句'); await settle();
        expect(transcript()).toBe('对方: 改过的第二句\n对方: 第三句\n我: 第四句');
    });

    it('发送失败写在原处，重试不重复写入那一句', async () => {
        await start('我: 第一句');
        await typeAndSend('第二句'); await waitCall(0); calls[0].fail(); await settle();
        expect(transcript()).toBe('我: 第一句\n对方: 第二句');
        expect(statusText()).not.toBe('');
        expect(mocks.toast).not.toHaveBeenCalled();
        await press('重试');
        await waitCall(1); calls[1].resolve('第三句'); await settle();
        expect(transcript()).toBe('我: 第一句\n对方: 第二句\n我: 第三句');
    });

    it('自动续写期间的删改保留；空回复不写入、不发卡', async () => {
        await start('我: 第一句\n对方: 第二句');
        await act(async () => button('让 TA 接着问下去').click()); await waitCall(0);
        setTranscript('对方: 第二句');
        calls[0].resolve('我: 第三句'); await settle();
        expect(transcript()).toBe('对方: 第二句\n我: 第三句');
        const sent = (await cards('a')).length;
        await render();
        await act(async () => button('让 TA 接着问下去').click()); await waitCall(1);
        calls[1].resolve('```\n```'); await settle();
        expect(transcript()).toBe('对方: 第二句\n我: 第三句');
        expect(await cards('a')).toHaveLength(sent);
        expect(statusText()).toContain('模型未返回续写内容');
    });

    it('输入的那句没能存下来：留在输入框里，重试仍是发送这句', async () => {
        await start('我: 第一句');
        vi.spyOn(DB, 'updatePhoneStates').mockRejectedValueOnce(new Error('磁盘已满'));
        await typeAndSend('第二句'); await settle();
        expect(calls).toHaveLength(0);
        expect(transcript()).toBe('我: 第一句');
        expect(host.querySelector('textarea')!.value).toBe('第二句');
        await press('重试'); await waitCall(0);
        expect(host.querySelector('textarea')!.value).toBe('');
        calls[0].resolve('第三句'); await settle();
        expect(transcript()).toBe('我: 第一句\n对方: 第二句\n我: 第三句');
    });

    it('停止后那一句仍在，点继续只等回应', async () => {
        await start('我: 第一句');
        await typeAndSend('第二句'); await waitCall(0);
        await stop();
        calls[0].resolve('迟到的回复'); await settle();
        expect(transcript()).toBe('我: 第一句\n对方: 第二句');
        await press('让 TA 接着问下去'); await waitCall(1); calls[1].resolve('第三句'); await settle();
        expect(transcript()).toBe('我: 第一句\n对方: 第二句\n我: 第三句');
    });

    it('等回复期间会话被删除：不恢复，也不往私聊发卡', async () => {
        await start('我: 第一句');
        await act(async () => button('让 TA 接着问下去').click()); await waitCall(0);
        patchPhone('a', s => ({ ...s, aiAgent: { cards: [], sessions: [] } }));
        calls[0].resolve('对方: 第二句'); await settle();
        expect(phone('a').aiAgent!.sessions).toEqual([]);
        expect(await cards('a')).toEqual([]);
    });

    it.each([['成功', '前情'], ['失败', '']])('折叠早期剧情时又删了消息（总结%s）：只折叠总结过的原文', async (_label, summary) => {
        const old = Array.from({ length: 105 }, (_, i) => `${i % 2 ? '对方' : '我'}: 第${i}句`);
        await start(old.join('\n'));
        await act(async () => button('让 TA 接着问下去').click()); await waitCall(0);
        calls[0].resolve('对方: 新的一句'); await waitCall(1);
        const now = transcript().split('\n');
        setTranscript(now.slice(0, -1).join('\n'));
        calls[1].resolve(summary); await settle();
        const s = phone('a').aiAgent!.sessions![0];
        expect(transcript()).not.toContain('新的一句');
        expect([s.archived, s.transcript].filter(Boolean).join('\n')).toBe(now.slice(0, -1).join('\n'));
        expect((s.summaries ?? []).map(x => x.content)).toEqual(summary ? [summary] : []);
    });
});

it('刷新时模型没有返回可用内容：提示失败，不显示已刷新', async () => {
    patchPhone('a', state => state);
    await open('taobao');
    await act(async () => button('刷新订单').click()); await waitCall(0);
    calls[0].resolve('抱歉，无法完成'); await settle();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(statusText()).toContain('模型返回的内容格式有误');
    await press('重试'); await waitCall(1); calls[1].resolve('[{"title":"咖啡","detail":"一杯"}]');
    await vi.waitFor(() => expect(successToasts()).toEqual([['已刷新 1 条数据', 'success']]));
    expect((await DB.getCharacter('a'))!.phoneState!.records.map(r => r.title)).toEqual(['咖啡']);
});

it('写手机内容时后一位角色出错：前一位也不写；第一位不在就整次放弃', async () => {
    const add = (id: string) => ({ charId: id, change: (state: any) => ({ ...state, records: [chat('new', '我: 新的', 'x', 'x')] }) });
    const records = async (id: string) => (await DB.getCharacter(id))!.phoneState!.records;
    await expect(DB.updatePhoneStates([add('a'), { charId: 'b', change: () => { throw new Error('写入中断'); } }])).rejects.toThrow('写入中断');
    expect(await records('a')).toEqual([]);
    expect(await DB.updatePhoneStates([add('missing'), add('b')])).toBe(false);
    expect(await records('b')).toEqual([]);
    expect(await DB.updatePhoneStates([add('a'), { charId: 'b', change: () => null }])).toBe(true);
    expect(await records('a')).toHaveLength(1);
});
