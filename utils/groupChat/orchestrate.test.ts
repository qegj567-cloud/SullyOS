import { describe, expect, it } from 'vitest';
import type { CharacterProfile, Message, UserProfile } from '../../types';
import { createOutputLimitError, outputLimitIncompleteMessage, outputLimitShortMessage } from '../outputLimit';
import { buildGroupHistoryBlock } from './prompts';
import { assembleGroupRequestMessages, buildGroupVolatileTail } from './requestPipeline';
import {
    GroupConfigError,
    applyCallbackOps,
    assembleOrchestratorMessages,
    assembleTimeline,
    buildCallbackPrompt,
    buildOrchestratorSystemPrompt,
    buildOrchestratorTail,
    describeOrchestratorMemberState,
    draftLetter,
    fallbackTimeline,
    parseCallbackOps,
    parseMemberDraft,
    parseOrchestration,
    buildCallbackView,
    createMemberStatusBoard,
    mapCallbackOps,
    roundFailureTone,
    describeRoundError,
    joinRoundNotices,
    splitDraftLines,
    timelineToActions,
    type MemberDraft,
    type TimelineLine,
} from './orchestrate';

const say = (charId: string, name: string, letter: string, lines: string[], extra: Partial<MemberDraft> = {}): MemberDraft =>
    ({ charId, name, letter, kind: 'say', lines, ...extra });
const A = say('a', '阿一', 'A', ['A的第一句', 'A的第二句'], { psyche: '心里话' });
const B = say('b', '小白', 'B', ['B的话']);
const C: MemberDraft = { charId: 'c', name: '老三', letter: 'C', kind: 'wait', lines: [], waitReason: '被质问了不敢先说' };
const npcs = [{ id: 'npc_x', name: '阿杰' }];
const texts = (timeline: TimelineLine[]) => timeline.map(line => `${line.charId}:${line.content}`);

describe('草稿', () => {
    it('字母代号唯一', () => {
        expect([0, 1, 25, 26].map(draftLetter)).toEqual(['A', 'B', 'Z', 'M27']);
    });

    it('按行拆成气泡单位；跨行的翻译、语音加字幕、悄悄话、HTML 整块留着，单独一行的引用并到下一行', () => {
        const content = [
            '第一句',
            '[[QUOTE: 晚饭]]',
            '回你一句',
            '<翻译><原文>Hi</原文>',
            '<译文>嗨</译文></翻译>',
            '<语音>Hey</语音>',
            '<字幕>嘿</字幕>',
            '[[PRIVATE: 偷偷说',
            '第二行]]',
            '[html]<div>',
            '</div>[/html]',
            '[[SEND_EMOJI: 开心]]',
        ].join('\n');
        expect(splitDraftLines(content)).toEqual([
            '第一句',
            '[[QUOTE: 晚饭]]\n回你一句',
            '<翻译><原文>Hi</原文>\n<译文>嗨</译文></翻译>',
            '<语音>Hey</语音>\n<字幕>嘿</字幕>',
            '[[PRIVATE: 偷偷说\n第二行]]',
            '[html]<div>\n</div>[/html]',
            '[[SEND_EMOJI: 开心]]',
        ]);
    });

    it('[[WAIT: 理由]] 算等待，理由只留给编排，同条的正文不进发言', () => {
        const draft = parseMemberDraft({ charId: 'c', name: '老三', letter: 'C' }, { skipped: false, content: '[[WAIT: 先看看他们怎么说]]\n其实我想说' , psyche: '慌' });
        expect(draft).toMatchObject({ kind: 'wait', waitReason: '先看看他们怎么说', lines: [], psyche: '慌' });
        expect(fallbackTimeline([draft])).toEqual([]);
        expect(JSON.stringify(timelineToActions(assembleTimeline([draft], { timeline: [{ ref: 'C1' }], callbacks: [] }, []).timeline, [draft]))).not.toContain('先看看');
        expect(parseMemberDraft({ charId: 'c', name: '老三', letter: 'C' }, { skipped: false, content: '[[WAIT]]' })).toMatchObject({ kind: 'wait', lines: [] });
    });

    it('[[SKIP]] 和空正文都算没参与', () => {
        expect(parseMemberDraft({ charId: 'b', name: '小白', letter: 'B' }, { skipped: true, content: '' }).kind).toBe('skip');
        expect(parseMemberDraft({ charId: 'b', name: '小白', letter: 'B' }, { skipped: false, content: '   ' }).kind).toBe('skip');
    });
});

