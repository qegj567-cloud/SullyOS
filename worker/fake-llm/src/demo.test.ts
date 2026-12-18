import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUX_KINDS, type AuxKind } from './auxRequests';
import { planResponse, type ReplyPlan } from './scenarios';
import { buildDirectorInstruction, buildRoundRobinInstruction } from '../../../utils/groupChat/prompts';
import { parseDirectorActions, stripSkipMarker } from '../../../utils/groupChat/parse';
import { assembleTimeline, buildOrchestratorSystemPrompt, parseOrchestration } from '../../../utils/groupChat/orchestrate';
import { extractJson } from '../../../utils/safeApi';

// 演示模式（utils/demoModel.ts，模型名 fake/demo）的回复审核人员和新用户看得到：
// 不能复述 App 塞的指令，不能出现调试用语，App 要求的格式要能被真实解析器接住。

const TEST_WORDS = /假模型|测试|fake/i;
const demoContent = (messages: object[]) => {
    const { plan } = planResponse({ model: 'fake/demo', messages });
    expect(plan.type).toBe('reply');
    return (plan as ReplyPlan).content;
};

describe('演示回复不复述最后一条 user 消息', () => {
    // 这些都是 App 自己塞进 user 消息的指令，不是用户说的话。
    const appPrompts: Array<[string, string]> = [
        ['电话', '（电话刚接通。你先开口——像平时接到这个人电话一样自然地说第一句话）'],
        ['小屋降级问候（apps/RoomApp.tsx）', '\n\nTask: User entered your room. Just say hello. JSON: { "welcomeMessage": "..." }'],
        ['群聊轮流发言（apps/GroupChat.tsx）', '请按以上规则继续本轮群聊。'],
    ];

    it.each(appPrompts)('%s', (_label, prompt) => {
        const content = demoContent([{ role: 'system', content: '你是小明的朋友。' }, { role: 'user', content: prompt }]);
        expect(content).toBe(demoContent([{ role: 'user', content: '在吗' }]));
        expect(content).not.toContain(prompt.trim().slice(0, 6));
        expect(content).not.toMatch(TEST_WORDS);
        expect(content).toContain('演示模式');
    });
});

describe('辅助请求的默认回复', () => {
    // 让每类默认回复都吐出文字：梦境要原型、心象翻译要 segment id。
    const args = (kind: AuxKind): [string, string] => kind === 'thinking-translate'
        ? ['', JSON.stringify({ segments: [{ id: 0, source: 'a' }] })]
        : ['', ''];
    const shape = (value: unknown): unknown => typeof value === 'string' ? ''
        : Array.isArray(value) ? value.map(shape)
            : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)])) : value;
    const parsed = (text: string) => { try { return JSON.parse(text); } catch { return text; } };
    const kinds = Object.keys(AUX_KINDS) as AuxKind[];

    it.each(kinds)('%s：演示模式下没有调试用语，结构和调试时一样', kind => {
        const demo = AUX_KINDS[kind].reply(...args(kind), true);
        const debug = AUX_KINDS[kind].reply(...args(kind), false);
        expect(demo).not.toMatch(TEST_WORDS);
        expect(shape(parsed(demo))).toEqual(shape(parsed(debug)));
    });

    it('调试用的其他 fake/* 模型保留「假模型」字样', () => {
        const withMarker = kinds.filter(kind => AUX_KINDS[kind].reply(...args(kind), false).includes('假模型'));
        expect(withMarker).toEqual(expect.arrayContaining(['emotion', 'schedule', 'persona-sim', 'dream', 'vision', 'thinking-translate', 'translate']));
    });

    it('按请求的模型名选措辞：fake/demo 用演示措辞，其他 fake/* 用调试措辞', () => {
        const emotion = [{ role: 'user', content: '你是一个角色情绪分析系统。请分析角色「小明」' }];
        const run = (model: string) => (planResponse({ model, messages: emotion }).plan as ReplyPlan).content;
        expect(run('fake/demo')).not.toMatch(TEST_WORDS);
        expect(run('fake/basic')).toContain('假模型');
    });
});

