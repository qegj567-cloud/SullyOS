// @vitest-environment jsdom
// 交云端代跑的每种请求，假模型都要认得出来，回复也要过得了 App 自己的落地。
// 提示词由应用的真函数拼（查手机的写在组件里，点真实按钮取），回复交给真的解析和写库代码；
// 云端代跑发出的消息、落地用的函数和本机是同一份，所以这里走本机那条路。
// 新增一种代跑用途后这里会挂（CASES 缺一项）：补上它的请求和预期。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ useOS: vi.fn(), toast: vi.fn() }));
vi.mock('../../../context/OSContext', async original => ({ ...await original<object>(), useOS: h.useOS }));
vi.mock('../../../components/os/TokenImg', () => ({ default: () => null }));

import CheckPhone from '../../../apps/CheckPhone';
import { buildDreamMessages } from '../../../apps/DreamTheater';
import { generatePersonaScript } from '../../../apps/PersonaSim';
import { GenerationTurn } from '../../../utils/generationRuns';
import { settleTurns } from '../../../utils/testSettle';
import { CLOUD_GEN_PURPOSES, type CloudGenPurpose } from '../../../utils/amsgCloudGenJob';
import { DatePrompts } from '../../../utils/datePrompts';
import { DB } from '../../../utils/db';
import { fetchDreamScript } from '../../../utils/dreamScript';
import { commentOnFriendPost, ensurePublicFriendFeed, mutateFriendFeed, publishFriendPost, readFriendFeed, saveFriendFeedSettings } from '../../../utils/friendFeed';
import { refreshFriendFeed } from '../../../utils/friendFeedRefresh';
import { runImmediateFriendReplies } from '../../../utils/friendFeedReplies';
import { defaultFriendFeedSettings } from '../../../utils/friendFeedSettings';
import { buildDigestRequest, indexDigestMaterial, parseDigestResponse, type DigestMaterial } from '../../../utils/memoryPalace/digestion';
import { buildCompressionRequest, buildRecompressionRequest, parseCompressionResponse, parseRecompressionResponse } from '../../../utils/memoryPalace/eventBoxCompression';
import { buildExtractionRequest, parseExtractionResponse } from '../../../utils/memoryPalace/extraction';
import { buildPlateMessages, parsePlateLlmReply } from '../../../utils/memoryPalace/roomPlateCore';
import type { EventBox, MemoryNode } from '../../../utils/memoryPalace/types';
import { openNoticeTarget } from '../../../utils/openNotice';
import { generateDailyScheduleForChar } from '../../../utils/scheduleGenerator';
import { planResponse, type ReplyPlan } from './scenarios';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const user = { name: '小明', avatar: '', bio: '' } as any;
const charOf = (id: string, name: string, extra = {}) => ({ id, name, avatar: '', description: '', systemPrompt: `${name}的设定`, memories: [], mountedWorldbooks: [],
    contextRangePolicyVersion: 1, contextRangeMode: 'manual', contextLimit: 20, scheduleFeatureEnabled: true, ...extra }) as any;
const a = charOf('fake-a', '阿白'), b = charOf('fake-b', '阿绿');
const API = { baseUrl: 'https://fake.invalid/v1', apiKey: 'fake-llm', model: 'fake/side-effects' } as any;

const completionOf = (content: string) => ({ choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
/** 场景选副作用合集：认错类型的请求会吃到带标签的正文，后面的解析过不去。 */
const answer = (messages: unknown[]) => {
    const { plan, requestKind } = planResponse({ model: API.model, messages });
    return { kind: requestKind as string, content: (plan as ReplyPlan).content, response: completionOf((plan as ReplyPlan).content) };
};
/** 把 App 的模型请求接到假模型上，返回依次认出的类型。 */
function installFakeLlm(): string[] {
    const kinds: string[] = [];
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
        if (!String(url).startsWith(API.baseUrl)) throw new Error(`不应请求 ${String(url).slice(0, 80)}`);
        const { kind, response } = answer(JSON.parse(String(init!.body)).messages);
        kinds.push(kind);
        return Response.json(response);
    });
    return kinds;
}