describe('编排解析与校验', () => {
    it('容忍代码围栏和前后废话；也认裸数组；认不出返回 null', () => {
        expect(parseOrchestration('好的：\n```json\n{"timeline":[{"ref":"A1"}],"callbacks":[{"member":"C","reason":"该你了"}]}\n```')).toEqual({
            timeline: [{ ref: 'A1' }], callbacks: [{ member: 'C', reason: '该你了' }],
        });
        expect(parseOrchestration('[{"ref":"B1"}]')).toEqual({ timeline: [{ ref: 'B1' }], callbacks: [] });
        expect(parseOrchestration('完全不是 JSON')).toBeNull();
    });

    it('未知编号、重复编号丢掉；给成员写的内容丢掉；群友的话只认在场群友', () => {
        const { timeline } = assembleTimeline([A, B], {
            timeline: [
                { ref: 'B1' }, { ref: 'Z9' }, { ref: 'b1' },
                { charId: 'a', content: '编排替阿一编的话' },
                { npc: 'npc_x', content: '哈哈哈' }, { npc: '阿杰', content: '按名字也认' }, { npc: 'npc_gone', content: '不在群里' },
                { ref: 'A1' }, { ref: 'A2' },
            ],
            callbacks: [],
        }, npcs);
        expect(texts(timeline)).toEqual(['b:B的话', 'npc_x:哈哈哈', 'npc_x:按名字也认', 'a:A的第一句', 'a:A的第二句']);
        expect(JSON.stringify(timeline)).not.toContain('编排替阿一编的话');
    });

    it('成员自己的几条被排乱时按草稿顺序放回原位置；漏掉的按成员和草稿顺序补在末尾', () => {
        const { timeline } = assembleTimeline([A, B, say('d', '小丁', 'D', ['D1话', 'D2话'])], {
            timeline: [{ ref: 'A2' }, { npc: 'npc_x', content: '插一句' }, { ref: 'A1' }, { ref: 'D2' }],
            callbacks: [],
        }, npcs);
        expect(texts(timeline)).toEqual(['a:A的第一句', 'npc_x:插一句', 'a:A的第二句', 'd:D1话', 'b:B的话', 'd:D2话']);
    });

    it('点名只认本群成员（字母、ID 或名字），同一人只点一次，按给出的顺序', () => {
        const { callbacks } = assembleTimeline([A, B, C], {
            timeline: [],
            callbacks: [{ member: 'C', reason: '该你了' }, { charId: 'a', reason: '' }, { member: 'c', reason: '重复' }, { name: '小白' }, { member: 'npc_x' }, 'garbage'],
        }, npcs);
        expect(callbacks).toEqual([{ charId: 'c', reason: '该你了' }, { charId: 'a', reason: '' }, { charId: 'b', reason: '' }]);
    });

    it('全员等待或没参与、编排什么都没排时，时间线为空', () => {
        const skip: MemberDraft = { charId: 'b', name: '小白', letter: 'B', kind: 'skip', lines: [] };
        expect(assembleTimeline([C, skip], { timeline: [], callbacks: [] }, npcs)).toEqual({ timeline: [], callbacks: [] });
    });

    it('退回路径：成员按顺序发各自的草稿，等待的当沉默，没有群友', () => {
        expect(texts(fallbackTimeline([A, C, B]))).toEqual(['a:A的第一句', 'a:A的第二句', 'b:B的话']);
    });
});

