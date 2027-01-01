// @vitest-environment jsdom
// 记忆类的生成要等几秒到几十分钟。期间同一位角色的记忆还会被用户手改、删除，或由别处写入新的：
// 结果写回时只能合并这次生成的那部分，不能拿发起时的快照整份盖回去；角色已删除时不写。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, DiaryEntry, MemoryFragment } from '../types';

const store = vi.hoisted(() => ({
    characters: [] as any[],
    listeners: new Set<() => void>(),
    toasts: [] as string[],
    archivist: null as any,
    externalText: null as any,
    externalImport: null as any,
    contextMessages: [] as any[],
}));

const setCharacters = (next: any[]) => { store.characters = next; store.listeners.forEach(run => run()); };
/** 与 OSContext 的 updateCharacter 同口径：函数式更新拿最新资料，角色不在列表里时什么都不做、也不报错 */
const updateCharacter = vi.fn(async (id: string, updates: any) => {
    setCharacters(store.characters.map(c => c.id === id
        ? { ...c, ...(typeof updates === 'function' ? updates(c) : updates) } : c));
});

vi.mock('../context/OSContext', async () => {
    const { useSyncExternalStore } = await import('react');
    const fixed = {
        activeCharacterId: 'char', setActiveCharacterId: () => {}, closeApp: () => {}, openApp: () => {},
        apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }, apiPresets: [],
        userProfile: { name: '小明' }, worldbooks: [], groups: [], characterGroups: [], realtimeConfig: {}, theme: {},
        memoryPalaceConfig: {
            embedding: { baseUrl: 'https://emb.test/v1', apiKey: 'k', model: 'm', dimensions: 4 },
            lightLLM: { baseUrl: '', apiKey: '', model: '' },
            rerank: { enabled: false, baseUrl: '', apiKey: '', model: '', topN: 5 },
        },
        remoteVectorConfig: { enabled: false, initialized: false, supabaseUrl: '', supabaseAnonKey: '' },
        addToast: (message: string) => { store.toasts.push(message); },
    };
    return {
        useOS: () => {
            const characters = useSyncExternalStore(
                run => { store.listeners.add(run); return () => store.listeners.delete(run); }, () => store.characters);
            return { ...fixed, characters, updateCharacter };
        },
    };
});
vi.mock('../components/character/MemoryArchivist', () => ({ default: (props: any) => { store.archivist = props; return null; } }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('./analytics', async importOriginal => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent: () => {}, trackDiaryEvent: () => {} }));
vi.mock('./safeApi', async importOriginal => ({ ...await importOriginal<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('./context', () => ({
    ContextBuilder: { buildCharacterRequest: async (_: unknown, messages: unknown[]) => messages, buildCoreContext: async () => '' },
}));
vi.mock('./memoryPalace/externalMemory', async importOriginal => ({
    ...await importOriginal<typeof import('./memoryPalace/externalMemory')>(), extractExternalMemoryText: vi.fn(),
}));

vi.mock('./chatContextRange', async importOriginal => ({
    ...await importOriginal<typeof import('./chatContextRange')>(), loadCharacterContextMessages: async () => store.contextMessages,
}));

import CharacterApp from '../apps/Character';
import JournalApp from '../apps/JournalApp';
import MemoryPalaceApp from '../apps/MemoryPalaceApp';
import { DB } from './db';
import { characterLaunch } from './characterLaunch';
import { safeFetchJson } from './safeApi';
import * as compression from './memoryPalace/eventBoxCompression';
import { EventBoxDB } from './memoryPalace/db';
import { extractExternalMemoryText } from './memoryPalace/externalMemory';
import { dismissGeneration, getGenerationState, stopGeneration } from './generationRuns';
import { memoryRunKey, recallRunInput, rememberRunInput } from './memoryRuns';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const memory = (id: string, over: Partial<MemoryFragment> = {}): MemoryFragment =>
    ({ id, date: '2026-03-01', summary: `${id} 的内容`, mood: 'auto', ...over });
const base: CharacterProfile = {
    id: 'char', name: '小梨', avatar: '', description: '', systemPrompt: '',
    memories: [memory('old'), memory('to-delete'), memory('to-edit')],
    refinedMemories: { '2026-01': '一月', '2026-02': '二月' },
};
const latest = () => store.characters.find(c => c.id === 'char') as CharacterProfile;
const ids = () => (latest().memories || []).map(item => item.id);
/** 等待期间：删一条、改一条、别处写入一条 */
const changeMemoriesMeanwhile = () => act(async () => {
    await updateCharacter('char', (prev: CharacterProfile) => ({
        memories: [
            ...prev.memories.filter(item => item.id !== 'to-delete')
                .map(item => item.id === 'to-edit' ? { ...item, summary: '用户改过的内容' } : item),
            memory('from-elsewhere'),
        ],
    }));
});
const expectMeanwhileKept = () => {
    expect(ids()).toEqual(expect.arrayContaining(['old', 'to-edit', 'from-elsewhere']));
    expect(ids()).not.toContain('to-delete');
    expect(latest().memories.find(item => item.id === 'to-edit')?.summary).toBe('用户改过的内容');
};
const deleteCharacterMeanwhile = () => act(async () => { setCharacters(store.characters.filter(c => c.id !== 'char')); });

/** 拦住下一次模型请求，由测试决定何时返回 */
function holdReply(mock: any, times = 1) {
    const pending: ((value: any) => void)[] = [];
    for (let i = 0; i < times; i++) mock.mockImplementationOnce(() => new Promise(resolve => pending.push(resolve)));
    const reply = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });
    return {
        waiting: (n = 1) => vi.waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(n)),
        release: (index: number, content: string) => pending[index](reply(content)),
    };
}

