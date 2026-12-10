/**
 * 群聊召回走交互式分析（智能语境 + 决策模型），但和私聊分开：
 * 决策模型看到的是带说话人名字的群聊记录，谈话状态不写进该成员的私聊状态。
 * 不写私聊召回回执的部分见 requestPipeline.test.ts。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message } from '../../types';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { CONVERSATION_ENGAGEMENT_STORAGE_PREFIX } from '../memoryPalace/conversationEngagement';
import { renderSmartContextGuidance } from '../memoryPalace/smartContext';
import { recallForGroupMember } from './requestPipeline';

let nextId = 1;
const msg = (role: Message['role'], content: string, charId = 'a'): Message => ({
    id: nextId++, charId, role, type: 'text', content, timestamp: nextId * 1000,
} as Message);

let decisionInputs: string[] = [];

beforeEach(() => {
    nextId = 1;
    decisionInputs = [];
    localStorage.clear();
    for (const method of ['log', 'groupCollapsed', 'groupEnd', 'warn'] as const) vi.spyOn(console, method).mockImplementation(() => {});
    localStorage.setItem('os_api_config', JSON.stringify({
        baseUrl: 'https://chat.example.invalid/v1', apiKey: 'test-chat-key', model: 'test',
        decisionApi: { format: 'gemini', apiKey: 'test-decision-key', baseUrl: '', model: '', uses: { smartContext: true } },
    }));
    localStorage.setItem('os_memory_palace_config', JSON.stringify({ featureFlags: { recallRouter: true, deepEngagement: true } }));
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
        decisionInputs.push(JSON.stringify(JSON.parse(String(init.body))));
        return new Response(JSON.stringify({ answers: {} }), { status: 200 });
    }));
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const member = { id: 'a', name: '阿一', memoryPalaceEnabled: false } as CharacterProfile;
const nameOf = (id: string) => ({ a: '阿一', b: '小白' } as Record<string, string>)[id] || '成员';

describe('群聊召回入口', () => {
    it('发决策请求，共享输入里分得清角色本人和其他群成员', async () => {
        const history = [
            msg('assistant', '今天食堂又是土豆。', 'b'),
            msg('assistant', '我带了饭。', 'a'),
            msg('user', '单位那件事还没讲完。', ''),
        ];
        const { trace } = await recallForGroupMember({ member, queryMessages: history, analysisMessages: history, userName: '小明', nameOf });
        expect(trace.entryPoint).toBe('group_chat');
        expect(decisionInputs).toHaveLength(1);
        expect(decisionInputs[0]).toContain('群成员 小白：今天食堂又是土豆。');
        expect(decisionInputs[0]).toContain('角色：我带了饭。');
        expect(decisionInputs[0]).toContain('用户：单位那件事还没讲完。');
        // 交互式分析跑了，尾段能拿到智能语境
        expect(trace.deepEngagement?.status).not.toBe('out_of_scope');
        expect(typeof renderSmartContextGuidance(trace, false, member.name)).toBe('string');
    });

    it('不写也不读该成员的私聊谈话状态', async () => {
        const history = [msg('user', '单位那件事还没讲完。', '')];
        await recallForGroupMember({ member, queryMessages: history, analysisMessages: history, userName: '小明', nameOf });
        expect(Object.keys(localStorage).filter(key => key.startsWith(CONVERSATION_ENGAGEMENT_STORAGE_PREFIX))).toEqual([]);

        // 对照：私聊入口会落盘
        await injectMemoryPalace({ ...member }, history, undefined, '小明', { entryPoint: 'chat_app' });
        expect(localStorage.getItem(`${CONVERSATION_ENGAGEMENT_STORAGE_PREFIX}a`)).not.toBeNull();
    });

    it('语境分析用本轮开始时的记录：后发言成员也对着用户那一轮分析', async () => {
        const start = [msg('user', '单位那件事还没讲完。', '')];
        const afterFirstSpeaker = [...start, msg('assistant', '怎么了？', 'b')];
        const { trace } = await recallForGroupMember({
            member, queryMessages: afterFirstSpeaker, analysisMessages: start, userName: '小明', nameOf,
        });
        expect(decisionInputs).toHaveLength(1);
        expect(decisionInputs[0]).toContain('用户：单位那件事还没讲完。');
        expect(trace.contextAnalyzer?.analyzable).toBe(true);
    });
});