describe('编排提示词', () => {
    const system = buildOrchestratorSystemPrompt({
        groupName: '水群', userName: '小明', npcs: [{ id: 'npc_x', name: '阿杰', persona: '夜猫子' }], emojiContextStr: '无',
        members: [{ letter: 'A', name: '阿一', charId: 'a', hint: '刑警' }],
    });

    it('稳定段写明不许轮流、不许改成员的话、点名看作息', () => {
        expect(system).toContain('严禁排成 A、B、C、A、B、C');
        expect(system).toContain('你绝不能替成员写话、改成员的话');
        expect(system).toContain('作息和当地时间');
        expect(system).toContain('阿杰（ID: npc_x）：夜猫子');
        expect(system).not.toMatch(/\d{2}:\d{2}/);
    });

    it('尾段带成员此刻状态、编号草稿、等待理由和没参与；关了时间感知的不写时间', () => {
        const states = [
            describeOrchestratorMemberState({ letter: 'A', name: '阿一', localTime: new Date(2026, 11, 18, 23, 5), schedule: { activity: '加班', location: '警局' } }),
            describeOrchestratorMemberState({ letter: 'C', name: '老三' }),
        ];
        expect(states[0]).toBe('- A 阿一：当地时间 星期五 23:05；日程：加班（警局）');
        expect(states[1]).not.toContain('当地时间');
        const tail = buildOrchestratorTail({ groupGap: '', memberStates: states, drafts: [A, C, { charId: 'b', name: '小白', letter: 'B', kind: 'skip', lines: [] }] });
        expect(tail).toContain('A1: A的第一句');
        expect(tail).toContain('A2: A的第二句');
        expect(tail).toContain('被质问了不敢先说');
        expect(tail).toContain('B 小白：【没参与】');
        const messages = assembleOrchestratorMessages({ systemPrompt: system, history: [{ role: 'user', content: '小明: 在吗' }], tail, rerollPrompt: '旧稿' });
        expect(messages.map(m => m.role)).toEqual(['system', 'user', 'system', 'user', 'user']);
        expect(messages[0].content).toBe(system);
    });
});

describe('点名', () => {
    const timeline: TimelineLine[] = [
        { speaker: 'member', charId: 'b', content: 'B的话', ref: 'B1' },
        { speaker: 'member', charId: 'a', content: 'A的第一句', ref: 'A1' },
        { speaker: 'npc', charId: 'npc_x', content: '哈哈' },
        { speaker: 'member', charId: 'a', content: 'A的第二句', ref: 'A2' },
    ];
    const nameOf = (id: string) => ({ a: '阿一', b: '小白', npc_x: '阿杰' } as Record<string, string>)[id];

    it('待发时间线带序号和说话人，本人的标出来', () => {
        expect(buildCallbackView(timeline, 'a', nameOf).text).toBe('1. 小白: B的话\n2. 阿一（你）: A的第一句\n3. 阿杰: 哈哈\n4. 阿一（你）: A的第二句');
        expect(buildCallbackPrompt({ memberName: '阿一', reason: '被问到了', timelineText: 'x' })).toContain('别把你的一句话挪到别人对它的回复后面');
    });

    it('插在中间、改、删、挪自己的话；多行内容归到同一个操作', () => {
        const ops = parseCallbackOps('[[INSERT 1]] 接小白\n第二个气泡\n[[EDIT 2]] 改过的第一句\n[[DELETE 4]]\n[[MOVE 2 3]]', timeline.length);
        expect(ops).toEqual([
            { op: 'insert', after: 1, content: '接小白\n第二个气泡' },
            { op: 'edit', index: 2, content: '改过的第一句' },
            { op: 'delete', index: 4 },
            { op: 'move', index: 2, after: 3 },
        ]);
        expect(texts(applyCallbackOps(timeline, 'a', ops as any))).toEqual(['b:B的话', 'a:接小白\n第二个气泡', 'npc_x:哈哈', 'a:改过的第一句']);
    });

    it('插在最前面用 0；中文操作名也认', () => {
        const ops = parseCallbackOps('[[插入 0]] 先说一句', timeline.length);
        expect(texts(applyCallbackOps(timeline, 'a', ops as any))[0]).toBe('a:先说一句');
    });

    it('别人的话不能改、删、挪；越界序号忽略', () => {
        const ops = parseCallbackOps('[[EDIT 1]] 改小白\n[[DELETE 3]]\n[[MOVE 1 4]]\n[[INSERT 99]] 越界', timeline.length);
        expect(applyCallbackOps(timeline, 'a', ops as any)).toEqual(timeline);
    });

    it('[[SKIP]]、空回复、只有乱码标记都保持原样', () => {
        expect(parseCallbackOps('[[SKIP]]', 4)).toBe('skip');
        expect(parseCallbackOps('', 4)).toBe('skip');
        expect(parseCallbackOps('[[MOVE 2]]', 4)).toBe('skip');
        expect(parseCallbackOps('[[WAIT: 还是不说了]]', 4)).toBe('skip');
    });

    it('没写操作标记、只写了话的补在末尾；像在复述带序号时间线的不收', () => {
        expect(parseCallbackOps('好吧是我的错', 4)).toEqual([{ op: 'insert', after: 4, content: '好吧是我的错' }]);
        expect(parseCallbackOps('1. 小白: B的话\n2. 阿一: 我', 4)).toBe('skip');
    });
});