let host: HTMLDivElement;
let root: Root;
const button = (text: string) => {
    const match = [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === text);
    if (!match) throw new Error(`找不到按钮：${text}`);
    return match as HTMLButtonElement;
};
const mount = async (element: React.ReactElement) => { await act(async () => { root.render(element); }); };
const settle = (task: Promise<unknown>) => act(async () => { await task; });

/** 刚发起 0.5 秒内的停止不算，把钟往后拨再点 */
const stopLater = (key: string) => act(async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1000);
    expect(stopGeneration(key)).toBe(true);
    clock.mockRestore();
});
const failed = (key: string) => {
    const state = getGenerationState(key);
    return state.status === 'failed' ? `${state.failure.title}。${state.failure.action}` : '';
};

beforeEach(() => {
    for (const key of [memoryRunKey.summarizeRange('char'), memoryRunKey.importText('char'), 'journal:d1:reply', 'journal:d1:archive']) {
        dismissGeneration(key);
        rememberRunInput(key, undefined);
    }
    store.characters = [structuredClone(base)];
    store.toasts = [];
    store.contextMessages = [];
    vi.mocked(safeFetchJson).mockReset();
    updateCharacter.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
});

describe('神经链接：记忆页的几种生成', () => {
    const open = async () => {
        characterLaunch.request({ charId: 'char', detailTab: 'memory' } as any);
        await mount(React.createElement(CharacterApp));
        await vi.waitFor(() => expect(store.archivist).toBeTruthy());
    };

    it('月度提炼：只写当月，等待期间改过的别的月份保留', async () => {
        await open();
        const llm = holdReply(vi.mocked(safeFetchJson));
        const task = store.archivist.onRefine('2026', '03', '原文');
        await llm.waiting();
        await act(async () => { await updateCharacter('char', (prev: CharacterProfile) => ({ refinedMemories: { ...prev.refinedMemories, '2026-01': '用户改过的一月' } })); });
        llm.release(0, '三月总结');
        await settle(task);
        expect(latest().refinedMemories).toEqual({ '2026-01': '用户改过的一月', '2026-02': '二月', '2026-03': '三月总结' });
    });

    it('月度提炼：当月内容在等待期间被手改，保留手改的内容', async () => {
        await open();
        const llm = holdReply(vi.mocked(safeFetchJson));
        const task = store.archivist.onRefine('2026', '02', '原文');
        await llm.waiting();
        await act(async () => { await updateCharacter('char', (prev: CharacterProfile) => ({ refinedMemories: { ...prev.refinedMemories, '2026-02': '用户改过的二月' } })); });
        llm.release(0, '新二月');
        await settle(task);
        expect(latest().refinedMemories?.['2026-02']).toBe('用户改过的二月');
        expect(store.toasts.join()).not.toContain('完成');
    });

    it('单日重做：替换当天的手动归档，等待期间的增删改保留', async () => {
        store.characters = [{ ...structuredClone(base), memories: [...base.memories, memory('same-day', { date: '2026-03-02', mood: 'archive' })] }];
        vi.spyOn(DB, 'getMessagesByCharId').mockResolvedValue([{ id: 1, charId: 'char', role: 'user', type: 'text', content: '在吗', timestamp: new Date(2026, 2, 2, 12).getTime() }] as any);
        await open();
        const llm = holdReply(vi.mocked(safeFetchJson));
        const task = store.archivist.onForceArchiveDate('2026-03-02');
        await llm.waiting();
        await changeMemoriesMeanwhile();
        llm.release(0, '重做的总结');
        await settle(task);
        expectMeanwhileKept();
        expect(ids()).not.toContain('same-day');
        expect(latest().memories.filter(item => item.date === '2026-03-02').map(item => item.summary)).toEqual(['重做的总结']);
    });

    it('批量总结：每完成一天就写入，等待期间的增删改保留；中途删除角色后不再请求', async () => {
        vi.spyOn(DB, 'getMessagesByCharId').mockResolvedValue([2, 3, 4].map(day => (
            { id: day, charId: 'char', role: 'user', type: 'text', content: '在吗', timestamp: new Date(2026, 2, day, 12).getTime() })) as any);
        await open();
        const llm = holdReply(vi.mocked(safeFetchJson), 3);
        await act(async () => { button('批量总结（可指定日期）').click(); });
        await act(async () => { button('开始生成').click(); });
        await llm.waiting();
        await changeMemoriesMeanwhile();
        await act(async () => { llm.release(0, '二日总结'); });
        await act(async () => { await llm.waiting(2); });
        expectMeanwhileKept();
        expect(latest().memories.map(item => item.summary)).toContain('二日总结');
        await deleteCharacterMeanwhile();
        await act(async () => { llm.release(1, '三日总结'); await vi.waitFor(() => expect(store.toasts.length).toBe(1)); });
        expect(safeFetchJson).toHaveBeenCalledTimes(2);
        expect(store.characters).toEqual([]);
        expect(store.toasts[0]).toContain('角色已删除');
    });

    const chatDays = (days: number[]) => vi.spyOn(DB, 'getMessagesByCharId').mockResolvedValue(days.map(day => (
        { id: day, charId: 'char', role: 'user', type: 'text', content: '在吗', timestamp: new Date(2026, 2, day, 12).getTime() })) as any);
    const completion = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });
    const batchKey = memoryRunKey.summarizeRange('char');
    const startBatch = async () => {
        await act(async () => { button('批量总结（可指定日期）').click(); });
        await act(async () => { button('开始生成').click(); });
    };

    it('批量总结：有几天失败时写明哪几天和原因，重试只补这几天', async () => {
        chatDays([2, 3, 4]);
        await open();
        vi.mocked(safeFetchJson).mockResolvedValueOnce(completion('二日总结'))
            .mockRejectedValueOnce(Object.assign(new Error('API Error 401'), { httpStatus: 401 }))
            .mockResolvedValueOnce(completion('四日总结'));
        await startBatch();
        await act(async () => { await vi.waitFor(() => expect(getGenerationState(batchKey).status).toBe('failed'), { timeout: 4000 }); });
        expect(failed(batchKey)).toContain('已完成 2 天，失败 1 天');
        expect(failed(batchKey)).toContain('未完成：2026-03-03');
        expect(failed(batchKey)).toContain('请检查该 API 的 Key');
        expect(store.toasts).toEqual([]);
        vi.mocked(safeFetchJson).mockResolvedValueOnce(completion('三日总结'));
        await act(async () => { button('重试').click(); await vi.waitFor(() => expect(store.toasts.length).toBe(1), { timeout: 4000 }); });
        expect(safeFetchJson).toHaveBeenCalledTimes(4);
        expect(latest().memories.filter(item => item.date >= '2026-03-02').map(item => item.summary).sort()).toEqual(['三日总结', '二日总结', '四日总结']);
    }, 12_000);

    it('批量总结：服务商一直忙时停下，后面的日期一起记为未完成', async () => {
        chatDays([2, 3, 4]);
        await open();
        vi.mocked(safeFetchJson).mockResolvedValueOnce(completion('二日总结'))
            .mockRejectedValue(Object.assign(new Error('API Error 503: overloaded'), { httpStatus: 503 }));
        await startBatch();
        await act(async () => { await vi.waitFor(() => expect(getGenerationState(batchKey).status).toBe('failed'), { timeout: 4000 }); });
        expect(safeFetchJson).toHaveBeenCalledTimes(2);
        expect(failed(batchKey)).toContain('未完成：2026-03-03、2026-03-04');
        expect(failed(batchKey)).toContain('服务商繁忙');
        expect(recallRunInput(batchKey)).toMatchObject({ dates: ['2026-03-03', '2026-03-04'] });
    }, 12_000);

    it('批量总结：停止后已完成的留着，离开再回来能看到进度，继续时只跑剩下的', async () => {
        chatDays([2, 3, 4]);
        await open();
        const llm = holdReply(vi.mocked(safeFetchJson), 2);
        await startBatch();
        await act(async () => { await llm.waiting(1); });
        await act(async () => { llm.release(0, '二日总结'); await llm.waiting(2); });
        act(() => root.unmount());
        root = createRoot(host);
        await open();
        expect(host.textContent).toContain('正在总结 2026-03-03（2 / 3）');
        await stopLater(batchKey);
        await act(async () => { llm.release(1, '三日总结'); await settleTurns(20); });
        expect(latest().memories.map(item => item.summary)).toContain('二日总结');
        expect(latest().memories.map(item => item.summary)).not.toContain('三日总结');
        expect(recallRunInput(batchKey)).toMatchObject({ dates: ['2026-03-03', '2026-03-04'] });
        await act(async () => { button('批量总结（可指定日期）').click(); });
        expect(document.body.textContent).toContain('上次停止时还有 2 天未总结');
    }, 12_000);

    it('批量总结：停在最后一天写完之后的间隔里，不再提示还有剩余', async () => {
        chatDays([2]);
        await open();
        const llm = holdReply(vi.mocked(safeFetchJson));
        await startBatch();
        await act(async () => { await llm.waiting(); });
        await act(async () => { llm.release(0, '二日总结'); await vi.waitFor(() => expect(ids().length).toBe(4)); });
        await stopLater(batchKey);
        expect(recallRunInput(batchKey)).toBeUndefined();
        expect(document.body.textContent).toContain('开始生成');
        expect(document.body.textContent).not.toContain('天未总结');
    });

    const importText = async () => {
        await act(async () => { button('导入/清洗').click(); });
        const input = document.querySelector<HTMLTextAreaElement>('textarea[placeholder^="在此粘贴需要导入"]')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '一段旧记忆');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        let finish!: (value: any) => void;
        vi.mocked(extractExternalMemoryText).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        await act(async () => { button('开始执行').click(); });
        return () => act(async () => {
            finish({ batches: [{ index: 1, total: 1, ok: true }], memories: [{ content: '导入的记忆', createdAt: new Date(2026, 1, 1).getTime(), mood: '记录' }] });
            await vi.waitFor(() => expect(store.toasts.length).toBe(1));
        });
    };

    it('导入清洗：追加到最新的记忆后面', async () => {
        await open();
        const finish = await importText();
        await changeMemoriesMeanwhile();
        await finish();
        expectMeanwhileKept();
        expect(latest().memories.map(item => item.summary)).toContain('导入的记忆');
    });

    it('导入清洗：角色已删除时不报成功', async () => {
        await open();
        const finish = await importText();
        await deleteCharacterMeanwhile();
        await finish();
        expect(store.toasts[0]).not.toContain('成功');
        expect(store.toasts[0]).not.toContain('已保存');
    });
});