const node = (id: string, extra: Partial<MemoryNode> = {}) => ({ id, charId: a.id, content: `一起去看了海（${id}）`, room: 'living_room', tags: ['海'], importance: 5, mood: 'happy',
    embedded: true, createdAt: 1, lastAccessedAt: 1, accessCount: 0, ...extra }) as MemoryNode;

beforeEach(async () => {
    await DB.deleteDB(); localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    for (const char of [a, b]) await DB.saveCharacter(char);
    await DB.saveUserProfile(user);
    await ensurePublicFriendFeed();
    await saveFriendFeedSettings({ ...defaultFriendFeedSettings(), characterWeights: { [a.id]: 10, [b.id]: 0 } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// ─── 哔哔 ───

/** 用户发一条动态、留一句话，让角色接。 */
const reply = async (postId: string, text = '你在吗') => {
    const triggerId = await commentOnFriendPost(postId, user.name, text, undefined, () => 0);
    return runImmediateFriendReplies(postId, user, API, undefined, triggerId);
};
const commentsOf = async (postId: string) => (await readFriendFeed()).posts.find(p => p.id === postId)!.comments;

describe('哔哔 · 评论接话', () => {
    it('角色本人接一句；同一条动态下连着接几次，每次都落得进去', async () => {
        const kinds = installFakeLlm();
        const postId = await publishFriendPost('public', user.name, '今天的云很好看');
        for (let i = 0; i < 3; i++) expect((await reply(postId, `第 ${i} 句`)).commentCount).toBe(1);
        expect(kinds).toEqual(['friend-reply', 'friend-reply', 'friend-reply']);
        const own = (await commentsOf(postId)).filter(c => c.authorId === a.id);
        expect(own).toHaveLength(3);
        for (const c of own) expect(c.text).toContain('假模型的接话');
        expect((await readFriendFeed()).replyJobs?.every(job => job.done && !job.failed)).toBe(true);
    });

    it('这一轮只许路人说话时，由路人接', async () => {
        const kinds = installFakeLlm();
        const postId = await publishFriendPost('public', user.name, '今天的云很好看');
        const triggerId = await commentOnFriendPost(postId, user.name, '你在吗', undefined, () => 0);
        await mutateFriendFeed(feed => { feed.replyJobs!.find(job => job.triggerId === triggerId)!.replySelf = false; });
        expect((await runImmediateFriendReplies(postId, user, API, undefined, triggerId)).commentCount).toBe(1);
        expect(kinds).toEqual(['friend-reply']);
        expect((await commentsOf(postId)).at(-1)).toMatchObject({ authorName: '假模型路人' });
    });
});

// ─── 查手机 ───

/** 打开查手机的某个 App，点它的刷新按钮，等到出结果。返回弹出的提示。 */
async function refreshPhone(type: string, label: string, phoneState: object = {}): Promise<string> {
    await DB.saveCharacter({ ...a, phoneState: { records: [], ...phoneState } });
    h.toast.mockClear();
    h.useOS.mockReturnValue({ characters: await DB.getAllCharacters(), activeCharacterId: a.id, characterGroups: [], apiPresets: [], updateCharacter: vi.fn(), closeApp: vi.fn(),
        addToast: h.toast, apiConfig: API, userProfile: user });
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => {
            openNoticeTarget({ kind: 'check-phone', charId: a.id, type }, () => {});
            root.render(React.createElement(CheckPhone));
        });
        await act(() => settleTurns());
        await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent?.includes(label))!.click());
        await vi.waitFor(async () => { await act(() => settleTurns()); expect(h.toast.mock.calls.length, host.textContent!).toBeGreaterThan(0); }, { timeout: 20_000 });
    } finally {
        await act(async () => { root.unmount(); host.remove(); });
    }
    return h.toast.mock.calls[0][0];
}
const phoneState = async () => (await DB.getCharacter(a.id))!.phoneState!;