describe('群聊', () => {
    const members = [{ id: 'char-a1', name: '小夏' }, { id: 'char-b2', name: '阿北' }];
    // 成员档案头照抄 apps/GroupChat.tsx buildMemberBlock，下面那条测试核对它还在源码里。
    const profile = (m: { id: string; name: string }) => `<<< 角色档案 START: ${m.name} (ID: ${m.id}) >>>\n${m.name} 的设定`;
    const history = { text: '（见下方独立消息历史）', attachedImages: [], attachedImagesNote: '' };

    it('成员档案头的写法还在群聊请求管线里', () => {
        const src = readFileSync(new URL('../../../utils/groupChat/requestPipeline.ts', import.meta.url), 'utf8');
        expect(src).toContain('<<< 角色档案 START: ${member.name} (ID: ${member.id}) >>>');
    });

    it('导演模式：演示回复能被真实解析器解析成成员发言', () => {
        const prompt = `${members.map(profile).join('\n')}\n\n${buildDirectorInstruction(history, '无')}`;
        const content = demoContent([{ role: 'system', content: prompt }, { role: 'user', content: '请按以上规则继续本轮群聊。' }]);
        const actions = parseDirectorActions(content, members);
        expect(actions.length).toBeGreaterThan(0);
        expect(actions.every(a => members.some(m => m.id === a.charId))).toBe(true);
        expect(content).not.toMatch(TEST_WORDS);
    });

    it('轮询模式的编排：演示回复能被真实解析器解析，成员草稿照常发出、不算编排失败', () => {
        const system = buildOrchestratorSystemPrompt({ groupName: '群', userName: '小明', members: [{ letter: 'A', name: '小夏', charId: 'char-a1' }], npcs: [], emojiContextStr: '无' });
        const content = demoContent([{ role: 'system', content: system }, { role: 'user', content: '请按以上规则编排这一轮。' }]);
        const parsed = parseOrchestration(content);
        expect(parsed).not.toBeNull();
        const draft = { charId: 'char-a1', name: '小夏', letter: 'A', kind: 'say' as const, lines: ['你好呀'] };
        expect(assembleTimeline([draft], parsed!, []).timeline.map(line => line.content)).toEqual(['你好呀']);
    });

    it('轮流发言：纯文本回复就是这位成员的发言，不会被当成潜水', () => {
        const prompt = `${profile(members[0])}\n\n${buildRoundRobinInstruction(members[0].name, history, '无')}`;
        const content = demoContent([{ role: 'system', content: prompt }, { role: 'user', content: '请按以上规则继续本轮群聊。' }]);
        expect(stripSkipMarker(content, members[0].name)).toMatchObject({ skipped: false });
    });
});

describe('小屋进门', () => {
    const MARK = '### [Room Initialization - Batch Generation]';

    it('标记还在 RoomApp.tsx 的进门提示词里', () => {
        expect(readFileSync(new URL('../../../apps/RoomApp.tsx', import.meta.url), 'utf8')).toContain(MARK);
    });

    it('回一份 App 能解析的进门 JSON，不再掉进降级', () => {
        const prompt = `### [Environment Context - Critical]\n${MARK}\n房间里有以下物品：\n[{"id":"bed","name":"床","context":""}]`;
        const result = extractJson(demoContent([{ role: 'system', content: '你是小明。' }, { role: 'user', content: prompt }]));
        expect(result.welcomeMessage).toContain('演示模式');
        expect(result.items).toEqual({});
        // 这两项会往聊天里写系统记录，演示不带
        expect(result).not.toHaveProperty('todoList');
        expect(result).not.toHaveProperty('notebookEntry');
        expect(JSON.stringify(result)).not.toMatch(TEST_WORDS);
    });
});