describe('记忆宫殿：导入外部原始记忆', () => {
    /** 打开小梨的宫殿设置页，返回等到元素出现再点的函数 */
    const openPalaceSettings = async () => {
        await mount(React.createElement(MemoryPalaceApp));
        const click = (find: () => HTMLElement | undefined | null) => act(async () => {
            await vi.waitFor(() => expect(find()).toBeTruthy());
            find()!.click();
        });
        await click(() => [...host.querySelectorAll<HTMLElement>('div')].reverse().find(item => item.textContent?.trim() === '小梨'));
        await click(() => [...host.querySelectorAll<HTMLElement>('div')].find(item => item.style.position === 'absolute' && item.style.width === '32px' && item.querySelector('svg')));
        return click;
    };
    it('把同一批记忆并进最新的神经链接档案', async () => {
        store.characters = [{ ...structuredClone(base), memoryPalaceEnabled: true, personalityStyle: 'narrative' }];
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            const input = JSON.parse(init.body).input as string[];
            return new Response(JSON.stringify({ data: input.map((_, index) => ({ index, embedding: [1, index, 0, 0] })) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }));
        const click = await openPalaceSettings();
        const input = host.querySelector<HTMLTextAreaElement>('textarea[placeholder^="粘贴从其它应用"]')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '一段旧记忆');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        let finish!: (value: any) => void;
        vi.mocked(extractExternalMemoryText).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        await click(() => button('开始清洗并导入'));
        await vi.waitFor(() => expect(finish).toBeTruthy());
        await changeMemoriesMeanwhile();
        const createdAt = new Date(2026, 1, 1, 12).getTime();
        await act(async () => {
            finish({ batches: [{ index: 1, total: 1, ok: true }], memories: [{
                id: 'mn-external', charId: 'char', content: '导入的记忆', room: 'living_room', tags: [], importance: 5, mood: 'neutral',
                embedded: false, createdAt, lastAccessedAt: createdAt, accessCount: 0,
            }] });
            // act 里界面还没刷新，只能等写回这一步
            await vi.waitFor(() => expect(updateCharacter).toHaveBeenCalledTimes(2), { timeout: 4000 });
        });
        expect(host.textContent).toContain('已导入至【小梨】');
        expectMeanwhileKept();
        expect(latest().memories.map(item => item.summary).join()).toContain('导入的记忆');
    });

    it('迁移旧记忆停在收尾：不显示「还有 0 批」，点「继续」只整合剩下的事件盒，不重新提取', async () => {
        store.characters = [{ ...structuredClone(base), memoryPalaceEnabled: true, personalityStyle: 'narrative' }];
        rememberRunInput(`${memoryRunKey.migrate('char')}:rest`, { batches: [], boxIds: ['box-left'] });
        const compress = vi.spyOn(compression, 'maybeCompressEventBoxes').mockResolvedValue({ compressed: 1, skipped: 0 });
        const click = await openPalaceSettings();
        expect(host.textContent).toContain('事件盒整合尚未完成');
        expect(host.textContent).not.toContain('还有 0 批');
        await click(() => button('继续'));
        await act(async () => { await vi.waitFor(() => {
            expect(compress).toHaveBeenCalledTimes(1);
            expect(getGenerationState(memoryRunKey.migrate('char')).status).not.toBe('running');
        }); });
        expect([...compress.mock.calls[0][0]]).toEqual(['box-left']);
        expect(safeFetchJson).not.toHaveBeenCalled();
        expect(host.textContent).toContain('事件盒整合已完成');
        expect(() => button('继续')).toThrow();
    });

    it('第一次跑完就有盒子没整合：不报迁移完成，留下「继续」，改选时段重新开始也带上', async () => {
        store.characters = [{ ...structuredClone(base), memoryPalaceEnabled: true, personalityStyle: 'narrative' }];
        const key = memoryRunKey.migrate('char');
        for (const part of ['', ':rest', ':note']) rememberRunInput(key + part, undefined);
        vi.mocked(safeFetchJson).mockResolvedValue({ choices: [{ message: { content: '[]' }, finish_reason: 'stop' }] });
        const box = { id: 'box-failed', charId: 'char', name: '海边', tags: [], summaryNodeId: null, liveMemoryIds: ['1', '2', '3', '4'],
            archivedMemoryIds: [], compressionCount: 0, createdAt: 1, updatedAt: 1, lastCompressedAt: null };
        await EventBoxDB.save(box);
        rememberRunInput(`${key}:rest`, { batches: [], boxIds: [box.id] });
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [1, index, 0, 0] })) })));
        const compress = vi.spyOn(compression, 'maybeCompressEventBoxes').mockResolvedValue({ compressed: 0, skipped: 1 });
        const click = await openPalaceSettings();
        await click(() => button('开始迁移（全部）'));
        await act(async () => { await vi.waitFor(() => {
            expect(compress).toHaveBeenCalledTimes(1);
            expect(getGenerationState(key).status).not.toBe('running');
        }); });
        expect([...compress.mock.calls[0][0]]).toEqual([box.id]);
        expect(safeFetchJson).toHaveBeenCalled();
        expect(host.textContent).not.toContain('迁移完成');
        expect(host.textContent).toContain('1 个事件盒尚未整合');
        expect(button('继续')).toBeTruthy();
        expect(recallRunInput(`${key}:rest`)).toEqual({ batches: [], boxIds: [box.id] });
        rememberRunInput(`${key}:rest`, undefined);
        await EventBoxDB.delete(box.id);
    });

    it('历史同步停在半路时，角色卡片上有「继续」；同步完就收起', async () => {
        store.characters = [{ ...structuredClone(base), memoryPalaceEnabled: true, autoArchiveEnabled: true }];
        rememberRunInput(`${memoryRunKey.historySync('char')}:pending`, true);
        await mount(React.createElement(MemoryPalaceApp));
        await act(async () => { button('继续').click(); });
        await act(async () => { await vi.waitFor(() => expect(store.toasts.join()).toContain('历史消息同步完成')); });
        expect(() => button('继续')).toThrow();
    });
});