describe('查手机', () => {
    const custom = (layout: string) => ({ customApps: [{ id: 'app-1', name: '日记本', icon: '', color: '#000', prompt: '写点心情', layout }] });
    it.each([
        ['call', '刷新通话', {}, '未接'], ['order', '刷新订单', {}, '¥1.00'], ['delivery', '刷新外卖', {}, '¥1.00'], ['social', '刷新动态', {}, undefined],
        ['app-1', '刷新数据', custom('generic'), undefined], ['app-1', '刷新数据', custom('shop'), '¥1.00'], ['app-1', '刷新数据', custom('novel'), undefined],
    ])('%s：%s，记录和私聊卡片都写进去', async (type, label, state, value) => {
        const kinds = installFakeLlm();
        expect(await refreshPhone(type, label, state)).toBe('已刷新 2 条数据');
        expect(kinds).toEqual(['check-phone']);
        expect((await phoneState()).records!.map(r => [r.type, r.title, r.value])).toEqual([[type, '假模型记录 1', value], [type, '假模型记录 2', value]]);
        expect((await DB.getMessagesByCharId(a.id)).filter(m => m.type === 'phone_card')).toHaveLength(2);
    });

    it('扫描通讯录：加一位固定的虚构联系人，已有的不动，重复扫描不增加', async () => {
        const kinds = installFakeLlm();
        const kept = { id: 'ct-1', name: '房东', affinity: 40, note: '手写备注', status: 'friend', kind: 'npc', createdAt: 1 };
        expect(await refreshPhone('contacts', '扫描通讯录', { contacts: [kept] })).toBe('已扫描 2 位联系人');
        const { contacts } = await phoneState();
        expect(contacts!.map(c => c.name).sort()).toEqual(['假模型联系人', '房东']);
        expect(contacts!.find(c => c.id === 'ct-1')).toMatchObject(kept);
        expect(await refreshPhone('contacts', '扫描通讯录', { contacts })).toBe('已扫描 2 位联系人');
        expect(kinds).toEqual(['check-phone', 'check-phone']);
    });

    it('扫描通讯录：不许虚构联系人时返回空数组，照常算完成', async () => {
        installFakeLlm();
        expect(await refreshPhone('contacts', '扫描通讯录', { allowFictionalContacts: false })).toBe('已扫描 0 位联系人');
    });
});

// ─── 每种代跑用途 ───