describe('播放', () => {
    it('心象挂在成员第一条上；截断标记挂在最后一条上；一条都没剩就不要心象', () => {
        const timeline: TimelineLine[] = [
            { speaker: 'member', charId: 'b', content: 'B的话' },
            { speaker: 'member', charId: 'a', content: '第一' },
            { speaker: 'member', charId: 'a', content: '第二' },
        ];
        expect(timelineToActions(timeline, [A, B, say('z', '没剩', 'Z', [], { psyche: '丢掉' })], new Set(['a']))).toEqual([
            { charId: 'b', content: 'B的话' },
            { charId: 'a', content: '第一', psyche: '心里话' },
            { charId: 'a', content: '第二', truncated: true },
        ]);
    });
});

describe('失败口吻', () => {
    it('网络、超时、服务端出错说得轻；没配 API、鉴权、输出上限照实说', () => {
        expect(roundFailureTone(new TypeError('Failed to fetch'))).toBe('soft');
        expect(roundFailureTone(new Error('API Error 503: busy'))).toBe('soft');
        expect(roundFailureTone(new Error('API Error 408: timeout'))).toBe('soft');
        expect(roundFailureTone(new GroupConfigError('请配置该角色或设置中的 API'))).toBe('explicit');
        expect(roundFailureTone(new Error('API Error 401: bad key'))).toBe('explicit');
        expect(roundFailureTone(createOutputLimitError({}))).toBe('explicit');
    });
});

describe('同一位成员草稿与点名的稳定段', () => {
    it('点名请求沿用草稿那份系统提示和尾段，前缀逐字相同，只在末尾多一条点名说明', () => {
        const user = { name: '小明', bio: '' } as UserProfile;
        const member = { id: 'a', name: '阿一', systemPrompt: '你是阿一。' } as CharacterProfile;
        const history = buildGroupHistoryBlock([{ id: 1, charId: '', role: 'user', type: 'text', content: '在吗', timestamp: 1 } as Message], [member], [], user.name, 3);
        const base = { members: [member], user, systemPrompt: '【系统：群聊模拟器配置】稳定段', history, volatileTail: buildGroupVolatileTail('', ['#### 「阿一」此刻']) };
        const draft = assembleGroupRequestMessages(base);
        const callback = assembleGroupRequestMessages({ ...base, followUp: '【本轮补充 · 被点名】' });
        expect(callback.slice(0, draft.length)).toEqual(draft);
        expect(callback.at(-1)).toEqual({ role: 'user', content: '【本轮补充 · 被点名】' });
    });
});