describe('交换日记', () => {
    const diary = (id: string, date: string): DiaryEntry => ({
        id, charId: 'char', date, timestamp: 1, isArchived: false,
        userPage: { text: `${date} 用户页`, paperStyle: 'grid', stickers: [] },
        charPage: { text: `${date} 角色页`, paperStyle: 'plain', stickers: [] },
    });
    const byId = async (id: string) => (await DB.getDiariesByCharId('char')).find(item => item.id === id);
    const openDiary = (day: string) => act(async () => {
        await vi.waitFor(() => expect(host.textContent).toContain(`${day} 用户页`));
        [...host.querySelectorAll<HTMLElement>('.sully-journal-entry')].find(item => item.textContent?.includes(`${day} 用户页`))!.click();
    });
    const back = () => act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="返回日记列表"]')!.click(); });
    const request = vi.mocked(safeFetchJson);

    beforeEach(async () => {
        for (const item of await DB.getDiariesByCharId('char')) await DB.deleteDiary(item.id);
        await DB.saveDiary(diary('d1', '2026-03-01'));
        await DB.saveDiary(diary('d2', '2026-03-02'));
        await DB.saveCharacter(structuredClone(base));
    });

    const archiveOpened = async (content: string) => {
        request.mockResolvedValueOnce({ choices: [{ message: { content }, finish_reason: 'stop' }] });
        await act(async () => { button('归档').click(); });
    };

    it('不离开日记本连续归档两篇：两篇的记忆都在', async () => {
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        await archiveOpened('第一篇的总结');
        await act(async () => { await vi.waitFor(async () => expect((await byId('d1'))?.isArchived).toBe(true)); });
        await back();
        await openDiary('2026-03-02');
        await archiveOpened('第二篇的总结');
        await act(async () => { await vi.waitFor(async () => expect((await byId('d2'))?.isArchived).toBe(true)); });
        expect(latest().memories.map(item => item.summary)).toEqual(expect.arrayContaining(['第一篇的总结', '第二篇的总结']));
        expect((await DB.getCharacter('char'))?.memories.map(item => item.summary)).toEqual(expect.arrayContaining(['第一篇的总结']));
    });

    it('归档等待期间删掉这篇日记：不写记忆，日记不复活', async () => {
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const llm = holdReply(request);
        await act(async () => { button('归档').click(); });
        await llm.waiting();
        await DB.deleteDiary('d1');
        await act(async () => { llm.release(0, '第一篇的总结'); await vi.waitFor(() => expect(store.toasts.length).toBe(1)); });
        expect(await byId('d1')).toBeUndefined();
        expect(latest().memories.map(item => item.summary)).not.toContain('第一篇的总结');
    });

    it('归档等待期间角色已删除：日记不标成已归档', async () => {
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const llm = holdReply(request);
        await act(async () => { button('归档').click(); });
        await llm.waiting();
        await DB.deleteCharacter('char');
        await act(async () => { llm.release(0, '第一篇的总结'); await vi.waitFor(() => expect(store.toasts.length).toBe(1)); });
        expect((await byId('d1'))?.isArchived).toBe(false);
    });

    it('归档等待期间改过的正文保留，只补上归档标记', async () => {
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const llm = holdReply(request);
        await act(async () => { button('归档').click(); });
        await llm.waiting();
        await DB.saveDiary({ ...diary('d1', '2026-03-01'), userPage: { text: '改过的正文', paperStyle: 'dot', stickers: [] } });
        await act(async () => { llm.release(0, '第一篇的总结'); await vi.waitFor(async () => expect((await byId('d1'))?.isArchived).toBe(true)); });
        expect((await byId('d1'))?.userPage.text).toBe('改过的正文');
    });

    it('归档会先存下编辑器里没保存的改动，归档后编辑器和库里是同一份', async () => {
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const page = [...host.querySelectorAll('textarea')].find(item => item.value.includes('角色页'))!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(page, '手改过的角色页');
            page.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await archiveOpened('第一篇的总结');
        await act(async () => { await vi.waitFor(async () => expect((await byId('d1'))?.isArchived).toBe(true)); });
        expect((await byId('d1'))?.charPage?.text).toBe('手改过的角色页');
        expect([...host.querySelectorAll('textarea')].map(item => item.value)).toContain('手改过的角色页');
    });

    it('重写期间在旧角色页上的改动，停止后还在', async () => {
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const llm = holdReply(request);
        await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="journal-rewrite-character-page"]')!.click(); });
        await act(async () => { button('重新写').click(); });
        await act(async () => { await llm.waiting(); });
        await act(async () => { host.querySelector<HTMLButtonElement>('.sully-journal-sticker-button')!.click(); });
        const stickersOnPage = () => host.querySelectorAll('.sully-journal-sticker').length;
        const before = stickersOnPage();
        const drawer = [...host.querySelectorAll<HTMLButtonElement>('button')].find(item => item.className.includes('hover:scale-110'));
        await act(async () => { drawer!.click(); });
        expect(stickersOnPage()).toBe(before + 1);
        await stopLater('journal:d1:reply');
        await act(async () => { await settleTurns(20); });
        expect(stickersOnPage()).toBe(before + 1);
    });

    const askReply = async () => {
        // 第一篇还没有角色页，进来就是「邀请交换」
        await DB.saveDiary({ ...diary('d1', '2026-03-01'), charPage: undefined });
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const llm = holdReply(request);
        await act(async () => { button('小梨').click(); });
        await act(async () => { button('邀请 TA 交换日记').click(); });
        await act(async () => { await llm.waiting(); });
        return (text: string) => act(async () => {
            const before = store.toasts.length;
            llm.release(0, JSON.stringify({ text, paperStyle: 'plain', stickers: [] }));
            await vi.waitFor(() => expect(store.toasts.length).toBeGreaterThan(before));
        });
    };

    it('重写停止或失败时旧的角色页都还在，重试不用再确认，给模型的记录里不带旧回复', async () => {
        const old = { ...diary('d1', '2026-03-01'), chatCardMessageId: 77 };
        await DB.saveDiary(old);
        vi.spyOn(DB, 'updateMessage').mockResolvedValue(undefined as any);
        vi.spyOn(DB, 'updateMessageMetadata').mockResolvedValue(undefined as any);
        store.contextMessages = [
            { id: 77, charId: 'char', role: 'system', type: 'score_card', timestamp: 1, content: JSON.stringify({ type: 'diary_card', userText: '用户页', charText: '旧的角色页' }) },
            { id: 78, charId: 'char', role: 'user', type: 'text', timestamp: 2, content: '今天下雨' },
        ];
        await mount(React.createElement(JournalApp));
        await openDiary('2026-03-01');
        const rewrite = () => host.querySelector<HTMLButtonElement>('[data-testid="journal-rewrite-character-page"]')!;
        const llm = holdReply(request);
        await act(async () => { rewrite().click(); });
        await act(async () => { button('重新写').click(); });
        await act(async () => { await llm.waiting(); });
        const sent = String(request.mock.calls[0][1]?.body);
        expect(sent).toContain('今天下雨');
        expect(sent).not.toContain('旧的角色页');
        await stopLater('journal:d1:reply');
        await act(async () => { llm.release(0, '{"text":"半截"}'); await settleTurns(20); });
        expect((await byId('d1'))?.charPage?.text).toBe('2026-03-01 角色页');

        request.mockRejectedValueOnce(Object.assign(new Error('API Error 429'), { httpStatus: 429 }));
        await act(async () => { rewrite().click(); });
        await act(async () => { button('重新写').click(); await vi.waitFor(() => expect(getGenerationState('journal:d1:reply').status).toBe('failed')); });
        expect((await byId('d1'))?.charPage?.text).toBe('2026-03-01 角色页');
        expect(host.textContent).toContain('请求过于频繁');
        request.mockResolvedValueOnce({ choices: [{ message: { content: '{"text":"新的角色页"}' }, finish_reason: 'stop' }] });
        await act(async () => { button('重试').click(); await vi.waitFor(() => expect(store.toasts.length).toBe(1)); });
        expect((await byId('d1'))?.charPage?.text).toBe('新的角色页');
    });

    it('角色回写：等待期间日记被删就不写回，也不往聊天发卡片', async () => {
        const saveMessage = vi.spyOn(DB, 'saveMessage');
        const finish = await askReply();
        await DB.deleteDiary('d1');
        await finish('角色的回复');
        expect(await byId('d1')).toBeUndefined();
        expect(saveMessage).not.toHaveBeenCalled();
    });

    it('角色回写：等待期间保存过的贴纸和信纸保留，只补上角色页', async () => {
        const finish = await askReply();
        const saved = (await byId('d1'))!;
        await DB.saveDiary({ ...saved, userPage: { ...saved.userPage, paperStyle: 'pink' }, isArchived: true });
        await finish('角色的回复');
        const now = (await byId('d1'))!;
        expect(now.charPage?.text).toBe('角色的回复');
        expect(now.userPage.paperStyle).toBe('pink');
        expect(now.isArchived).toBe(true);
    });
});
