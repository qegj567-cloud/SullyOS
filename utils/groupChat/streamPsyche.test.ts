// 群聊流式预览与心象：增量 JSON 解析、预览过滤、心象挂载与思考分流。见 docs/group-chat.md「流式预览」「心象」。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractStreamingDirectorActions, parseDirectorActions, readRoundRobinReply } from './parse';
import { directorPreviewBubbles, roundRobinPreviewBubbles } from './streamPreview';
import { dispatchMemberActions, type DispatchContext } from './dispatch';
import { buildDirectorPsychePrompt, buildGroupHistoryBlock } from './prompts';
import { buildGroupLlmParams, isGroupPsycheActive } from './requestPipeline';
import { DB } from '../db';
import type { CharacterProfile, Message } from '../../types';

const full = `<think>先想想 [谁] 说话</think>
\`\`\`json
[
  {"charId": "a", "psyche": "他又来了……\\"烦\\"[叹气]", "content": "你说的\\"那个\\"是 [这个] 吗？\\n我看看 {好像} 对"},
  {"charId": "b", "content": "哈哈 [[SEND_EMOJI: 开心]]\\n[[PRIVATE: 悄悄说\\n第二行也不能露]]\\n收到"},
  {"charId": "a", "content": "[[GRAB_PACKET]]\\n抢到啦"}
]
\`\`\``;

describe('导演模式增量 JSON 解析', () => {
    it('在任意分片边界上只吐出完整元素，且结果逐步增长', () => {
        const final = parseDirectorActions(full);
        let previous: unknown[] = [];
        for (let cut = 0; cut <= full.length; cut++) {
            const partial = extractStreamingDirectorActions(full.slice(0, cut));
            expect(partial.length).toBeGreaterThanOrEqual(previous.length);
            expect(partial).toEqual(final.slice(0, partial.length));
            previous = partial;
        }
        expect(previous).toEqual(final);
    });

    it('字符串里的转义引号和括号不算结构；未完成元素不吐出', () => {
        const cutInsideString = full.indexOf('{好像}') + 2;
        expect(extractStreamingDirectorActions(full.slice(0, cutInsideString))).toEqual([]);
        const firstEnd = full.indexOf('}', full.indexOf('{好像}') + 4) + 1;
        expect(extractStreamingDirectorActions(full.slice(0, firstEnd))).toEqual([
            { charId: 'a', content: '你说的"那个"是 [这个] 吗？\n我看看 {好像} 对', psyche: '他又来了……"烦"[叹气]' },
        ]);
    });

    it('整包与 parseDirectorActions 一致，心象挂在 psyche 上', () => {
        expect(extractStreamingDirectorActions(full)).toEqual(parseDirectorActions(full));
        expect(parseDirectorActions(full)[0].psyche).toBe('他又来了……"烦"[叹气]');
        expect(parseDirectorActions('[{"charId":"a","content":"嗯"}]')).toEqual([{ charId: 'a', content: '嗯' }]);
        // 正文为空的元素整条丢弃，心象不顶替正文
        expect(parseDirectorActions('[{"charId":"a","psyche":"想","content":""}]')).toEqual([]);
    });
});

describe('预览只显示说出口的文字', () => {
    it('导演模式：不显示心象、JSON 语法、悄悄话和动作标记，只显示本群成员', () => {
        const bubbles = directorPreviewBubbles(full, ['a', 'b']);
        expect(bubbles).toEqual([
            { charId: 'a', text: '你说的"那个"是 [这个] 吗？' },
            { charId: 'a', text: '我看看 {好像} 对' },
            { charId: 'b', text: '哈哈' },
            { charId: 'b', text: '收到' },
            { charId: 'a', text: '抢到啦' },
        ]);
        const shown = JSON.stringify(bubbles.map(b => b.text));
        for (const hidden of ['烦', '悄悄说', '第二行', 'charId', 'psyche', 'SEND_EMOJI', 'GRAB_PACKET', '先想想']) expect(shown).not.toContain(hidden);
        expect(directorPreviewBubbles(full, ['b']).every(b => b.charId === 'b')).toBe(true);
    });

    it('轮询模式：跨行悄悄话、未闭合标记、思考标签、名字前缀和 [[SKIP]] 都不显示', () => {
        expect(roundRobinPreviewBubbles('<think>心里话</think>小夏：第一句\n[[PRIVATE: 别说\n出去]]\n第二句\n[[PRIV', '小夏'))
            .toEqual(['第一句', '第二句']);
        expect(roundRobinPreviewBubbles('[[SKIP]]', '小夏')).toEqual([]);
    });
});

