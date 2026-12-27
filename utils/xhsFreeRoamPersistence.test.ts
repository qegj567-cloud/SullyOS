// 自由活动逐步落库：做完一步存一步，后面的步骤失败时，已发生的事仍有记录、也写进聊天。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_input: unknown, messages: unknown[]) => messages } }));
vi.mock('./xhsMcpClient', async importOriginal => ({
    ...(await importOriginal<typeof import('./xhsMcpClient')>()),
    XhsMcpClient: {
        setCookie: vi.fn(), resetSession: vi.fn(), ensureInitialized: vi.fn(),
        getRecommend: vi.fn(async () => ({ success: true, data: { notes: [{ note_id: 'n1', title: '咖啡店', user: { nickname: '路人' } }] } })),
        getNoteDetail: vi.fn(async () => ({ success: true, data: { content: '正文', comments: { list: [{ id: 'cm1', content: '好喝吗' }] } } })),
        replyComment: vi.fn(async () => ({ success: true })),
        comment: vi.fn(async () => { throw new Error('连接中断'); }),
    },
}));

import { DB } from './db';
import { getFreeRoamProgress, subscribeFreeRoamProgress, trackFreeRoam, XhsFreeRoamEngine } from './xhsFreeRoam';

// 每个用例用新的角色 id，互相看不到对方的记录
let char: any;
let serial = 0;
/** 按顺序给出模型回复；null 表示这次请求失败。 */
const replies = (...list: Array<object | null>) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    const next = list.shift();
    return next ? Response.json({ choices: [{ message: { content: JSON.stringify(next) } }] }) : Response.json({ error: { message: 'busy' } }, { status: 504 });
});
const run = async (signal?: AbortSignal, onActivity = vi.fn()) => {
    // 回复前后各有 5 秒的冷却，测试里不真等
    const real = globalThis.setTimeout;
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => real(fn, ms === 5000 ? 0 : ms)) as any);
    try { return await XhsFreeRoamEngine.run(char, { name: '用户' } as any, { baseUrl: 'https://llm.test/v1', model: 'm' } as any, { xhsMcpConfig: { serverUrl: 'https://mcp.test' } } as any, { onStatus: vi.fn(), onThinking: vi.fn(), onActivity }, signal); }
    finally { timer.mockRestore(); }
};
const saved = async () => (await DB.getXhsActivities(char.id)).map(a => a.actionType).sort();
const messages = async () => (await DB.getMessagesByCharId(char.id)).map(m => m.content);

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    char = { id: `roam-${++serial}`, name: '小明' };
});
afterEach(() => vi.restoreAllMocks());

it('逛完首页后看反应的请求失败：逛过什么仍有记录，并如实报错', async () => {
    replies({ action: 'browse', thinking: '随便看看' }, null);
    await expect(run()).rejects.toThrow('504');
    expect(await saved()).toEqual(['browse']);
    expect(await messages()).toEqual([expect.stringContaining('咖啡店')]);
});

it('回复评论后下一步出错：已发出的回复有记录，也写进聊天', async () => {
    await DB.saveXhsOwnedPost({ id: `${char.id}:n1`, characterId: char.id, noteId: 'n1', title: '咖啡店', body: '', publishedAt: 1, updatedAt: 1 });
    replies(
        { action: 'check_profile', thinking: '看看主页' },
        { thinking: '有人评论了', wantToViewDetail: { noteId: 'n1', title: '咖啡店' } },
        { thinking: '回一句', wantToReply: { commentId: 'cm1', authorName: '路人', reply: '很好喝' }, wantToComment: { comment: '补充一下' } },
    );
    await expect(run()).rejects.toThrow('连接中断');
    expect(await saved()).toEqual(['browse', 'browse', 'comment']);
    expect(await messages()).toEqual([
        expect.stringMatching(/刷了小红书首页[\s\S]*有人评论了/),
        expect.stringContaining('刷了小红书首页'),
        expect.stringContaining('很好喝'),
    ]);
});

it('顺利完成时每条活动只存一次、只写一条聊天记录', async () => {
    replies({ action: 'browse', thinking: '随便看看' }, { thinking: '想去', savedTopics: [{ title: '咖啡店', desc: '', noteId: 'n1' }] });
    expect((await run()).endedAt).toBeDefined();
    expect(await saved()).toEqual(['browse']);
    expect(await messages()).toEqual([expect.stringMatching(/保存的话题[\s\S]*想去/), '咖啡店']);
});

it('中途停止：做完的那步留下，不再开始下一步', async () => {
    const fetchSpy = replies({ action: 'browse', thinking: '随便看看' }, { thinking: '想看详情', wantToViewDetail: { noteId: 'n1', title: '咖啡店' } });
    const controller = new AbortController();
    await expect(run(controller.signal, vi.fn(() => controller.abort()))).rejects.toMatchObject({ name: 'AbortError' });
    expect(await saved()).toEqual(['browse']);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
});

it('看反应那一步达到输出上限、正文为空：只是不互动，整轮照常完成', async () => {
    const empty = { choices: [{ message: { content: '', reasoning_content: '想' }, finish_reason: 'length' }] };
    vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({ action: 'browse', thinking: '随便看看' }) } }] }))
        .mockResolvedValueOnce(Response.json(empty));
    expect((await run()).endedAt).toBeDefined();
    expect(await saved()).toEqual(['browse']);
});

it('停止后换角色再开始：上一轮迟到的步骤不进新面板，但会通知页面重读记录', () => {
    const activity = (id: string) => ({ id, characterId: 'x', timestamp: 1, actionType: 'comment', content: {}, thinking: '', result: 'success' }) as any;
    const first = new AbortController();
    const old = trackFreeRoam('a', first.signal);
    old.onActivity(activity('a1'));
    first.abort();
    old.onActivity(activity('a2')); // 还没开始新的一轮：仍显示在这一轮里
    expect(getFreeRoamProgress().activities.map(a => a.id)).toEqual(['a1', 'a2']);
    const next = trackFreeRoam('b', new AbortController().signal);
    next.onActivity(activity('b1'));
    const before = getFreeRoamProgress().activities;
    const notified = vi.fn();
    const off = subscribeFreeRoamProgress(notified);
    old.onActivity(activity('a3')); old.onStatus('上一轮'); old.onThinking('上一轮');
    off();
    expect(getFreeRoamProgress()).toMatchObject({ charId: 'b', status: '启动中...', thinking: '' });
    expect(getFreeRoamProgress().activities.map(a => a.id)).toEqual(['b1']);
    expect(getFreeRoamProgress().activities).not.toBe(before);
    expect(notified).toHaveBeenCalledTimes(1);
});
