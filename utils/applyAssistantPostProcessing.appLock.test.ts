import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeLatch } from '../test/fixtures/fakeLatch';
import * as agenticTools from './agenticTools';
import { applyAssistantPostProcessing, type PostProcessCtx } from './applyAssistantPostProcessing';
import { DB } from './db';
import { APP_LOCKS_KEY, APP_LOCK_SETTINGS_KEY, readAppLocks } from './appLock';
import { APP_LOCK_SOURCE } from './appLockActions';
import { phoneLockReference } from './latch';
import { connectLatch } from './latchConnection';
import { AppID } from '../types';

const MIN = 60_000;

const makeCtx = (char: any, extra: Partial<PostProcessCtx> = {}): PostProcessCtx => ({
    char,
    userProfile: { name: '小明' } as any,
    emojis: [],
    contextMsgs: [],
    fullMessages: [],
    initialData: {},
    historyMsgCount: 0,
    xhsCaches: {
        xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(),
        commentAuthorNameCache: new Map(), commentParentIdCache: new Map(),
    },
    api: { baseUrl: 'http://localhost:0', headers: {}, effectiveApi: { baseUrl: 'http://localhost:0', apiKey: '', model: 'test' } },
    hooks: { setMessages: vi.fn(), addToast: vi.fn() },
    instantRender: true,
    ...extra,
});

const lockChar = (id: string) => ({ id, name: '阿澈', appLockEnabled: true }) as any;
const texts = async (charId: string) => (await DB.getRecentMessagesByCharId(charId, 50)).map(m => ({ role: m.role, content: m.content }));

beforeEach(() => {
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: [AppID.VRWorld], chat: true }));
    localStorage.setItem(APP_LOCKS_KEY, '[]');
});
afterEach(() => { vi.restoreAllMocks(); });

/** 回连那一轮的模型回复。 */
const replyWith = (content: string) => vi.spyOn(globalThis, 'fetch' as any).mockImplementation((async () => ({
    ok: true, status: 200,
    headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
})) as any);
const cloudMeta = { source: 'active_msg_2', activeMsg2: { messageId: 'push-1' } };