/** 走一遍这个用途的全部请求，核对落地结果，返回依次认出的类型。main = 当主回复，按场景回。 */
const CASES: Record<CloudGenPurpose, { kinds: string[]; run: () => Promise<string[]> }> = {
    schedule: {
        kinds: ['schedule', 'schedule'],
        async run() {
            const kinds = installFakeLlm();
            // 两种风格的提示词标题不同
            for (const scheduleStyle of ['lifestyle', 'mindful']) {
                const schedule = await generateDailyScheduleForChar({ ...a, scheduleStyle }, user, API, true);
                expect(schedule?.slots.map(slot => slot.startTime)).toEqual(['00:00', '08:00']);
            }
            return kinds;
        },
    },
    'persona-sim': {
        kinds: ['persona-sim'],
        async run() {
            const kinds = installFakeLlm();
            const script = await generatePersonaScript({ char: a, userProfile: user, apiConfig: API, mode: 'daily', theme: '普通的一天' }, new GenerationTurn());
            expect(script!.beats.at(-1)).toEqual({ kind: 'end' });
            return kinds;
        },
    },
    dream: {
        kinds: ['dream', 'dream'],
        async run() {
            const kinds = installFakeLlm();
            for (const forcedArchetype of [undefined, 'ocean'] as any[]) {
                const dream = await fetchDreamScript(API, a, await buildDreamMessages({ char: a, userProfile: user, forcedArchetype }));
                expect(dream.fragments.length).toBeGreaterThan(0);
                if (forcedArchetype) expect(dream.archetype).toBe(forcedArchetype);
            }
            return kinds;
        },
    },
    date: {
        // 见面的回复就是主回复，照场景回
        kinds: ['main', 'main'],
        async run() {
            const rows = [{ id: 1, charId: a.id, role: 'user', type: 'text', content: '走吧', timestamp: Date.now(), metadata: { source: 'date' } }] as any[];
            const build = (variant: 'send' | 'reroll') => DatePrompts.buildSessionPayload({ char: a, userProfile: user, allMsgs: rows, emojis: [], userText: '走吧', variant });
            return [await build('send'), await build('reroll')].map(({ messages }) => {
                const { kind, content } = answer(messages);
                expect(content.trim()).not.toBe('');
                return kind;
            });
        },
    },
    'memory-extract': {
        kinds: ['memory-extract'],
        async run() {
            const rows = [{ id: 1, charId: a.id, role: 'user', type: 'text', content: '今天去看海了', timestamp: 1 }] as any[];
            const request = buildExtractionRequest(rows, a.id, a.name, '话少', user.name, [{ id: 'm1', content: '以前也去过海边' } as any], [{ id: 'm2', content: '在感冒' } as any]);
            const { kind, response } = answer(request.messages);
            expect(parseExtractionResponse(response, request.parse).memories).toEqual([]);
            return [kind];
        },
    },
    'memory-compress': {
        kinds: ['memory-compress', 'memory-compress', 'memory-compress'],
        async run() {
            const box = { id: 'eb_1', charId: a.id, name: '看海', tags: [], summaryNodeId: null, liveMemoryIds: ['m1'], archivedMemoryIds: [], compressionCount: 0, createdAt: 1, updatedAt: 1, lastCompressedAt: null } as EventBox;
            // 首次整合和接着旧总结整合：不给正文，原始记忆原样保留
            const kinds = [null, '上次记下的'].map(old => {
                const { kind, response } = answer(buildCompressionRequest(box, old, [node('m1')], a.name, user.name).messages);
                expect(parseCompressionResponse(response, box)).toBeNull();
                return kind;
            });
            // 二次压缩：保留第一次的完整正文
            const { kind, response } = answer(buildRecompressionRequest('很长的一段回忆', a.name).messages);
            expect(parseRecompressionResponse(response)).toBeNull();
            return [...kinds, kind];
        },
    },
    'memory-digest': {
        kinds: ['memory-digest'],
        async run() {
            const material: DigestMaterial & { recentContext: MemoryNode[] } = {
                atticNodes: [node('m1', { room: 'attic' })], anticipations: [], studyNodes: [], userRoomNodes: [], selfRoomNodes: [], recentEpisodes: [node('m2')], recentContext: [],
            };
            const { kind, response } = answer(buildDigestRequest(a.name, a.systemPrompt, material, user.name).messages);
            expect(parseDigestResponse(response, indexDigestMaterial(material))).toEqual([]);
            return [kind];
        },
    },
    'memory-plate': {
        kinds: ['plates'],
        async run() {
            const { kind, content } = answer(buildPlateMessages({ charName: a.name, userName: user.name, identityContext: a.systemPrompt,
                plates: [{ room: 'user_room', entries: ['住在海边'] }], materials: [{ room: 'user_room', lines: ['搬家了'] }] }));
            expect(content).toBe('[]');
            expect(parsePlateLlmReply(content)).toEqual([]);
            return [kind];
        },
    },
    'friend-feed': {
        kinds: ['friend-feed', 'friend-feed'],
        async run() {
            const kinds = installFakeLlm();
            const postId = await publishFriendPost('public', user.name, '今天的云很好看');
            // 这轮不动作：照常收尾，不多出内容，也不占着刷新
            for (const target of [undefined, postId]) expect((await refreshFriendFeed(user, API, undefined, undefined, () => 0, target)).message).not.toBe('');
            const feed = await readFriendFeed();
            expect(feed.posts).toHaveLength(1);
            expect(feed.refreshLease).toBeUndefined();
            return kinds;
        },
    },
    'friend-reply': {
        kinds: ['friend-reply'],
        async run() {
            const kinds = installFakeLlm();
            expect((await reply(await publishFriendPost('public', user.name, '今天的云很好看'))).commentCount).toBe(1);
            return kinds;
        },
    },
    'check-phone': {
        kinds: ['check-phone'],
        async run() {
            const kinds = installFakeLlm();
            expect(await refreshPhone('call', '刷新通话')).toBe('已刷新 2 条数据');
            return kinds;
        },
    },
};

it.each(CLOUD_GEN_PURPOSES)('云端代跑 %s：认得出来，回复落得成', async purpose => {
    expect(await CASES[purpose].run()).toEqual(CASES[purpose].kinds);
});