describe('审查回归', () => {
    const nameOf = (id: string) => ({ a: '阿一', b: '小白', npc_x: '阿杰' } as Record<string, string>)[id];

    it('心象挂在第一条会落群气泡的话上：第一条是红包命令或悄悄话时往后找', () => {
        const draft = parseMemberDraft({ charId: 'a', name: '阿一', letter: 'A' }, { skipped: false, content: '[[GRAB_PACKET]]\n谢谢老板', psyche: '心里话' });
        const actions = timelineToActions(fallbackTimeline([draft]), [draft]);
        expect(actions).toEqual([{ charId: 'a', content: '[[GRAB_PACKET]]' }, { charId: 'a', content: '谢谢老板', psyche: '心里话' }]);
        const mixed = parseMemberDraft({ charId: 'a', name: '阿一', letter: 'A' }, { skipped: false, content: '[[PRIVATE: 偷偷说]]\n你好', psyche: '想' });
        expect(timelineToActions(fallbackTimeline([mixed]), [mixed])).toEqual([
            { charId: 'a', content: '[[PRIVATE: 偷偷说]]' }, { charId: 'a', content: '你好', psyche: '想' },
        ]);
    });

    it('截断标记挂在最后一条文字气泡上：最后一条只是表情或红包时往前找', () => {
        const timeline: TimelineLine[] = [
            { speaker: 'member', charId: 'a', content: '写到一半' },
            { speaker: 'member', charId: 'a', content: '[[SEND_EMOJI: 开心]]' },
            { speaker: 'member', charId: 'a', content: '[[GRAB_PACKET]]' },
        ];
        expect(timelineToActions(timeline, [say('a', '阿一', 'A', [])], new Set(['a']))[0]).toEqual({ charId: 'a', content: '写到一半', truncated: true });
    });

    it('只有悄悄话的几条不编号、不给编排看，放在本人第一条群发言之前；在群里没说话就放最后', () => {
        const draft = parseMemberDraft({ charId: 'a', name: '阿一', letter: 'A' }, { skipped: false, content: '晚安\n[[PRIVATE: 其实\n我想你]]\n明天见好的' });
        expect(draft.lines).toEqual(['晚安', '明天见好的']);
        expect(draft.privateLines).toEqual(['[[PRIVATE: 其实\n我想你]]']);
        const tail = buildOrchestratorTail({ groupGap: '', memberStates: [], drafts: [draft] });
        expect(tail).not.toContain('我想你');
        expect(tail).toContain('A2: 明天见好的');
        const only = parseMemberDraft({ charId: 'c', name: '老三', letter: 'C' }, { skipped: false, content: '[[PRIVATE: 只跟你说]]' });
        expect(only).toMatchObject({ kind: 'skip', lines: [], privateLines: ['[[PRIVATE: 只跟你说]]'] });
        const actions = timelineToActions([{ speaker: 'member', charId: 'b', content: 'B的话' }, ...fallbackTimeline([draft])], [B, draft, only]);
        expect(actions.map(a => a.content)).toEqual(['B的话', '[[PRIVATE: 其实\n我想你]]', '晚安', '明天见好的', '[[PRIVATE: 只跟你说]]']);
    });

    it('混在一条里的悄悄话，编排和别的被点名成员都看不到；本人看得到', () => {
        const mixedA = say('a', '阿一', 'A', ['好的[[PRIVATE: 别告诉他们]]']);
        expect(buildOrchestratorTail({ groupGap: '', memberStates: [], drafts: [mixedA] })).not.toContain('别告诉他们');
        const timeline: TimelineLine[] = [
            { speaker: 'member', charId: 'a', content: '好的[[PRIVATE: 别告诉他们]]' },
            { speaker: 'member', charId: 'a', content: '[[PRIVATE: 只有悄悄话]]' },
            { speaker: 'member', charId: 'b', content: 'B的话' },
        ];
        const forB = buildCallbackView(timeline, 'b', nameOf);
        expect(forB.text).toBe('1. 阿一: 好的\n2. 小白（你）: B的话');
        expect(forB.indexMap).toEqual([0, 2]);
        expect(buildCallbackView(timeline, 'a', nameOf).text).toContain('只有悄悄话');
        // 看到的序号对回真实位置：插在看到的第 1 条后 = 真实第 1 条后；插在看到的最后 = 整条最后
        const mapped = mapCallbackOps([{ op: 'insert', after: 1, content: 'x' }, { op: 'insert', after: 2, content: 'y' }, { op: 'edit', index: 2, content: 'z' }, { op: 'delete', index: 9 }], forB.indexMap, timeline.length);
        expect(mapped).toEqual([{ op: 'insert', after: 1, content: 'x' }, { op: 'insert', after: 3, content: 'y' }, { op: 'edit', index: 3, content: 'z' }, { op: 'delete', index: -1 }]);
        expect(texts(applyCallbackOps(timeline, 'b', mapped))).toEqual([
            'a:好的[[PRIVATE: 别告诉他们]]', 'b:x', 'a:[[PRIVATE: 只有悄悄话]]', 'b:z', 'b:y',
        ]);
    });

    it('多段字幕、繁体翻譯、单独的原文/译文对都整块留着', () => {
        expect(splitDraftLines('<语音>Hey</语音>\n<字幕>第一段\n\n第二段</字幕>\n下一句')).toEqual(['<语音>Hey</语音>\n<字幕>第一段\n\n第二段</字幕>', '下一句']);
        expect(splitDraftLines('<翻譯>\n<原文>Hi</原文>\n<译文>你好</译文>\n</翻譯>')).toEqual(['<翻譯>\n<原文>Hi</原文>\n<译文>你好</译文>\n</翻譯>']);
        expect(splitDraftLines('<原文>Hi</原文>\n<译文>你好</译文>\n再见')).toEqual(['<原文>Hi</原文>\n<译文>你好</译文>', '再见']);
        expect(splitDraftLines('<原文>Hi\nthere</原文>\n<譯文>嗨</譯文>')).toEqual(['<原文>Hi\nthere</原文>\n<譯文>嗨</譯文>']);
    });

    it('以「数字.」开头的正常回复照收，只有两行以上像复述时间线时才不收', () => {
        expect(parseCallbackOps('1.5倍速看完了', 3)).toEqual([{ op: 'insert', after: 3, content: '1.5倍速看完了' }]);
        expect(parseCallbackOps('1. 首先\n2. 其次', 3)).toEqual([{ op: 'insert', after: 3, content: '1. 首先\n2. 其次' }]);
        expect(parseCallbackOps('1. 小白: B的话\n2. 阿一（你）: 我', 3)).toBe('skip');
    });

    it('几位成员同时调 MCP：结束时只清自己那条状态', () => {
        const shown: string[] = [];
        const set = createMemberStatusBoard(text => shown.push(text));
        set('阿一', '正在调用 MCP');
        set('小白', '正在调用 MCP');
        set('阿一', '');
        expect(shown.at(-1)).toBe('小白：正在调用 MCP');
        set('小白', '');
        expect(shown.at(-1)).toBe('');
    });
});