describe('应用内锁标签的执行', () => {
    it('标签从气泡里摘掉，锁和其他副作用一样排在这一轮的气泡前面执行', async () => {
        const char = lockChar('lock-exec');
        const before = Date.now();
        await applyAssistantPostProcessing('先去睡觉\n[[ACTION:LOCK | app | 彼方 | 45 | 明天再玩]]\n晚安', makeCtx(char));

        const rows = await texts(char.id);
        // 最后一条是角色的气泡，「重新生成」才认得出这一轮
        expect(rows).toEqual([
            { role: 'system', content: '阿澈 锁了『彼方』45 分钟' },
            { role: 'assistant', content: '先去睡觉' },
            { role: 'assistant', content: '晚安' },
        ]);
        const [lock] = readAppLocks();
        expect(lock).toMatchObject({ kind: 'app', targetId: AppID.VRWorld, byCharId: char.id, note: '明天再玩' });
        expect(lock.until).toBeGreaterThanOrEqual(before + 45 * MIN);
    });

    it('只写了标签时不落空气泡', async () => {
        const char = lockChar('lock-only-tag');
        // 联系人名字（含「自己」）从角色库里解析
        await DB.saveCharacter(char);
        await applyAssistantPostProcessing('[[ACTION:LOCK | chat | 自己 | 30]]', makeCtx(char));
        expect(await texts(char.id)).toEqual([{ role: 'system', content: '阿澈 锁了『和阿澈的聊天窗口』30 分钟' }]);
        expect(readAppLocks()).toHaveLength(1);
    });

    it('没开 appLockEnabled 的角色：标签照样摘掉，但不上锁', async () => {
        const char = { id: 'lock-disabled', name: '阿澈' } as any;
        await applyAssistantPostProcessing('哼\n[[ACTION:LOCK | app | 彼方 | 45]]', makeCtx(char));
        expect(await texts(char.id)).toEqual([{ role: 'assistant', content: '哼' }]);
        expect(readAppLocks()).toEqual([]);
    });

    it('同一条回复里重复写的同一把锁只执行一次', async () => {
        const char = lockChar('lock-dup');
        await applyAssistantPostProcessing('[[ACTION:LOCK | app | 彼方 | 45]]\n去睡\n[[ACTION:LOCK | app | 彼方 | 45]]', makeCtx(char));
        const notices = (await texts(char.id)).filter(r => r.role === 'system');
        expect(notices).toHaveLength(1);
    });

    it('云端指令走同一份执行，到期按消息说出口的时刻算', async () => {
        const char = lockChar('lock-replay');
        const spokenAt = Date.now() - 10 * MIN;
        await applyAssistantPostProcessing('去睡觉', makeCtx(char, {
            skipSecondPassLLM: true,
            spokenAt,
            directives: [
                { type: 'app_lock', kind: 'app', target: '彼方', minutes: 45, note: '明天 | 再玩' },
                { type: 'app_unlock', kind: 'chat', target: '自己' },
            ],
        }));
        expect(await texts(char.id)).toEqual([
            { role: 'system', content: '阿澈 锁了『彼方』45 分钟' },
            { role: 'assistant', content: '去睡觉' },
        ]);
        const [lock] = readAppLocks();
        expect(lock.until).toBe(spokenAt + 45 * MIN);
        // 指令不经标签转述，留言里的竖线不会把它拆坏
        expect(lock.note).toBe('明天 | 再玩');
        const saved = (await DB.getRecentMessagesByCharId(char.id, 50)).find(m => m.role === 'system');
        expect(saved?.metadata?.source).toBe(APP_LOCK_SOURCE);
    });

    it('云端消息送到时已经过期的锁直接跳过', async () => {
        const char = lockChar('lock-replay-expired');
        await applyAssistantPostProcessing('去睡觉', makeCtx(char, {
            skipSecondPassLLM: true,
            spokenAt: Date.now() - 60 * MIN,
            directives: [{ type: 'app_lock', kind: 'app', target: '彼方', minutes: 45 }],
        }));
        expect(readAppLocks()).toEqual([]);
        expect((await texts(char.id)).filter(r => r.role === 'system')).toEqual([]);
    });

    it('系统提示带上和正文气泡相同的继承标记，来源仍是应用锁', async () => {
        const char = lockChar('lock-inherit');
        await applyAssistantPostProcessing('去睡觉', makeCtx(char, {
            skipSecondPassLLM: true,
            mcdInheritMeta: cloudMeta,
            directives: [{ type: 'app_lock', kind: 'app', target: '彼方', minutes: 45 }],
        }));
        const rows = await DB.getRecentMessagesByCharId(char.id, 50);
        expect(rows.map(m => m.role)).toEqual(['system', 'assistant']);
        expect(rows[0].metadata).toMatchObject({ source: APP_LOCK_SOURCE, activeMsg2: { messageId: 'push-1' } });
    });

    it('同一条云端消息重放：不重复上锁，也不重复写系统提示', async () => {
        const char = lockChar('lock-retry');
        const spokenAt = Date.now() - 5 * MIN;
        const ctx = () => makeCtx(char, {
            skipSecondPassLLM: true,
            spokenAt,
            mcdInheritMeta: cloudMeta,
            directives: [{ type: 'app_lock', kind: 'app', target: '彼方', minutes: 45 }],
        });
        // 第一趟只跑完副作用（锁和系统提示），正文没来得及落库；重试那一趟照常带着指令重放
        await applyAssistantPostProcessing('', ctx());
        await applyAssistantPostProcessing('去睡觉', ctx());
        expect((await texts(char.id)).filter(r => r.role === 'system')).toHaveLength(1);
        expect(readAppLocks()).toEqual([expect.objectContaining({ until: spokenAt + 45 * MIN })]);
    });

    it('同一条回复里「锁 → 解 → 再锁」同一个目标，最后是锁着的', async () => {
        const char = lockChar('lock-relock');
        await applyAssistantPostProcessing(
            '[[ACTION:LOCK | app | 彼方 | 45]]\n算了\n[[ACTION:UNLOCK | app | 彼方]]\n还是锁上吧\n[[ACTION:LOCK | app | 彼方 | 45]]',
            makeCtx(char),
        );
        expect(readAppLocks()).toEqual([expect.objectContaining({ targetId: AppID.VRWorld, byCharId: char.id })]);
    });

    it('回连后的第二轮照抄同一个标签：按这句话说出口的时刻算，不重新计时', async () => {
        const char = lockChar('lock-second-round');
        const spokenAt = Date.now() - 5 * MIN;
        vi.spyOn(agenticTools, 'runSearch').mockResolvedValue({ ok: true, query: '天气', resultsText: '晴', rawResultCount: 1 } as any);
        // 第二轮留言不同，整条指令不算跨轮复述，会真的再执行一次
        replyWith('明天晴天\n[[ACTION:LOCK | app | 彼方 | 45 | 晚安]]');
        await applyAssistantPostProcessing('我查查\n[[ACTION:LOCK | app | 彼方 | 45]]\n[[SEARCH: 天气]]', makeCtx(char, {
            spokenAt,
            fullMessages: [{ role: 'user', content: '在吗' }],
        }));
        expect((await texts(char.id)).filter(r => r.role === 'system')).toHaveLength(1);
        const [lock] = readAppLocks();
        expect(lock.until).toBe(spokenAt + 45 * MIN);
    });
});