describe('轮询模式思考分流', () => {
    it('心象开着：reasoning 与 <think> 进心象，不进正文', () => {
        const reply = readRoundRobinReply({ content: '<think>标签里的</think>说出口的', reasoning_content: '字段里的' }, '小夏', true);
        expect(reply.content).toBe('说出口的');
        expect(reply.psyche).toBe('字段里的\n\n标签里的');
        expect(reply.content).not.toContain('标签里的');
    });

    it('心象关着：不取心象，思考也不漏进正文', () => {
        const reply = readRoundRobinReply({ content: [{ type: 'thinking', thinking: '想' }, { type: 'text', text: '说' }], reasoning_content: '想' }, '小夏', false);
        expect(reply).toEqual({ skipped: false, content: '说', psyche: '', psycheOnly: false });
    });

    it('只有思考没有正文：按潜水处理，不拿思考补正文', () => {
        expect(readRoundRobinReply({ content: '', reasoning_content: '想了很多' }, '小夏', true))
            .toEqual({ skipped: true, content: '', psyche: '', psycheOnly: true });
        expect(readRoundRobinReply({ content: '[[SKIP]]', reasoning_content: '算了' }, '小夏', true).psycheOnly).toBe(false);
    });
});

describe('思考参数', () => {
    const api = { baseUrl: 'https://example.invalid/v1', model: 'claude-x', maxTokens: 8000 };
    it('只有轮询模式、心象生效且没有工具时才发', () => {
        expect(buildGroupLlmParams(api, 'roundRobin', { thinkingActive: true })).toHaveProperty('thinking');
        expect(buildGroupLlmParams(api, 'roundRobin', { thinkingActive: false })).not.toHaveProperty('thinking');
        expect(buildGroupLlmParams(api, 'roundRobin', { thinkingActive: true, toolModeActive: true })).not.toHaveProperty('thinking');
        expect(buildGroupLlmParams(api, 'director', { thinkingActive: true })).not.toHaveProperty('thinking');
    });
    it('群开关和成员心象都开才算生效；老群缺省为关', () => {
        expect(isGroupPsycheActive({}, { showThinkingChain: true })).toBe(false);
        expect(isGroupPsycheActive({ psycheEnabled: true }, { showThinkingChain: false })).toBe(false);
        expect(isGroupPsycheActive({ psycheEnabled: true }, { showThinkingChain: true })).toBe(true);
    });
});

describe('导演模式心象提示词', () => {
    const settings = (over = {}) => ({ enabled: true, mode: 'append' as const, customPrompt: '', ...over });
    it('没人开心象时不加；开了的成员点名并说明 psyche 字段', () => {
        expect(buildDirectorPsychePrompt([], '用户')).toBe('');
        expect(buildDirectorPsychePrompt([{ name: '小夏', settings: settings({ enabled: false }) }], '用户')).toBe('');
        const prompt = buildDirectorPsychePrompt([{ name: '小夏', settings: settings({ customPrompt: '多用拟声词' }) }, { name: '阿青', settings: settings({ mode: 'replace', customPrompt: '只写一句' }) }], '用户');
        expect(prompt).toContain('"psyche"');
        expect(prompt).toContain('「小夏」、「阿青」');
        expect(prompt).toContain('多用拟声词');
        expect(prompt).toContain('「阿青」的心象只按这段要求写');
    });
});

describe('心象挂到成员本轮第一条群气泡', () => {
    const ctx: DispatchContext = {
        groupId: 'g', memberIds: ['a', 'b'], characters: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }] as any,
        emojis: [], categories: [], refresh: async () => {}, addToast: () => {}, userName: '用户', instant: true,
    };
    afterEach(() => vi.restoreAllMocks());

    it('只挂一次；首个动作只有悄悄话时挂到后面第一条群气泡；没心象的成员不挂', async () => {
        const save = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
        await dispatchMemberActions([
            { charId: 'a', content: '[[PRIVATE: 只给你]]', psyche: '甲在想' },
            { charId: 'b', content: '乙说' },
            { charId: 'a', content: '甲一\n甲二' },
        ], ctx);
        expect(save.mock.calls.map(([m]) => [m.groupId ?? null, m.content, m.metadata?.thinkingChain ?? null])).toEqual([
            [null, '只给你', null],
            ['g', '乙说', null],
            ['g', '甲一', '甲在想'],
            ['g', '甲二', null],
        ]);
    });
});

describe('心象不进下一轮请求的群历史', () => {
    it('群历史只取正文', () => {
        const message = { id: 1, role: 'assistant', type: 'text', content: '说出口的', timestamp: 1, charId: 'a', metadata: { thinkingChain: '心里话' } } as Message;
        const block = buildGroupHistoryBlock([message], [{ id: 'a', name: '甲' } as CharacterProfile], [], '用户');
        expect(block.text).toContain('说出口的');
        expect(JSON.stringify(block)).not.toContain('心里话');
    });
});
