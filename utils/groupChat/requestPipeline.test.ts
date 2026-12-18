import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message, UserProfile } from '../../types';
import { ContextBuilder } from '../context';
import { getLatestRecallReceipt } from '../memoryPalace/recallReceipts';
import { buildDirectorInstruction, buildGroupHistoryBlock, buildRoundRobinInstruction } from './prompts';
import { buildDirectorNpcBlock, buildGroupNpcRosterBlock } from './npc';
import {
    assembleGroupRequestMessages,
    buildGroupLlmParams,
    buildGroupMemberStableBlock,
    buildGroupMemberVolatileSection,
    buildGroupRerollPrompt,
    buildGroupStableHeader,
    buildGroupVolatileTail,
    describeGroupChatGap,
    GROUP_DIRECTOR_DEFAULT_MAX_TOKENS,
    recallForGroupMember,
    resolveGroupHistoryClock,
} from './requestPipeline';

const recallCalls = vi.hoisted(() => [] as any[]);
vi.mock('../memoryPalace/pipeline', () => ({
    injectMemoryPalace: vi.fn(async (...args: any[]) => {
        recallCalls.push(args);
        return { entryPoint: args[4]?.entryPoint };
    }),
}));

beforeEach(() => {
    localStorage.clear();
    recallCalls.length = 0;
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const api = { baseUrl: 'https://example.invalid/v1', model: 'm' };

describe('生成参数跟设置走', () => {
    it('用户设了温度和输出上限，两种模式都照用', () => {
        const custom = { ...api, temperature: 0.4, maxTokens: 1234 };
        expect(buildGroupLlmParams(custom, 'director')).toEqual({ model: 'm', temperature: 0.4, max_tokens: 1234 });
        expect(buildGroupLlmParams(custom, 'roundRobin')).toEqual({ model: 'm', temperature: 0.4, max_tokens: 1234 });
    });

    it('没设上限：导演模式给 8000，轮询与私聊同一默认；没设温度时与私聊同一默认', () => {
        expect(buildGroupLlmParams(api, 'director').max_tokens).toBe(GROUP_DIRECTOR_DEFAULT_MAX_TOKENS);
        expect(buildGroupLlmParams(api, 'roundRobin')).toEqual({ model: 'm', temperature: 0.85, max_tokens: 8000 });
    });

    it('不发思考参数（角色开了思考也不带）', () => {
        const params = buildGroupLlmParams({ ...api, model: 'claude-x' }, 'director') as Record<string, unknown>;
        expect(params.model).toBe('claude-x');
        expect(params).not.toHaveProperty('thinking');
        expect(params).not.toHaveProperty('reasoning_effort');
    });
});

describe('群时间与时区', () => {
    it('群时间流逝只说时长，不按设备钟判深夜', () => {
        const now = Date.UTC(2026, 6, 1, 18, 0);
        const gap = describeGroupChatGap(now - 3 * 3600_000, now);
        expect(gap).toBe('距离上次发言过了 3 小时。');
        expect(describeGroupChatGap(undefined, now)).toBe('这是群聊的第一条消息。');
    });

    it('历史时间戳：成员同一时区用他们的钟，不同时区用用户的钟并说明，全关时间感知就不标', () => {
        const ny = { id: 'a', name: '阿一', customTimezoneEnabled: true, customTimezone: 'America/New_York' } as CharacterProfile;
        const local = { id: 'b', name: '小白' } as CharacterProfile;
        const off = { id: 'c', name: '阿三', timeAwarenessEnabled: false } as CharacterProfile;
        expect(resolveGroupHistoryClock([ny], '小明')).toEqual({ timeZone: 'America/New_York', hideTimestamps: false, note: '' });
        expect(resolveGroupHistoryClock([ny, off], '小明').timeZone).toBe('America/New_York');
        const mixed = resolveGroupHistoryClock([ny, local], '小明');
        expect(mixed.timeZone).toBeUndefined();
        expect(mixed.note).toContain('小明那边的钟');
        expect(resolveGroupHistoryClock([off], '小明').hideTimestamps).toBe(true);
    });
});

describe('稳定前缀不随「现在」变化', () => {
    const user = { name: '小明', bio: '' } as UserProfile;
    const members = [
        {
            id: 'a', name: '阿一', systemPrompt: '你是阿一。', timeAwarenessEnabled: true,
            customTimezoneEnabled: true, customTimezone: 'America/New_York',
            memoryPalaceEnabled: true, memoryPalaceInjection: '### 记忆宫殿召回\n- 【召回片段】上周一起看了流星雨',
        },
        { id: 'b', name: '小白', systemPrompt: '你是小白。', timeAwarenessEnabled: true },
    ] as CharacterProfile[];
    const base = Date.UTC(2026, 6, 1, 12, 0);
    const baseHistory: Message[] = [
        { id: 1, charId: 'a', role: 'assistant', type: 'text', content: '早', timestamp: base } as Message,
        { id: 2, charId: '', role: 'user', type: 'text', content: '早呀，今天吃什么', timestamp: base + 60_000 } as Message,
    ];
    const npcMessage = { id: 3, charId: 'npc_a', role: 'assistant', type: 'text', content: '+1 火锅', timestamp: base + 90_000 } as Message;
    const npcList = [{ id: 'npc_a', name: '阿杰', persona: '夜猫子，爱接梗', createdAt: 1 }];

    // 与 apps/GroupChat.tsx 的 triggerDirector / triggerRoundRobin 同样的拼法
    const assemble = async (now: number, mode: 'director' | 'roundRobin', withNpcs: boolean) => {
        const history = withNpcs ? [...baseHistory, npcMessage] : baseHistory;
        const npcs = withNpcs ? npcList : [];
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const speaking = mode === 'director' ? members : [members[0]];
        const sharedScene = ContextBuilder.buildGroupSharedScene(members.map(m => ({ ...m, mountedWorldbooks: [] })), user, history, 'group.groupChat');
        const clock = resolveGroupHistoryClock(speaking, user.name);
        // 群友：导演模式在成员档案后加带 ID 的群友块，轮询模式在群头带名单
        let context = buildGroupStableHeader('周末群', sharedScene.text, '', clock.note, mode === 'director' ? '' : buildGroupNpcRosterBlock(npcs));
        const sections: string[] = [];
        for (const member of speaking) {
            context += await buildGroupMemberStableBlock(member, user, sharedScene, history);
            sections.push(await buildGroupMemberVolatileSection({
                member, userName: user.name, privateGap: '刚刚才私聊过', privateMsgs: [], liveGroupMsgs: history,
                timelineCap: 40, resolveSpeaker: m => m.charId === member.id ? '我' : '小白',
            }));
        }
        if (mode === 'director') context += buildDirectorNpcBlock(npcs);
        const block = buildGroupHistoryBlock(history, members, [], user.name, 3, { timeZone: clock.timeZone, hideTimestamps: clock.hideTimestamps, npcs });
        const instruction = mode === 'director'
            ? buildDirectorInstruction({ ...block, text: '（见下方独立消息历史）' }, '无')
            : buildRoundRobinInstruction('阿一', { ...block, text: '（见下方独立消息历史）' }, '无');
        const messages = assembleGroupRequestMessages({
            members: speaking, user, systemPrompt: `${context}\n\n${instruction}\n`, history: block,
            volatileTail: buildGroupVolatileTail(describeGroupChatGap(history.at(-1)!.timestamp, Date.now()), sections),
        });
        vi.useRealTimers();
        return messages;
    };

    it.each([
        ['director', false], ['roundRobin', false], ['director', true], ['roundRobin', true],
    ] as const)('%s（群友：%s）：尾段之前逐字相同，变化只在尾段', async (mode, withNpcs) => {
        const early = await assemble(base + 2 * 60_000, mode, withNpcs);
        const late = await assemble(base + 26 * 3600_000 + 7 * 60_000, mode, withNpcs);
        const tailIndex = early.findIndex(m => m.role === 'system' && String(m.content).startsWith('### 【本轮实时状态】'));
        expect(tailIndex).toBeGreaterThan(0);
        expect(late.slice(0, tailIndex)).toEqual(early.slice(0, tailIndex));
        expect(late[tailIndex]).not.toEqual(early[tailIndex]);
        // 时间与召回都在尾段，不在前缀
        const prefix = JSON.stringify(early.slice(0, tailIndex));
        expect(prefix).not.toContain('当前时间 (Now)');
        expect(prefix).not.toContain('【召回片段】');
        // 群友名单在稳定段里，群友的历史发言标群友名字；没有群友时不出现群友段
        if (withNpcs) {
            expect(prefix).toContain('夜猫子，爱接梗');
            expect(prefix).toContain('阿杰: +1 火锅');
            if (mode === 'director') expect(prefix).toContain('阿杰（ID: npc_a）');
        } else {
            expect(prefix).not.toContain('【群友');
        }
        expect(String(early[tailIndex].content)).toContain('当前时间 (Now)');
        expect(String(early[tailIndex].content)).toContain('「阿一」此刻');
        if (mode === 'director') expect(String(early[tailIndex].content)).toContain('【召回片段】');
    });
});

describe('群聊召回不写私聊回执', () => {
    it('走 group_chat 入口，召回回执交给空回调，私聊的回执表不变', async () => {
        const member = { id: 'a', name: '阿一', memoryPalaceInjection: '旧的私聊召回' } as CharacterProfile;
        const history = [{ id: 1, charId: '', role: 'user', type: 'text', content: '在吗', timestamp: 1 } as Message];
        const { member: recalled } = await recallForGroupMember({
            member, queryMessages: history, analysisMessages: history, userName: '小明', nameOf: () => '小白',
        });
        const [char, , , , context] = recallCalls[0];
        expect(context.entryPoint).toBe('group_chat');
        expect(typeof context.onRecallReceipt).toBe('function');
        context.onRecallReceipt(['memory-1']);
        expect(getLatestRecallReceipt('a')).toBeNull();
        // 召回写在副本上，角色列表里的那份不动
        expect(char).toBe(recalled);
        expect(recalled.memoryPalaceInjection).toBe('');
        expect(member.memoryPalaceInjection).toBe('旧的私聊召回');
    });
});

describe('重新生成说明', () => {
    const originals = [
        { id: 1, charId: 'a', role: 'assistant', type: 'text', content: '哈哈哈', timestamp: 1 },
        { id: 2, charId: 'b', role: 'assistant', type: 'emoji', content: 'u', metadata: { stickerName: '开心' }, timestamp: 2 },
        { id: 3, charId: 'b', role: 'assistant', type: 'transfer', content: '[红包]', timestamp: 3 },
    ] as Message[];
    const nameOf = (m: Message) => (m.charId === 'a' ? '阿一' : '小白');

    it('导演模式：旧稿带说话人，按 JSON 数组重出整轮', () => {
        const prompt = buildGroupRerollPrompt(originals, { mode: 'director', nameOf });
        expect(prompt).toContain('用户点击了重新生成');
        expect(prompt).toContain(JSON.stringify(['阿一：哈哈哈', '小白：[[SEND_EMOJI: 开心]]', '小白：[transfer]']));
        expect(prompt).toContain('JSON 数组');
        expect(prompt).not.toContain('[[SKIP]]');
    });

    it('轮询模式：只让当前成员重写自己的发言，可以 [[SKIP]]', () => {
        const prompt = buildGroupRerollPrompt(originals, { mode: 'roundRobin', nameOf, memberName: '阿一' });
        expect(prompt).toContain('现在轮到「阿一」');
        expect(prompt).toContain('[[SKIP]]');
        expect(prompt).not.toContain('JSON 数组');
    });

    it('附在「继续本轮」之后，作为最后一条 user 消息', () => {
        const block = buildGroupHistoryBlock([], [], [], '小明');
        const messages = assembleGroupRequestMessages({
            members: [], user: { name: '小明' } as UserProfile, systemPrompt: 'S', history: block, volatileTail: 'T', rerollPrompt: 'R',
        });
        expect(messages.map(m => [m.role, m.content])).toEqual([
            ['system', 'S'], ['system', 'T'], ['user', '请按以上规则继续本轮群聊。'], ['user', 'R'],
        ]);
    });
});