describe('回连后的第二轮复述了前一轮的动作', () => {
    /** 第一轮说 first 并查资料，第二轮说 second。返回聊天里的系统提示。 */
    const twoRounds = async (char: any, first: string, second: string) => {
        vi.spyOn(agenticTools, 'runSearch').mockResolvedValue({ ok: true, query: '天气', resultsText: '晴', rawResultCount: 1 } as any);
        replyWith(second);
        await applyAssistantPostProcessing(`我查查\n${first}\n[[SEARCH: 天气]]`, makeCtx(char, { fullMessages: [{ role: 'user', content: '在吗' }] as any }));
        const rows = await texts(char.id);
        expect(JSON.stringify(rows)).not.toContain('ACTION');
        return rows.filter(r => r.role === 'system').map(r => r.content);
    };
    const LOCK_A = '[[ACTION:LOCK | app | 彼方 | 45]]';
    beforeEach(() => { localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: [AppID.VRWorld, AppID.Music], chat: true })); });
    afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

    it('又新锁了别的 App 和聊天窗口：复述的不重做，新写的生效', async () => {
        const char = lockChar('repeat-lock');
        await DB.saveCharacter(char);
        expect(await twoRounds(char, LOCK_A, `明天晴天\n${LOCK_A}\n[[ACTION:LOCK | app | 音乐 | 30]]\n[[ACTION:LOCK | chat | 自己 | 10]]`))
            .toEqual(['阿澈 锁了『彼方』45 分钟', '阿澈 锁了『音乐』30 分钟', '阿澈 锁了『和阿澈的聊天窗口』10 分钟']);
        expect(readAppLocks().map(l => l.targetId)).toEqual([AppID.VRWorld, AppID.Music, char.id]);
    });

    it('复述的是别的动作时，解锁照样生效', async () => {
        const char = lockChar('repeat-unlock');
        localStorage.setItem(APP_LOCKS_KEY, JSON.stringify([{ kind: 'app', targetId: AppID.VRWorld, byCharId: char.id, until: Date.now() + 90 * MIN, at: 1 }]));
        expect(await twoRounds(char, '[[ACTION:POKE]]', '放过你\n[[ACTION:POKE]]\n[[ACTION:UNLOCK | app | 彼方]]')).toContain('阿澈 解开了『彼方』');
        expect(readAppLocks()).toEqual([]);
    });

    it('新写的几条按先后执行：解开再锁上，最后是锁着的', async () => {
        const char = lockChar('repeat-order');
        expect(await twoRounds(char, LOCK_A, `${LOCK_A}\n[[ACTION:UNLOCK | app | 彼方]]\n[[ACTION:LOCK | app | 彼方 | 20]]`))
            .toEqual(['阿澈 锁了『彼方』45 分钟', '阿澈 解开了『彼方』', '阿澈 锁了『彼方』20 分钟']);
        expect(readAppLocks()).toHaveLength(1);
    });

    it('新写的是锁手机：真机锁上', async () => {
        const latch = installFakeLatch();
        await connectLatch('latch-key');
        const inner = globalThis.fetch;
        const char = lockChar('repeat-phone');
        vi.spyOn(agenticTools, 'runSearch').mockResolvedValue({ ok: true, query: '天气', resultsText: '晴', rawResultCount: 1 } as any);
        vi.stubGlobal('fetch', async (url: any, init: any) => String(url).includes('latchmcp') ? inner(url, init) : {
            ok: true, status: 200, headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
            text: async () => JSON.stringify({ choices: [{ message: { content: `好\n${LOCK_A}\n[[ACTION:LOCK | phone | 学习 | 30]]` } }] }),
        });
        await applyAssistantPostProcessing(`我查查\n${LOCK_A}\n[[SEARCH: 天气]]`, makeCtx(char, { fullMessages: [{ role: 'user', content: '在吗' }] as any }));
        expect(latch.lock).toMatchObject({ reference: phoneLockReference('default', char.id), presetId: 'p-study' });
        expect(readAppLocks().map(l => l.kind)).toEqual(['app', 'phone']);
    });
});