describe('一轮的提示文案', () => {
    it('编排被截断说截断，不说「没写出回复」；没写出正文才说没写出', () => {
        // 编排解析不出来、结束原因是达到上限时抛的就是这种
        const truncated = createOutputLimitError({ message: outputLimitIncompleteMessage() });
        expect(describeRoundError(truncated)).toBe(outputLimitIncompleteMessage());
        expect(describeRoundError(createOutputLimitError())).toBe(outputLimitShortMessage());
        expect(describeRoundError(createOutputLimitError({ fixed: true }))).toBe(outputLimitShortMessage(true));
        expect(describeRoundError(new Error('API Error 401: bad key'))).toContain('API 请求失败');
        expect(describeRoundError(new Error('API Error 401: bad key'))).not.toContain('bad key');
    });

    it('几段接成一条时不出现「。；」', () => {
        const orchestration = joinRoundNotices([`群聊编排失败：${outputLimitIncompleteMessage()}`, '这一轮按各自想说的直接发出']);
        expect(orchestration).not.toContain('。；');
        expect(orchestration.endsWith('；这一轮按各自想说的直接发出')).toBe(true);
        expect(joinRoundNotices(['', `小李：${outputLimitShortMessage()}`, orchestration])).not.toContain('。；');
        expect(joinRoundNotices(['', ''])).toBe('');
    });
});
