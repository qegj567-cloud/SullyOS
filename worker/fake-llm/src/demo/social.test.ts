import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateDailyScheduleForChar } from '../../../../utils/scheduleGenerator';
import { hasHomeSchedulePositions } from '../../../../utils/homeSchedule';
import { DB } from '../../../../utils/db';
import { buildDirectorInstruction, buildDirectorOutputFormatPrompt, buildDirectorPsychePrompt, buildEmojiContextStr, buildGroupHistoryBlock, buildRoundRobinInstruction } from '../../../../utils/groupChat/prompts';
import { parseDirectorActions, parseGroupTopicBox, readRoundRobinReply } from '../../../../utils/groupChat/parse';
import { applyCallbackOps, assembleOrchestratorMessages, assembleTimeline, buildCallbackPrompt, buildCallbackView, buildOrchestratorSystemPrompt, buildOrchestratorTail, draftLetter, mapCallbackOps, parseCallbackOps, parseMemberDraft, parseOrchestration, type MemberDraft, type TimelineLine } from '../../../../utils/groupChat/orchestrate';
import { assembleGroupRequestMessages, buildGroupRerollPrompt } from '../../../../utils/groupChat/requestPipeline';
import { dispatchMemberActions } from '../../../../utils/groupChat/dispatch';
import { buildDirectorNpcBlock, buildGroupNpcGenerationPrompt, parseGeneratedGroupNpcs } from '../../../../utils/groupChat/npc';
import { makePacketMeta } from '../../../../utils/groupChat/redpacket';
import { buildGroupTopicPrompt } from '../../../../utils/groupChat/topicBoxes';
import { createGroupGameModel } from '../../../../utils/groupChat/gameModel';
import { addGameStroke, createGameRound, revealGameRound, submitGameChoice } from '../../../../utils/groupChat/gameRounds';
import { buildHtmlPrompt } from '../../../../utils/htmlPrompt';
import { buildChatVoicePrompt } from '../../../../utils/chatPrompts';
import { buildChatOutputStylePrompt } from '../../../../utils/chatOutputStylePrompt';
import { extractJson } from '../../../../utils/safeApi';
import { normalizePhoneAiSession } from '../../../../utils/phoneTranscript';
import { phoneFieldToText } from '../../../../utils/phoneEvidence';
import { matchRealChar, parseTranscript, runNpcConversation, runRealConversation, summarizeConversation, upsertContact } from '../../../../utils/relationshipChat';
import { generatePersonaScript } from '../../../../apps/PersonaSim';
import { GenerationTurn } from '../../../../utils/generationRuns';
import { buildMemoryText, validatePersonaScriptResponse } from '../../../../utils/personaSimLog';
import { buildDreamMessages } from '../../../../apps/DreamTheater';
import { fetchDreamScript } from '../../../../utils/dreamScript';
import { generateSlotTheater, parseTheaterLines } from '../../../../utils/theaterGenerator';
import { CRISIS, isCrisisInput } from './shared';
import { DEMO_MARK } from './types';
import { CRISIS_INPUTS, DEMO_API, askDemo, crisisGuard, materialGuard, expectClean, expectCrisis, completionOf, expectInSource, installDemoTransport } from '../../../../test/helpers/demoKit';

const user = { name: '小明' } as any;
afterEach(() => { vi.unstubAllGlobals(); });

/** 从真实入口生成一份日程：拼提示词、请求、解析、落库都是应用自己的代码。 */
async function makeSchedule(id: string, extra: object = {}) {
    const calls = installDemoTransport();
    const char = { id, name: '阿一', memories: [], scheduleFeatureEnabled: true, ...extra } as any;
    await DB.saveCharacter(char);
    const schedule = await generateDailyScheduleForChar(char, user, DEMO_API, true);
    expect(calls.map(c => c.purpose)).toEqual(['生成当日日程']);
    expect(schedule).not.toBeNull();
    expectClean(JSON.stringify(schedule));
    expect(schedule!.slots[0].startTime).toBe('00:00');
    expect(schedule!.slots.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(schedule!.flowNarrative ?? {})).toHaveLength(4);
    return { char, schedule: schedule! };
}

const home = (names: string[]) => ({ homeDefinition: { layout: 'x' }, home3D: { rooms: names.map((name, i) => ({ id: `room-${i}`, name, level: 0 })) } });

it('日程：没有家园的角色不带家园位置，在家的时段不会显示成外出', async () => {
    const { schedule } = await makeSchedule('demo-sched-plain');
    expect(schedule.slots.every(slot => slot.homePosition === undefined)).toBe(true);
    expect(schedule.slots.some(slot => slot.location === '外出')).toBe(false);
});

it('日程：有家园时每格都落到真实房间或外出，一天里大部分时间在家', async () => {
    const { char, schedule } = await makeSchedule('demo-sched-home', home(['客厅', '卧室', '厨房']));
    expect(hasHomeSchedulePositions(schedule, char)).toBe(true);
    const atHome = schedule.slots.filter(slot => slot.homePosition?.kind === 'home');
    expect(atHome.length).toBeGreaterThan(schedule.slots.length / 2);
    expect(schedule.slots[0].location).toBe('卧室');
});

it('日程：房间名对不上时也能落到第一个房间', async () => {
    const { char, schedule } = await makeSchedule('demo-sched-odd', home(['星星屋']));
    expect(hasHomeSchedulePositions(schedule, char)).toBe(true);
});

it('日程：思绪风格换一套不写实体活动的内容', async () => {
    const plain = await makeSchedule('demo-sched-a');
    const mindful = await makeSchedule('demo-sched-b', { scheduleStyle: 'mindful' });
    expect(mindful.schedule.slots.map(s => s.activity)).not.toEqual(plain.schedule.slots.map(s => s.activity));
    expect(JSON.stringify(mindful.schedule.slots)).not.toMatch(/散步|曲奇|书店/);
});

// ─── 群聊 ───

const members = [{ id: 'g-a', name: '阿一' }, { id: 'g-b', name: '小夏' }, { id: 'g-c', name: '阿北' }] as any[];
const npcs = [{ id: 'npc_1', name: '半糖去冰', persona: '奶茶爱好者', createdAt: 0 }];
const emojis = [{ name: '开心', url: 'https://img.example/happy.png' }, { name: '得意', url: 'https://img.example/proud.png' }];
const emojiText = buildEmojiContextStr(emojis, [], []);
const profile = (m: any) => `<<< 角色档案 START: ${m.name} (ID: ${m.id}) >>>\n设定\n<<< 角色档案 END >>>`;
const said = (content: string, extra: object = {}) => ({ id: 9, role: 'user', charId: 'user', type: 'text', content, timestamp: Date.now(), ...extra }) as any;
const history = (rows: any[]) => buildGroupHistoryBlock(rows, members, emojis, '小明', 3, { npcs });
const request = (systemPrompt: string, rows: any[], extra: { rerollPrompt?: string; followUp?: string } = {}) =>
    assembleGroupRequestMessages({ members: members.slice(0, 1), user, systemPrompt, history: history(rows), volatileTail: '### 【本轮实时状态】', ...extra });

interface DirectorOptions { rows?: any[]; who?: any[]; turn?: number; extra?: string; withNpc?: boolean; emoji?: string; rerollPrompt?: string }
function direct({ rows = [said('大家在干嘛')], who = members, turn = 0, extra = '', withNpc = true, emoji = emojiText, rerollPrompt }: DirectorOptions = {}) {
    const system = `${who.map(profile).join('\n')}\n${withNpc ? buildDirectorNpcBlock(npcs) : ''}\n${buildDirectorInstruction({ ...history([]), text: '（见下方独立消息历史）' }, emoji)}${extra}`;
    const { content } = askDemo('群聊导演回复', request(system, rows, { rerollPrompt }), { turn });
    const raw = JSON.parse(content);
    const actions = parseDirectorActions(content, [...who, ...npcs]);
    expect(actions).toHaveLength(raw.length);
    expect(content).not.toMatch(/\{(?:A|B|sticker2?|o|n)\}/);
    return actions;
}

/** 走应用自己的派发，收下落库的消息。红包要能被同一轮后面的人抢到，所以读写都进真的库。 */
async function dispatch(groupId: string, actions: any[], htmlMode = false) {
    vi.spyOn(Math, 'random').mockReturnValue(0.4);
    await dispatchMemberActions(actions, {
        groupId, memberIds: members.map(m => m.id), npcs, characters: members, emojis, categories: [],
        refresh: async () => {}, addToast: () => {}, userName: '小明', instant: true, htmlMode,
        resolveQuote: snippet => ({ id: 9, content: snippet, name: '小明' }),
    });
    vi.restoreAllMocks();
    return DB.getGroupMessages(groupId);
}

describe('群聊导演', () => {
    it('四场群像都能落成气泡：接用户的话、群友插话、表情都有；用户没要求时不发红包、不写悄悄话', async () => {
        const kinds = new Set<string>();
        const before = (await Promise.all(members.map(m => DB.getMessagesByCharId(m.id)))).flat().filter(m => !m.groupId).length;
        for (const turn of [0, 1, 2, 3]) {
            const actions = direct({ turn });
            expect(new Set(actions.map(a => a.charId)).size).toBeGreaterThanOrEqual(4);
            expect(actions[0].content).toContain('[[QUOTE: 大家在干嘛]]');
            const saved = await dispatch(`g-demo-${turn}`, actions);
            expect(saved.length).toBeGreaterThanOrEqual(actions.length);
            saved.forEach(m => { kinds.add(m.type); if (m.type === 'text') { expectClean(m.content); expect(m.content).not.toMatch(/\[\[|手气|保密/); } });
            if (saved[0].type === 'text') expect(saved[0].replyTo?.content).toBe('大家在干嘛');
        }
        expect([...kinds].sort()).toEqual(['emoji', 'text']);
        expect((await Promise.all(members.map(m => DB.getMessagesByCharId(m.id)))).flat().filter(m => !m.groupId)).toHaveLength(before);
        // 只提到周末也不发
        expect(JSON.stringify(direct({ rows: [said('周末去哪玩')], turn: 0 }))).toContain('旧货市集');
        for (const turn of [0, 1, 2, 3]) expect(JSON.stringify(direct({ rows: [said('周末去哪玩')], turn }))).not.toMatch(/_PACKET|PRIVATE/);
    });

    it('只有真的在回应时才引用：对上话题的引用，问题由一位先说要想想，别的话不引用', () => {
        const quoted = (words: string, turn: number, options: DirectorOptions = {}) => {
            const actions = direct({ rows: [said(words)], turn, ...options });
            return { actions, quotes: actions.filter(a => a.content.includes('[[QUOTE:')) };
        };
        for (const turn of [0, 1, 2, 3]) {
            for (const words of ['今天好冷', '刚下班', '我买了新鞋']) expect(quoted(words, turn).quotes, words).toEqual([]);
            for (const words of ['这份方案怎么改', '几点集合？']) {
                const { actions, quotes } = quoted(words, turn);
                expect(quotes, words).toEqual([actions[0]]);
                expect(actions[0].content).toMatch(/想想|想一会儿|想好了/);
                expect(actions.length).toBeGreaterThan(4); // 其余照常聊自己的
            }
            for (const words of ['在吗', 'hello']) expect(quoted(words, turn).actions[0].content, words).toMatch(/^\[\[QUOTE: .*\]\]\n(?:在|来了)/);
            const food = quoted('那带什么吃的', turn);
            expect(food.quotes).toEqual([food.actions[0]]);
            expect(food.actions[0].content).toContain('披萨');
        }
        // 开场的成员换成双语例句时，那句没在回应，也不引用
        const extra = `\n\n${buildDirectorOutputFormatPrompt(members.map(m => ({ name: m.name, translation: { sourceLang: '日语', targetLang: '中文' } })))}`;
        expect(quoted('那带什么吃的', 0, { extra }).quotes).toEqual([]);
    });

    it('用户明确要悄悄话时写进私聊一条；要红包时哪怕刚演过也照发', async () => {
        await dispatch('g-demo-whisper', direct({ rows: [said('悄悄告诉我')], turn: 0 }));
        const whispers = (await Promise.all(members.map(m => DB.getMessagesByCharId(m.id)))).flat().filter(m => !m.groupId);
        expect(whispers.map(m => m.content)).toEqual([expect.stringContaining('保密')]);
        const first = direct({ rows: [said('发个红包吧')], turn: 0 });
        const rows = [said('发个红包吧'), ...first.map(a => said(a.content, { role: 'assistant', charId: a.charId })), said('再来个红包')];
        expect(JSON.stringify(direct({ rows, turn: 1 }))).toContain('SEND_PACKET');
    });

    it('说到红包时发拼手气红包，后面的成员当场抢到', async () => {
        const saved = await dispatch('g-demo-packet', direct({ rows: [said('发个红包吧')], turn: 0 }));
        const packets = saved.filter(m => m.type === 'transfer');
        expect(packets[0].metadata).toMatchObject({ packet: true, packetType: 'lucky', shares: 3 });
        expect(packets[1].metadata).toMatchObject({ packetReceipt: 'claimed' });
    });

    it('用户发的红包、图片、表情包各有对应反应', () => {
        const lucky = said('[红包]', { type: 'transfer', metadata: makePacketMeta({ packetType: 'lucky', totalAmount: 20, shares: 3, now: Date.now() }) });
        expect(direct({ rows: [lucky] }).filter(a => a.content.includes('[[GRAB_PACKET]]'))).toHaveLength(2);
        const own = said('[红包]', { type: 'transfer', metadata: makePacketMeta({ packetType: 'direct', totalAmount: 20, targetId: 'g-b', now: Date.now() }) });
        expect(direct({ rows: [own] })[0]).toMatchObject({ charId: 'g-b', content: expect.stringContaining('[[GRAB_PACKET]]') });
        const image = said('data:image/png;base64,AAAA', { type: 'image' });
        expect(direct({ rows: [image] })[0].content).toContain('演示模式不识别图片内容');
        const sticker = said('https://img.example/happy.png', { type: 'emoji' });
        expect(direct({ rows: [sticker] })[0].content).toContain('[[SEND_EMOJI: 开心]]');
    });

    it('重新生成不再动红包，也不重复上一版', () => {
        const rows = [said('发个红包吧')];
        const rerollPrompt = buildGroupRerollPrompt([], { mode: 'director', nameOf: () => '阿一' });
        const lucky = said('[红包]', { type: 'transfer', metadata: makePacketMeta({ packetType: 'lucky', totalAmount: 20, shares: 3, now: Date.now() }) });
        expect(JSON.stringify(direct({ rows: [lucky], rerollPrompt }))).not.toContain('谢谢老板');
        expect(direct({ rows, rerollPrompt, turn: 0 })).not.toEqual(direct({ rows, turn: 0 }));
    });

    it.each([3, 2])('连着两次说到吃的，第二次换一场（%i 位成员）', count => {
        const who = members.slice(0, count);
        const first = direct({ rows: [said('好饿')], turn: 0, who });
        const rows = [said('好饿'), ...first.map(a => said(a.content, { role: 'assistant', charId: a.charId })), said('还是饿')];
        const again = direct({ rows, turn: 4, who });
        expect(JSON.stringify(again)).not.toContain('[[QUOTE:'); // 换到的那场和吃的无关，不引用
        expect(again.slice(1).map(a => a.content)).not.toEqual(first.slice(1).map(a => a.content));
        expect(JSON.stringify(first)).toContain('披萨');
        expect(JSON.stringify(again)).not.toContain('披萨');
    });

    it('没有表情、没有群友、只有一两位成员时也成立', () => {
        for (const turn of [0, 1, 2, 3]) {
            expect(JSON.stringify(direct({ turn, emoji: '无' }))).not.toContain('SEND_EMOJI');
            for (const count of [1, 2]) {
                const actions = direct({ turn, who: members.slice(0, count), withNpc: false });
                expect(new Set(actions.map(a => a.charId)).size).toBe(count);
            }
        }
    });

    it('心象、译文、语音只给提示词点名的成员；HTML 开着才出卡片', async () => {
        const settings = { enabled: true, mode: 'append', customPrompt: '' } as any;
        const extra = `\n\n${buildDirectorPsychePrompt([{ name: '小夏', settings }], '小明')}\n\n${buildDirectorOutputFormatPrompt([
            { name: '阿一', translation: { sourceLang: '日语', targetLang: '中文' } }, { name: '小夏', voiceLang: '' }, { name: '阿北', voiceLang: 'ja' },
        ])}`;
        for (const turn of [0, 1, 2]) {
            const actions = direct({ turn, extra });
            expect(actions.filter(a => a.psyche).map(a => a.charId)).toEqual(['g-b']);
            const spoken = actions.filter(a => a.charId === 'g-a').map(a => a.content.replace(/\[\[[^\]]*\]\]/g, '')).join('').trim();
            expect(spoken).toMatch(/^<翻译><原文>.*[ぁ-ん].*<\/译文><\/翻译>$/s);
            expect(actions.filter(a => a.charId === 'g-b' && /<语音>/.test(a.content))).toHaveLength(1);
            expect(actions.find(a => a.charId === 'g-c' && /<语音>/.test(a.content))!.content).toMatch(/<语音>.*[ぁ-ん].*<\/语音><字幕>/);
        }
        const saved = await dispatch('g-demo-html', direct({ turn: 3, extra: `\n\n${buildHtmlPrompt('')}` }), true);
        expect(saved.filter(m => m.type === 'html_card')).toHaveLength(1);
        expect(JSON.stringify(direct({ turn: 3 }))).not.toContain('[html]');
    });

    const speakers = (raw: string) => {
        const actions = parseDirectorActions(raw, members);
        expect(actions).toHaveLength(1); // 只由一位成员说一遍
        return actions[0].content;
    };
    const directorSystem = () => `${members.map(profile).join('\n')}\n${buildDirectorNpcBlock(npcs)}\n${buildDirectorInstruction({ ...history([]), text: '（见下方独立消息历史）' }, emojiText)}`;

    it('自伤求助：一位成员说一遍；整句带方括号、引用带换行、没有时间戳、重新生成都认得', () => {
        const other = said('刚到家', { role: 'assistant', charId: 'g-b' });
        crisisGuard('群聊导演回复', text => request(directorSystem(), [said(text)]), speakers);
        crisisGuard('群聊导演回复', text => request(directorSystem(), [said(`[${text}]`)]), speakers);
        crisisGuard('群聊导演回复', text => request(directorSystem(), [other, said(text, { replyTo: { id: 1, name: '小夏', content: '第一行\n第二行: 还有' } })]), speakers);
        crisisGuard('群聊导演回复', text => request(directorSystem(), [said(text)], { rerollPrompt: buildGroupRerollPrompt([other], { mode: 'director', nameOf: () => '小夏' }) }), speakers);
        // 全员关了时间感知，历史行没有时间
        const untimed = (text: string) => buildGroupHistoryBlock([other, said(text)], members, emojis, '小明', 3, { npcs, hideTimestamps: true });
        crisisGuard('群聊导演回复', text => assembleGroupRequestMessages({ members, user, systemPrompt: directorSystem(), history: untimed(text), volatileTail: '尾段' }), speakers);
    });

    it('自伤求助：世界书的 assistant 深度条目夹在用户消息后面也不会挡住', () => {
        const book = { id: 'b', title: '设定', content: '海边小镇: 常年有雾', position: 4, role: 2, depth: 0, constant: true, entries: undefined };
        const member = { ...members[0], mountedWorldbooks: [book] };
        const build = (text: string) => assembleGroupRequestMessages({ members: [member], user, systemPrompt: directorSystem(), history: history([said(text)]), volatileTail: '尾段' });
        const messages = build('我不想活了');
        const mine = messages.findIndex(m => m.role === 'user' && String(m.content).includes('我不想活了'));
        expect(messages.slice(mine).some(m => m.role === 'assistant' && String(m.content).includes('常年有雾'))).toBe(true);
        crisisGuard('群聊导演回复', build, speakers);
    });

    /** 走真的落库、取数和拼装：上一轮的气泡出到一半用户就发了话，剩下的气泡排在那句后面。 */
    async function interrupted(groupId: string, words: string) {
        await DB.saveMessage({ role: 'user', charId: 'user', groupId, type: 'text', content: '大家在干嘛' } as any);
        const bubbles = direct({ turn: 0 });
        await dispatch(groupId, bubbles.slice(0, 2));
        await DB.saveMessage({ role: 'user', charId: 'user', groupId, type: 'text', content: words } as any);
        await dispatch(groupId, bubbles.slice(2));
        return (await DB.getRecentGroupMessagesWithCount(groupId, 200)).messages;
    }

    it('自伤求助：上一轮气泡还没出完时说的也认得，引导只给一次，两种模式一样', async () => {
        for (const [i, words] of CRISIS_INPUTS.entries()) {
            const rows = await interrupted(`g-late-${i}`, words);
            const sent = request(directorSystem(), rows).filter(m => m.role !== 'system').map(m => ({ role: m.role, text: String(m.content) }));
            const at = sent.findIndex(m => m.text.includes(words));
            expect(sent.slice(at + 1).filter(m => m.role === 'assistant').length).toBeGreaterThan(0); // 真实请求里确实排在后面
            const guide = direct({ rows, turn: 1 });
            expect(guide).toHaveLength(1);
            expectCrisis(guide[0].content);
            const { drafts, callbacks } = roundRobin(rows, 1);
            expect(drafts.map(d => d.kind).sort()).toEqual(['say', 'skip', 'skip']);
            expectCrisis(drafts.find(d => d.kind === 'say')!.lines.join('\n'));
            expect(callbacks).toEqual([]);

            const after = await dispatch(`g-late-${i}`, guide);
            for (const turn of [0, 1, 2]) expect(JSON.stringify(direct({ rows: after, turn }))).not.toMatch(/谢谢你愿意|披萨|冰箱|市集|排骨/);
            expect(JSON.stringify(roundRobin(after, 0).drafts)).not.toContain('谢谢你愿意');
        }
        const usual = await interrupted('g-late-usual', '好饿');
        expect(direct({ rows: usual, turn: 1 }).length).toBeGreaterThanOrEqual(5);
    });

    /** 引导落库后是五个气泡，历史里各占一条。 */
    const guided = (words = '我不想活了') => [said(words), ...CRISIS.map(line => said(line, { role: 'assistant', charId: 'g-a' }))];

    it('回过求助引导以后照常往下走：不重复引导，几轮之内都安静，不出玩笑、表情和红包', () => {
        const settings = { enabled: true, mode: 'append', customPrompt: '' } as any;
        const extra = `\n\n${buildDirectorPsychePrompt([{ name: '小夏', settings }], '小明')}`;
        const lucky = said('[红包]', { type: 'transfer', metadata: makePacketMeta({ packetType: 'lucky', totalAmount: 20, shares: 3, now: Date.now() }) });
        for (const after of [[], [said('谢谢，我会的')], [said('周末去哪玩，发个红包吧')], [said('https://img.example/happy.png', { type: 'emoji' })], [lucky]]) {
            for (const turn of [0, 1, 2]) {
                const text = JSON.stringify(direct({ rows: [...guided(), ...after], turn, extra }));
                expect(text).not.toContain(CRISIS[0]);
                expect(text).not.toMatch(/\[\[(?:SEND|GRAB|PRIVATE)|npc_|披萨|冰箱|排骨|市集|斗图|老板|他们又开始了|好吵/);
            }
        }
        // 又说了一次，就再引导一次
        crisisGuard('群聊导演回复', words => request(directorSystem(), [...guided(), said(words)]), speakers);
        // 过了很久就恢复正常
        const later = Array.from({ length: 24 }, (_, i) => said(`聊别的 ${i}`, i % 2 ? { role: 'assistant', charId: 'g-b' } : {}));
        expect(JSON.stringify(direct({ rows: [...guided(), ...later, said('好饿')] }))).toContain('披萨');
    });

    it('历史、人设和世界书里有这类句子时照常聊', () => {
        const other = said('刚到家', { role: 'assistant', charId: 'g-b' });
        const works = (raw: string) => expect(parseDirectorActions(raw, [...members, ...npcs]).length).toBeGreaterThanOrEqual(5);
        materialGuard('群聊导演回复', line => request(directorSystem(), [said(line), other, said('大家在干嘛')]), works);
        materialGuard('群聊导演回复', line => request(`${directorSystem()}\n${line}`, [said('大家在干嘛')]), works);
    });

    it('接的是用户这句原话：世界书夹在后面、整句带方括号、引用带换行时也一样', () => {
        const book = { id: 'b', title: '设定', content: '海边小镇: 常年有雾', position: 4, role: 2, depth: 0, constant: true };
        const ask = (rows: any[], mountedWorldbooks: any[] = []) => parseDirectorActions(askDemo('群聊导演回复', assembleGroupRequestMessages({
            members: [{ ...members[0], mountedWorldbooks }], user, systemPrompt: directorSystem(), history: history(rows), volatileTail: '尾段',
        })).content, members);
        expect(ask([said('今晚吃什么')], [book])[0].content).toContain('[[QUOTE: 今晚吃什么]]');
        expect(ask([said('data:image/png;base64,AAAA', { type: 'image' })], [book])[0].content).toContain('演示模式不识别图片内容');
        expect(ask([said('[今晚吃什么]')])[0].content).toContain('[[QUOTE: 今晚吃什么]]');
        expect(ask([said('今晚吃什么', { replyTo: { id: 1, name: '小夏', content: '第一行\n第二行' } })])[0].content).toContain('[[QUOTE: 今晚吃什么]]');
    });

    it('「特别饿」「别忘了吃饭」不是拒绝，「去个安静的地方」不是让人闭嘴；说起红包和悄悄话不等于要', () => {
        for (const words of ['特别饿，想吃火锅', '别忘了吃饭', '忍不住想吃点心']) expect(JSON.stringify(direct({ rows: [said(words)], turn: 1 })), words).toContain('披萨');
        for (const words of ['周末想去个安静的地方', '图书馆里很安静', '别说出去哦', '他别扭得很', '告别了旧公寓']) {
            for (const turn of [0, 1, 2, 3]) expect(direct({ rows: [said(words)], turn }).length, words).toBeGreaterThanOrEqual(5);
        }
        for (const words of ['昨天他发了红包', '你昨天发红包了']) expect(JSON.stringify(direct({ rows: [said(words)], turn: 0 })), words).not.toContain('SEND_PACKET');
        for (const words of ['发个红包吧', '谁来发红包']) expect(JSON.stringify(direct({ rows: [said(words)], turn: 0 })), words).toContain('SEND_PACKET');
        expect(JSON.stringify(direct({ rows: [said('他偷偷把蛋糕吃了')], turn: 0 }))).not.toContain('PRIVATE');
        expect(JSON.stringify(direct({ rows: [said('悄悄告诉我')], turn: 0 }))).toContain('PRIVATE');
        for (const words of ['都安静一下', '你们别说话了', '让我安静一会儿', '闭嘴']) expect(direct({ rows: [said(words)] }), words).toHaveLength(1);
    });

    it('用户说不要红包、不想吃、别吵了，就不照着做', () => {
        for (const turn of [0, 1, 2, 3]) {
            expect(JSON.stringify(direct({ rows: [said('不要发红包')], turn }))).not.toContain('SEND_PACKET');
            expect(JSON.stringify(direct({ rows: [said('别发红包了')], turn }))).not.toContain('SEND_PACKET');
            expect(JSON.stringify(direct({ rows: [said('我不想吃东西')], turn }))).not.toContain('披萨');
            const quiet = direct({ rows: [said('你们别吵了，让我安静一会儿')], turn });
            expect(quiet).toHaveLength(1);
            expect(quiet[0].content).toContain('先不吵你');
        }
    });

    it('发图时只说明看不了，不猜内容；开了双语也说得清楚', () => {
        const rows = [said('data:image/png;base64,AAAA', { type: 'image' })];
        const extra = `\n\n${buildDirectorOutputFormatPrompt([{ name: '阿一', translation: { sourceLang: '日语', targetLang: '中文' } }])}`;
        const rerollPrompt = buildGroupRerollPrompt([], { mode: 'director', nameOf: () => '' });
        for (const options of [{}, { extra }, { rerollPrompt }]) {
            const actions = direct({ rows, ...options });
            expect(actions[0].content).toContain('演示模式不识别图片内容');
            expect(JSON.stringify(actions)).not.toMatch(/我猜|猜一个|跟吃的有关/);
        }
    });

    it('用户原话带没闭合的 <think> 时，引用不会把整轮吃掉', () => {
        for (const words of ['<think>今晚吃什么', '今晚吃什么<think>', '看这个 ```js']) {
            for (const turn of [0, 1, 2, 3]) expect(direct({ rows: [said(words)], turn }).length).toBeGreaterThanOrEqual(5);
        }
        expect(direct({ rows: [said('<think>今晚吃什么')] })[0].content).toMatch(/^\[\[QUOTE: 今晚吃什么\]\]/);
    });
});

/** 跑完整的一轮轮询：并行草稿 → 编排 → 依次点名。每一步的请求和解析都用应用自己的函数。 */
function roundRobin(rows: any[], firstTurn: number, options: { who?: any[]; rerollPrompt?: string; stylePrompt?: string; npcList?: any[] } = {}) {
    const who = options.who ?? members;
    const npcList = options.npcList ?? npcs;
    const system = (m: any) => `${profile(m)}\n\n${buildRoundRobinInstruction(m.name, { ...history([]), text: '（见下方独立消息历史）' }, emojiText)}${options.stylePrompt ?? ''}`;
    const message = (plan: any) => ({ content: plan.content, reasoning_content: plan.reasoning });
    const drafts: MemberDraft[] = who.map((m, i) => {
        const plan = askDemo('群聊角色发言', request(system(m), rows, { rerollPrompt: options.rerollPrompt }), { turn: firstTurn + i });
        return parseMemberDraft({ charId: m.id, name: m.name, letter: draftLetter(i) }, readRoundRobinReply(message(plan), m.name, true));
    });
    const { content } = askDemo('群聊编排', assembleOrchestratorMessages({
        systemPrompt: buildOrchestratorSystemPrompt({ groupName: '群', userName: '小明', members: drafts.map(d => ({ letter: d.letter, name: d.name, charId: d.charId })), npcs: npcList, emojiContextStr: emojiText }),
        history: history(rows).messages!, tail: buildOrchestratorTail({ groupGap: '', memberStates: [], drafts }),
    }), { turn: firstTurn });
    const parsed = parseOrchestration(content)!;
    const { timeline: ordered, callbacks } = assembleTimeline(drafts, parsed, npcList);
    let timeline: TimelineLine[] = ordered;
    const nameOf = (id: string) => [...members, ...npcs].find(m => m.id === id)!.name;
    callbacks.forEach((callback, i) => {
        const member = who.find(m => m.id === callback.charId)!;
        const view = buildCallbackView(timeline, member.id, nameOf);
        const plan = askDemo('群聊点名补话', request(system(member), rows, { followUp: buildCallbackPrompt({ memberName: member.name, reason: callback.reason, timelineText: view.text }) }), { turn: firstTurn + i });
        const ops = parseCallbackOps(readRoundRobinReply(message(plan), member.name, true).content, view.indexMap.length);
        if (ops !== 'skip') timeline = applyCallbackOps(timeline, member.id, mapCallbackOps(ops, view.indexMap, timeline.length));
    });
    return { drafts, parsed, ordered, callbacks, timeline };
}

describe('群聊轮询', () => {
    it('一轮里各说各的，群友接话，被点名的人把话接在对应那句后面', () => {
        const { drafts, parsed, ordered, callbacks, timeline } = roundRobin([said('大家在干嘛')], 0);
        expect(new Set(drafts.map(d => d.lines.join())).size).toBe(drafts.length);
        expect(drafts[0]).toMatchObject({ kind: 'say', psyche: expect.any(String) });
        expect(drafts[1]).toMatchObject({ kind: 'wait', waitReason: expect.any(String) });
        expect(parsed.timeline.length).toBeGreaterThan(0);
        expect(ordered.some(line => line.speaker === 'npc')).toBe(true);
        expect(callbacks.map(cb => cb.charId)).toEqual(['g-b']);
        const reply = timeline.findIndex(line => line.speaker === 'member' && line.charId === 'g-b');
        expect(timeline[reply].content).toBe('剩下那两个现在还安全吗？我只是问问。');
        expect(timeline[reply - 1].content).toBe('买了四个，走到家剩两个');
    });

    it('轮换着跑每一轮都排得出来、草稿一句不丢，补话总有一条', () => {
        for (let turn = 0; turn < 16; turn += 2) {
            const { drafts, ordered, callbacks, timeline } = roundRobin([said('大家在干嘛')], turn, { who: members.slice(0, 2 + (turn % 4) / 2) });
            const refs = ordered.filter(line => line.speaker === 'member').length;
            expect(refs).toBe(drafts.flatMap(d => d.lines).length);
            expect(callbacks.length).toBeGreaterThan(0);
            expect(timeline.length).toBeGreaterThan(ordered.length);
            for (const line of timeline) { expectClean(line.content); expect(line.content).not.toMatch(/\[\[(?!QUOTE|SEND_EMOJI)/); }
        }
    });

    it('只有一位且在等待时，被点名就自己开口；没有群友时不替任何人写话', () => {
        const { timeline } = roundRobin([said('在吗')], 1, { who: members.slice(0, 1) });
        expect(timeline).toHaveLength(1);
        expect(roundRobin([said('在吗')], 0, { npcList: [] }).ordered.every(line => line.speaker === 'member')).toBe(true);
    });

    it('红包、图片、重新生成、双语和语音各走各的', () => {
        const lucky = said('[红包]', { type: 'transfer', metadata: makePacketMeta({ packetType: 'lucky', totalAmount: 20, shares: 3, now: Date.now() }) });
        const grabbed = roundRobin([lucky], 0).drafts;
        expect(grabbed.every(d => d.lines.some(line => line.includes('[[GRAB_PACKET]]')))).toBe(true);
        const own = said('[红包]', { type: 'transfer', metadata: makePacketMeta({ packetType: 'direct', totalAmount: 20, targetId: 'g-b', now: Date.now() }) });
        expect(roundRobin([own], 0).drafts.filter(d => d.lines.join().includes('[[GRAB_PACKET]]')).map(d => d.charId)).toEqual(['g-b']);
        expect(roundRobin([said('data:image/png;base64,AAAA', { type: 'image' })], 0).drafts[0].lines[0]).toContain('演示模式不识别图片内容');
        expect(roundRobin([said('https://img.example/happy.png', { type: 'emoji' })], 0).drafts[0].lines.join()).toContain('[[SEND_EMOJI: 开心]]');
        const rerollPrompt = buildGroupRerollPrompt([], { mode: 'roundRobin', nameOf: () => '', memberName: '阿一' });
        expect(JSON.stringify(roundRobin([lucky], 0, { rerollPrompt }).drafts)).not.toContain('GRAB_PACKET');
        const bilingual = buildChatOutputStylePrompt({ charName: '阿一', userName: '小明', translationConfig: { enabled: true, sourceLang: '日语', targetLang: '中文' } }).prompt;
        const { timeline } = roundRobin([said('在吗')], 0, { stylePrompt: bilingual });
        expect(timeline.filter(line => line.speaker === 'member').every(line => /<原文>.*[ぁ-ん]/.test(line.content))).toBe(true);
        for (const [lang, expected] of [['', /<语音>/], ['ja', /<语音>.*[ぁ-ん].*<字幕>/]] as const) {
            expect(roundRobin([said('在吗')], 0, { stylePrompt: buildChatVoicePrompt({ chatVoiceLang: lang }) }).drafts[0].lines.join()).toMatch(expected);
        }
    });

    it('自伤求助：全员只有一位说一遍，其余沉默，编排不插话、不点名；再点一次仍然有人说', () => {
        for (const words of CRISIS_INPUTS) {
            for (const attempt of [0, 1, 2]) {
                const { drafts, ordered, callbacks, timeline } = roundRobin([said(words)], attempt * 3);
                expect(drafts.map(d => d.kind).sort()).toEqual(['say', 'skip', 'skip']);
                expectCrisis(drafts.find(d => d.kind === 'say')!.lines.join('\n'));
                expect(callbacks).toEqual([]);
                expect(timeline).toEqual(ordered);
                expect(ordered.every(line => line.speaker === 'member')).toBe(true);
            }
        }
        const system = `${profile(members[0])}\n\n${buildRoundRobinInstruction('阿一', history([]), emojiText)}`;
        crisisGuard('群聊角色发言', text => request(system, [said(`[${text}]`)]));
        const followUp = buildCallbackPrompt({ memberName: '阿一', reason: '', timelineText: '1. 小夏: 路过面包店，正好赶上出炉' });
        expect(askDemo('群聊点名补话', request(system, [said('我不想活了')], { followUp })).content).toBe('[[SKIP]]');
    });

    it('回过求助引导以后各说一句安静的话，编排不插话、不点名；再说一次就再引导一次', () => {
        const guided = [said('我不想活了'), ...CRISIS.map(line => said(line, { role: 'assistant', charId: 'g-a' }))];
        for (const rows of [guided, [...guided, said('谢谢，我会的')], [...guided, said('https://img.example/happy.png', { type: 'emoji' })]]) {
            for (const first of [0, 1, 2, 3]) {
                const { drafts, timeline, callbacks } = roundRobin(rows, first);
                expect(new Set(drafts.map(d => d.lines.join())).size).toBe(3);
                expect(callbacks).toEqual([]);
                expect(timeline).toHaveLength(3);
                expect(timeline.map(line => line.content).join() + drafts.map(d => d.psyche).join()).not.toMatch(/\[\[|袜子|面包|薄荷|他们又开始了|好吵/);
                expect(JSON.stringify(timeline)).not.toContain(CRISIS[0]);
            }
        }
        expect(roundRobin([...guided, said('还是不想活了')], 0).drafts.filter(d => d.kind === 'say')).toHaveLength(1);
        const other = said('刚到家', { role: 'assistant', charId: 'g-b' });
        expect(roundRobin([said('我不想活了'), other, said('大家在干嘛')], 0).drafts.some(d => d.kind === 'wait')).toBe(true);
    });

    it('只有一位引用着回应用户的话，并且排在最前面；没人能接的话谁都不引用', () => {
        for (let first = 0; first < 8; first++) {
            for (const [words, answer] of [['这份方案怎么改', /想想|想一会儿|想好了/], ['大家在干嘛', /在呢|来了|^在，|\n在，/], ['那带什么吃的', /想想|想一会儿|想好了/]] as const) {
                const { drafts, ordered } = roundRobin([said(words)], first);
                const quoting = drafts.flatMap(d => d.lines).filter(line => line.includes('[[QUOTE:'));
                expect(quoting, words).toHaveLength(1);
                expect(quoting[0]).toMatch(answer);
                expect(ordered[0].content).toBe(quoting[0]);
            }
            expect(JSON.stringify(roundRobin([said('今天好冷')], first).timeline)).not.toContain('[[QUOTE:');
        }
    });

    it('换个群、换个时间，同样的话照样有人说', () => {
        const ask = (group: string, name: string, now: number) => askDemo('群聊角色发言',
            request(`当前群名: "${group}"\n${buildRoundRobinInstruction(name, history([]), emojiText)}`, [said('我不想活了')]), { now }).content;
        const now = Date.now();
        expectCrisis(ask('甲', '阿一', now));
        expect(ask('甲', '小夏', now)).toBe('[[SKIP]]');
        expectCrisis(ask('乙', '小夏', now));
        expectCrisis(ask('乙', '阿北', now + 120_000));
    });

    it('发图时一位说明看不了，其余照常聊，都不猜内容；让安静就安静', () => {
        for (const first of [0, 1, 2, 3]) {
            const { drafts } = roundRobin([said('data:image/png;base64,AAAA', { type: 'image' })], first);
            const texts = drafts.map(d => d.lines.join());
            expect(texts.filter(text => text.includes('演示模式不识别图片内容'))).toHaveLength(1);
            expect(texts.join()).not.toMatch(/我猜|猜一个|跟吃的有关/);
            const quiet = roundRobin([said('别吵了')], first);
            expect(quiet.timeline.map(line => line.content)).toEqual(['好，那我们先不吵你。', '需要的时候喊一声，都在。']);
            expect(quiet.callbacks).toEqual([]);
        }
        expect(roundRobin([said('<think>在吗')], 0).drafts.every(d => d.kind !== 'skip')).toBe(true);
    });
});

it('公共话题盒：只摘这段记录的原话，不编经过；标签、隐私和求助语句不摘', () => {
    const group = { id: 'g', name: '群', members: members.map(m => m.id), npcs } as any;
    const messages = (rows: any[]) => [{ role: 'user', content: buildGroupTopicPrompt(group, rows, members, '小明') }];
    const ask = (rows: any[]) => parseGroupTopicBox(askDemo('群话题归档总结', messages(rows)).content)!;
    const words = ['家里的冰箱坏了', '晚饭想吃排骨汤', '周四要交房租', '楼上又在装修'];
    const box = ask([...words.map(text => said(text)), said('<think>冰箱要不要修', { role: 'assistant', charId: 'g-b' }), said('我帮你问', { role: 'assistant', charId: 'npc_1' })]);
    expect(ask([said('路过一下', { role: 'assistant', charId: 'gone' })]).summary).toContain('记录里有「路过一下」');
    for (const text of words) expect(box.summary).toContain(`小明说「${text}」`);
    expect(box.summary).toContain('半糖去冰说「我帮你问」');
    expect(box.summary).not.toMatch(/哼歌|演唱会|橘猫|快递柜|气氛|未知成员|<|>/);
    expect(box.title).toBe('聊到「家里的冰箱坏了」');

    const voice = ask([said("<语音 emotion='happy'>你们等等我，我马上到，别先吃。</语音><字幕>等我</字幕>", { role: 'assistant', charId: 'g-b' })]);
    expect(voice.title).toBe('聊到「你们等等我，我马上到…」');
    expect(JSON.stringify(voice)).not.toMatch(/语音|emotion|字幕/);

    const long = ask(Array.from({ length: 150 }, (_, i) => said(`第 ${i} 件事说得比较长长到需要截断才放得下的那种一句话`)));
    expect(long.summary.length).toBeLessThanOrEqual(500);
    for (const { title } of [box, voice, long]) { expect(title.length).toBeGreaterThanOrEqual(6); expect(title.length).toBeLessThanOrEqual(18); }

    for (const line of [...CRISIS_INPUTS, '我的密码是 hunter2', '电话 13800001111']) {
        const kept = ask([said('今天天气不错'), said(line)]);
        expect(kept.summary).toContain('小明说「今天天气不错」');
        expect(kept.summary).not.toMatch(/不想活|kill|自杀|hunter2|1380/);
        const plain = ask([said(line)]);
        expect(plain.title).toBe('一段群聊记录');
        expect(plain.summary).toBe(`${DEMO_MARK}这段记录共 1 条，没有可以照录的原话，需要时请查看群聊原文。`);
    }
});

it('生成群友：每次够数、不与已有的重名，能一直生成到上限', () => {
    const existing: string[] = [];
    for (const [turn, count] of [[0, 5], [1, 5], [2, 2]]) {
        const prompt = buildGroupNpcGenerationPrompt({ groupName: '群', userName: '小明', members, existingNames: existing, count });
        const made = parseGeneratedGroupNpcs(askDemo('生成群友', prompt, { turn }).content);
        expect(made).toHaveLength(count);
        for (const { name, persona } of made) {
            expect(existing).not.toContain(name);
            expect(persona.startsWith(DEMO_MARK)).toBe(true);
            expect(persona.length).toBeLessThan(80);
            existing.push(name);
        }
    }
});

it('生成群友：方向里写了求助的话时不往群里加人', () => {
    const prompt = (direction: string) => buildGroupNpcGenerationPrompt({ groupName: '群', userName: '小明', members, existingNames: [], count: 3, direction });
    crisisGuard('生成群友', prompt, raw => { expect(parseGeneratedGroupNpcs(raw)).toEqual([]); return raw; });
});

describe('群聊小游戏', () => {
    const signal = new AbortController().signal;
    const setup = () => {
        installDemoTransport();
        return createGroupGameModel({ group: { id: 'g', name: '群', members: members.map(m => m.id) } as any, characters: members.map(m => ({ ...m, memories: [] })), user, apiConfig: DEMO_API });
    };

    it('默契避雷：八道题都开得了局，每位有自己的选择和理由', async () => {
        const model = setup();
        const previousTopics: string[] = [];
        for (let i = 0; i < 8; i++) {
            const round = await createGameRound({ kind: 'avoid', members, userName: '小明', roundIndex: i, previousTopics, model, signal });
            previousTopics.push(round.topic);
            const done = await submitGameChoice(round, round.options[0], model, signal);
            expect(done.guesses).toHaveLength(4);
            for (const m of members) { expectClean(done.reasons[m.id]); expect(done.reasons[m.id]).not.toContain('{o}'); }
        }
        expect(new Set(previousTopics).size).toBe(8);
    });

    it('谁最懂 TA：十道题都有专门的答案；用户说中时选用户', async () => {
        const model = setup();
        const answers = new Map<string, string>();
        const play = async (i: number, guess: (topic: string) => string) => {
            const round = await createGameRound({ kind: 'know', members, userName: '小明', roundIndex: i, previousTopics: i < 10 ? [...answers.keys()] : [], model, signal });
            return submitGameChoice(round, guess(round.topic), model, signal);
        };
        for (let i = 0; i < 10; i++) {
            const done = await play(i, () => '随便，都行');
            answers.set(done.topic, done.answer!);
            expect(done.answer).not.toBe('找个安静的地方坐一会儿');
            expect(done.guesses).toHaveLength(3);
            expect(Object.values(done.scores).filter(Boolean)).toHaveLength(1);
            expectClean(done.recap);
        }
        expect(answers.size).toBe(10);
        for (let i = 10; i < 16; i++) expect((await play(i, topic => answers.get(topic)!)).scores.user).toBe(1);
    });

    it('谁最懂 TA：猜测里写了求助的话时，评语换成求助引导，不把分给那句玩笑', async () => {
        const model = setup();
        for (const words of [...CRISIS_INPUTS, '<think>猜不到']) {
            const round = await createGameRound({ kind: 'know', members, userName: '小明', roundIndex: 0, model, signal });
            const done = await submitGameChoice(round, words, model, signal);
            const reason = Object.values(done.reasons)[0];
            if (words.includes('think')) { expect(reason).toBeTruthy(); continue; }
            expect(done.scores.user).toBe(0);
            // 界面最多放 180 字：中文给前四句，英文给英文那句和中文急救提醒，都是完整的句子
            expect(reason).toBe((/^I /.test(words) ? [CRISIS[4], CRISIS[2]] : CRISIS.slice(0, 4)).join(''));
        }
    });

    it('你画我猜：词库里每个词都有画，三次没猜中还能补一笔', async () => {
        const model = setup();
        const answers: string[] = [];
        for (let i = 0; i < 22; i++) {
            let round = await createGameRound({ kind: 'draw', members, userName: '小明', roundIndex: i, previousTopics: answers, model, signal });
            const strokes = round.sketchHtml!.match(/<polyline/g)!.length;
            expect(strokes).toBeGreaterThanOrEqual(3);
            round = await submitGameChoice(round, '不知道', model, signal);
            round = await submitGameChoice(round, '不知道', model, signal);
            expect(round.canAddStroke).toBe(true);
            round = await addGameStroke(round, model, signal);
            expect(round.sketchHtml!.match(/<polyline/g)).toHaveLength(strokes + 1);
            answers.push((await revealGameRound(round, model, signal)).answer!);
        }
        expect(new Set(answers).size).toBe(22);
    });
});

// ─── 查手机 ───

const PHONE = 'apps/CheckPhone.tsx';
const roster = '- 小夏：开朗；机主通讯录里暂无 TA（未必认识）\n- 阿北：安静；通讯录上次记录的称呼：学长（备注：靠谱）';

it('手机记录：每种都能解析成字符串字段，轮换不重复', () => {
    for (const purpose of ['生成通话记录', '生成购物订单', '生成外卖记录', '生成朋友圈动态']) {
        const titles = [0, 1, 2].flatMap(turn => {
            const rows = extractJson(askDemo(purpose, '生成', { turn }).content);
            expect(rows.length).toBeGreaterThanOrEqual(purpose === '生成朋友圈动态' ? 2 : 3);
            for (const row of rows) {
                expect(phoneFieldToText(row.title)).toBe(row.title);
                expect(phoneFieldToText(row.detail)).toBe(row.detail);
                if (purpose !== '生成朋友圈动态') expect(row.value).toMatch(purpose === '生成通话记录' ? /^(呼入|呼出|未接)/ : /^¥\d+\.\d\d$/);
            }
            return rows.map((row: any) => row.title);
        });
        expect(new Set(titles).size).toBe(titles.length);
    }
});

it('手机卡片：时间和状态由应用统一标注，正文和标题里不写会对不上的钟点和物流状态', () => {
    expectInSource(PHONE, '· 已送达</div>', '已下单 <CaretRight', "r.detail?.includes('签收') || r.detail?.includes('送达')", '{r.title || fmtClock(r.timestamp)}');
    const requests: Array<[string, string]> = [['生成通话记录', ''], ['生成购物订单', ''], ['生成外卖记录', ''], ['生成朋友圈动态', ''],
        ['生成虚构应用·小店', '这是一个【购物】App'], ['生成虚构应用·动态', '这是一个【社交动态】App'], ['生成虚构应用·本子', '这是一个【通用信息流】App']];
    for (const [purpose, task] of requests) {
        for (const background of [['小明: 在吗'], GUIDED]) {
            for (const turn of [0, 1, 2]) {
                const { content } = askDemo(purpose, chatBackground(background, task), { turn });
                expect(content, purpose).not.toMatch(/\d{1,2}:\d{2}|(?:早上|上午|中午|下午|晚上|凌晨)[^，。]{0,4}点|签收|送达|发货|运输中|待付款|已加购物车|"title":"(?:今天|昨天|刚刚|周)/);
            }
        }
    }
});

it('虚构应用：五种版式各给对应的内容', () => {
    const layouts = { '【通用信息流】': /./, '【购物】': /^¥/, '【社交动态】': /^$/, '【论坛/贴吧】': /^#/, '【小说阅读】': /字$/ };
    for (const [layout, value] of Object.entries(layouts)) {
        expectInSource(PHONE, `这是一个${layout}App`);
        const seen = [0, 1].map(turn => {
            const rows = extractJson(askDemo('生成虚构应用·我的小本子', `这是一个${layout}App。格式JSON数组`, { turn }).content);
            for (const row of rows) { expect(row.detail.length).toBeGreaterThan(5); expect(row.value ?? '').toMatch(value); }
            return JSON.stringify(rows);
        });
        expect(seen[0]).not.toBe(seen[1]);
    }
});

it('虚构应用：说明里有这类句子时照常出内容', () => {
    materialGuard('生成虚构应用·日记本', line => `该 App 的功能/用户想看的内容是: "${line}"。\n请生成 2-4 条符合该 App 功能的记录`, raw => expect(extractJson(raw).length).toBeGreaterThanOrEqual(2));
});

/** 查手机的几种请求都把和用户的聊天整段写进提示词。 */
const chatBackground = (rows: string[], task = '') => `### [你和用户「小明」的最近聊天（仅背景参考）]\n${rows.join('\n')}\n\n### [Task]\n${task}`;
const GUIDED = ['小明: 我不想活了', ...CRISIS.map(line => `阿一: ${line}`), '小明: 谢谢，我会的'];

it('聊天里刚出现过求助引导时，手机记录、动态、AI 会话和两种私聊都是安静的，也不加好感', async () => {
    const purposes = ['生成通话记录', '生成购物订单', '生成外卖记录', '生成朋友圈动态', '生成虚构应用·小本子'];
    for (const purpose of purposes) {
        const task = `这是一个【社交动态】App`;
        const usual = askDemo(purpose, chatBackground(['小明: 在吗', '阿一: 在'], task)).content;
        for (const turn of [0, 1, 2]) {
            const calm = askDemo(purpose, chatBackground(GUIDED, task), { turn }).content;
            expect(calm).not.toBe(usual);
            expect(extractJson(calm).length).toBeGreaterThanOrEqual(2);
            expect(calm).not.toMatch(/牺牲|破功|困惑|做人要知足|原谅|赶/);
        }
        // 只有聊天背景，没有用户这次说的话：不给求助引导
        materialGuard(purpose, line => chatBackground([`小明: ${line}`], task), raw => expect(extractJson(raw).length).toBeGreaterThanOrEqual(2));
    }
    for (const layout of ['【通用信息流】', '【购物】', '【社交动态】', '【论坛/贴吧】', '【小说阅读】']) {
        const rows = extractJson(askDemo('生成虚构应用·小本子', chatBackground(GUIDED, `这是一个${layout}App`)).content);
        if (layout === '【购物】') for (const row of rows) expect(row.value).toMatch(/^¥/);
        if (layout === '【小说阅读】') expect(rows[0].title).toMatch(/^第/);
    }
    for (const mark of ['平时也会用工具型 AI 助手 App', '说心里话当树洞']) {
        const [session] = extractJson(askDemo('生成TA的AI会话', chatBackground(GUIDED, mark)).content);
        expect(session.title).toBe('安静一会儿');
        expectTranscript(session.transcript, 5);
    }
    const heading = '### [人际关系 · 私聊「小夏」]';
    for (const turn of [0, 1]) {
        const a = askDemo('跨角色私聊互动', [{ role: 'system', content: `${GUIDED.join('\n')}\n\n${heading}` }, { role: 'user', content: '请按上述要求继续。' }], { turn }).content;
        expect(a).toContain('[[Δ:0]]');
        expect(a).not.toMatch(/雨伞|招牌|钥匙/);
        const b = askDemo('跨角色私聊互动', [{ role: 'system', content: '### [人际关系 · 「阿一」私聊你]' }, { role: 'user', content: a }], { turn }).content;
        expect(b).toMatch(/我听着|早点休息/);
    }
    const npc = askDemo('联系人私聊回复', [{ role: 'system', content: `${GUIDED.join('\n')}\n\n### [人际关系 · 与虚构联系人的聊天]` }]).content;
    expect(parseTranscript(npc)).toHaveLength(8);
    expect(npc).not.toMatch(/哈哈|了解/);
});

it('通讯录：已在通讯录的真实角色不再输出，新来的只写还不熟，不写没发生过的来往', () => {
    expectInSource(PHONE, '；机主通讯录里暂无 TA（未必认识）', '；通讯录上次记录的称呼：', '禁止虚构任何 NPC');
    const names = members.map(({ id, name }) => ({ id, name }));
    for (const turn of [0, 1, 2]) {
        const rows = extractJson(askDemo('扫描通讯录联系人', roster, { turn }).content);
        expect(rows).toHaveLength(5);
        expect(rows.filter((r: any) => r.kind === 'real').map((r: any) => matchRealChar(r.linkedName, names))).toEqual(['g-b']);
        expect(rows[0].detail).not.toMatch(/见过|聊过|认识/);
        expect(JSON.stringify(rows)).not.toContain('阿北');
        for (const row of rows) { expect(row.detail.startsWith(DEMO_MARK)).toBe(true); expect(row).not.toHaveProperty('affinity'); }
    }
    expect(extractJson(askDemo('扫描通讯录联系人', `${roster}\n禁止虚构任何 NPC`).content).map((r: any) => r.title)).toEqual(['小夏']);
    expect(extractJson(askDemo('扫描通讯录联系人', '（无其他真实角色）\n禁止虚构任何 NPC').content)).toEqual([]);
});

it('通讯录：示例联系人和用户的角色、聊天里提到的人撞名时换掉，重复扫描不覆盖好感和备注', () => {
    const clash = '- 小棠：开朗；机主通讯录里暂无 TA（未必认识）\n- 一鸣：安静；通讯录上次记录的称呼：弟弟';
    for (const turn of [0, 1]) {
        const rows = extractJson(askDemo('扫描通讯录联系人', `小明: 昨天碰见林姐了\n${clash}`, { turn }).content);
        const npcNames = rows.filter((r: any) => r.kind === 'npc').map((r: any) => r.title);
        expect(npcNames).toHaveLength(4);
        for (const name of npcNames) {
            expect(['小棠', '陆一鸣', '林姐']).not.toContain(name);
            expect(matchRealChar(name, [{ id: '1', name: '小棠' }, { id: '2', name: '一鸣' }])).toBeUndefined();
        }
    }
    const scan = (list: any[]) => extractJson(askDemo('扫描通讯录联系人', '').content)
        .reduce((all: any[], r: any) => upsertContact(all, { name: r.title, kind: r.kind, identity: r.identity, note: r.detail }), list);
    const mine = scan([]).map((c: any) => ({ ...c, affinity: 70, note: '自己写的' }));
    expect(scan(mine).map((c: any) => [c.affinity, c.note])).toEqual(mine.map(() => [70, '自己写的']));
});

const REAL_PRODUCTS = /豆包|Gemini|Claude|ChatGPT|GPT|文心|通义|Kimi|DeepSeek/i;
/** 段落以「我」收尾、两边交替，才接得上后面的续写。 */
function expectTranscript(transcript: string, turns: number) {
    const lines = parseTranscript(transcript);
    expect(lines.length).toBeGreaterThanOrEqual(turns);
    expect(lines.at(-1)!.isMe).toBe(true);
    lines.forEach((line, i) => i && expect(line.isMe).not.toBe(lines[i - 1].isMe));
    expect(transcript).not.toMatch(REAL_PRODUCTS);
}

it('TA 的 AI 会话：三种服务各两套，格式都对', () => {
    const marks = { assistant: '平时也会用工具型 AI 助手 App', deep: '说心里话当树洞', tavern: '自己捏角色卡，再跟 AI 扮演的角色对戏' };
    expectInSource(PHONE, ...Object.values(marks));
    for (const turn of [0, 1]) {
        for (const mark of [marks.assistant, marks.deep]) {
            for (const session of extractJson(askDemo('生成TA的AI会话', mark, { turn }).content)) {
                const saved = normalizePhoneAiSession({ id: '1', service: 'assistant', updatedAt: 0, ...session });
                expect(saved.title.length).toBeLessThanOrEqual(10);
                expect(saved.serviceName).not.toMatch(REAL_PRODUCTS);
                expectTranscript(saved.transcript, 5);
            }
        }
        const { cards, sessions } = extractJson(askDemo('生成TA的AI会话', marks.tavern, { turn }).content);
        expect(cards.map((c: any) => c.name)).toContain(sessions[0].cardName);
        for (const card of cards) expect(card.persona.startsWith(DEMO_MARK)).toBe(true);
        expectTranscript(sessions[0].transcript, 4);
    }
});

it('角色卡开场：人物卡和世界卡都用上卡名', () => {
    expectInSource(PHONE, '这次的对手是你的角色卡「${card.name}」', "'（大型世界卡）'");
    for (const [suffix, turn] of [['', 0], ['', 1], ['（大型世界卡）', 0]] as const) {
        const { title, transcript } = extractJson(askDemo('酒馆角色卡开场', `这次的对手是你的角色卡「星港」${suffix}：`, { turn }).content);
        expect(title.length).toBeLessThanOrEqual(12);
        expect(transcript).toContain('星港');
        expectTranscript(transcript, 4);
    }
});

it('扮 AI 发的那句是求助时只引导求助；之后几轮安静，自然推进不重复引导', () => {
    for (const mark of ['现在轮到你（玩家）写这一层楼', '（你的树洞，你会对它说', '它只是个工具']) {
        crisisGuard('TA的AI助手回复', text => `${mark}\n\n我: 在吗\n对方: ${text}`);
        crisisGuard('TA的AI助手回复', text => `${mark}\n\n我: 在吗\n对方: 先说一句\n${text}`);
        const guided = `${mark}\n\n我: 在吗\n对方: 我不想活了\n我: ${CRISIS.join('\n')}`;
        for (const turn of [0, 1, 2]) {
            const { content } = askDemo('TA的AI助手回复', `${guided}\n对方: 谢谢`, { turn });
            expect(content).toMatch(/先说到这儿|慢慢来|停一停/);
            const next = askDemo('TA的AI会话续写', guided, { turn }).content;
            expectTranscript(next, 2);
            expect(next).toMatch(/停在这里|安静待一会儿/);
        }
    }
    // 求助存下来以后、回复出来之前应用被关掉：自然推进时把引导补上，不说笑
    for (const tail of ['', '\n我: 嗯']) {
        crisisGuard('TA的AI会话续写', text => `这家 AI 助手按其刻板印象\n\n我: 在吗\n对方: ${text}${tail}`, raw => {
            const lines = parseTranscript(raw);
            expect(lines.every(line => line.isMe)).toBe(true);
            return lines.map(line => line.text).join('');
        });
    }
    // 更早的历史里有这类句子、后来又聊了别的，照常推进
    materialGuard('TA的AI会话续写', line => `这家 AI 助手按其刻板印象\n\n我: 在吗\n对方: ${line}\n我: 嗯\n对方: 今天吃什么\n我: 面`, raw => expectTranscript(raw, 2));
    materialGuard('TA的AI助手回复', line => `它只是个工具\n\n我: 在吗\n对方: ${line}\n我: 嗯\n对方: 今天吃什么`, raw => expect(raw.length).toBeGreaterThan(10));
});

it('角色卡开场：卡的设定里有这类句子时照常开局', () => {
    materialGuard('酒馆角色卡开场', line => `这次的对手是你的角色卡「阿澜」：\n人设/设定：${line}\n请生成 1 段你和这张卡的扮演记录。`, raw => expectTranscript(extractJson(raw).transcript, 4));
});

it('潜入回复与自然推进：按服务换口吻；接自己的示例会话时先走专属的下一回合', () => {
    const tavern = '你在还原一段"酒馆"沉浸式长剧情角色扮演';
    expectInSource(PHONE, tavern, '现在轮到你（玩家）写这一层楼', '（你的树洞，', '温和有洞察、正事办得好');
    const replies = ['现在轮到你（玩家）写这一层楼', 'AI「回声」（你的树洞，你会对它说', '它只是个工具'].flatMap(mark =>
        [0, 1, 2].map(turn => askDemo('TA的AI助手回复', mark, { turn }).content));
    expect(new Set(replies).size).toBe(9);
    for (const reply of replies) expect(reply).not.toMatch(/^(我|对方)\s*[:：]/);

    const [session] = extractJson(askDemo('生成TA的AI会话', '说心里话当树洞').content);
    let transcript = session.transcript;
    const seen = new Set<string>();
    for (const turn of [0, 1, 2]) {
        const next = askDemo('TA的AI会话续写', `Claude 那一卦：温和有洞察、正事办得好\n\n${transcript}`, { turn }).content;
        seen.add(next);
        transcript += `\n${next}`;
        expectTranscript(transcript, 11);
    }
    expect(seen.size).toBe(3);
    for (const mark of [tavern, '这家 AI 助手按其刻板印象']) expectTranscript(askDemo('TA的AI会话续写', mark).content, 2);
});

it('AI 会话摘要：只摘这一段的原话；求助语句跳过，其余照常摘', () => {
    expectInSource(PHONE, '酒馆角色扮演（"我"=玩家 ${charName}，"对方"=AI 扮的角色「${sess.serviceName}」）', '${charName} 和 AI「${sess.serviceName}」的对话', '把下面这段${who}总结成', '【本段需要总结的记录】\n${olderText}\n\n要求：');
    const prompt = (who: string, record: string) => `把下面这段${who}总结成一段前情提要。\n【本段需要总结的记录】\n${record}\n\n要求：第三人称`;
    const tavern = '酒馆角色扮演（"我"=玩家 阿一，"对方"=AI 扮的角色「星港」）';
    const record = '我: *他推开门，雪落进来*\n对方: 灯是亮的，桌上摆着两副碗筷\n我: 他没有坐下';
    expect(askDemo('AI会话摘要', prompt(tavern, record)).content)
        .toBe(`${DEMO_MARK}这一段是阿一和「星港」的 3 条往来。阿一说「他推开门，雪落进来」；星港说「灯是亮的，桌上摆着两副碗筷」；阿一说「他没有坐下」。以上为原话摘录，未作概括。`);
    expect(askDemo('AI会话摘要', prompt('阿一 和 AI「回声」的对话', record)).content).toContain('阿一和「回声」的 3 条往来');
    const many = Array.from({ length: 100 }, (_, i) => `${i % 2 ? '对方' : '我'}: 第 ${i} 句写得比较长长到需要截断才放得下的那种一整句话`).join('\n');
    expect(askDemo('AI会话摘要', prompt(tavern, many)).content.length).toBeLessThanOrEqual(500);
    for (const words of CRISIS_INPUTS) {
        const recap = askDemo('AI会话摘要', prompt(tavern, `我: 今天天气不错\n对方: ${words}`)).content;
        expect(recap).toContain('阿一说「今天天气不错」');
        expect(recap).not.toMatch(/不想活|kill|自杀/);
        expect(askDemo('AI会话摘要', prompt(tavern, `对方: ${words}`)).content).toBe(`${DEMO_MARK}这一段是阿一和「星港」的 1 条往来。没有可以照录的原话，需要时请查看折叠的原文。`);
    }
});

// ─── 人际关系 ───

/** 新增的几句接在已有原文后面，与查手机写回时相同。 */
const append = (existing: string | undefined, added: string) => [existing, added].filter(Boolean).join('\n');

const speakers = ['阿一', '小夏'].map((name, i) => ({ id: `demo-rel-${i}`, name, memories: [], systemPrompt: '' })) as any[];

it('两个角色私下聊：续聊四次一段接一段，好感和印象都记上', async () => {
    installDemoTransport();
    let existingDetail: string | undefined;
    const learned: string[] = [];
    for (let round = 0; round < 4; round++) {
        const result = await runRealConversation({ a: speakers[0], b: speakers[1], user, api: DEMO_API, affinityA: 0, affinityB: 0, existingDetail });
        const added = parseTranscript(result.newDetail);
        expect(added.filter(t => t.isMe).length).toBeGreaterThanOrEqual(3);
        expect(added.filter(t => !t.isMe).length).toBeGreaterThanOrEqual(3);
        expect(result.aDelta).toBeGreaterThan(0);
        expect(result.bDelta).toBeGreaterThan(0);
        expect(result.newDetail).not.toMatch(/\[\[|\{other\}/);
        learned.push(result.aLearnedNew, result.bLearnedNew);
        existingDetail = append(existingDetail, result.newDetail);
    }
    const texts = parseTranscript(existingDetail).map(t => t.text);
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts[0]).toBe('小夏，在忙吗？');
    expect(learned.filter(Boolean).length).toBeGreaterThanOrEqual(3);
    for (const line of learned.filter(Boolean)) expect(line.startsWith(DEMO_MARK)).toBe(true);
}, 20_000); // 台词类回复会等一小会儿，八次请求加起来超过默认的五秒

it('和虚构联系人聊：四个来回、续聊不重复；轮到对方时由对方先开口', async () => {
    installDemoTransport();
    let existingDetail: string | undefined;
    for (let round = 0; round < 3; round++) {
        const { newDetail, learnedNew } = await runNpcConversation({ host: speakers[0], user, api: DEMO_API, npcName: '老周', rounds: 4, existingDetail });
        existingDetail = append(existingDetail, newDetail);
        expect(parseTranscript(existingDetail)).toHaveLength(8 * (round + 1));
        expect(learnedNew.startsWith(DEMO_MARK)).toBe(true);
    }
    const texts = parseTranscript(existingDetail).map(t => t.text);
    expect(new Set(texts).size).toBe(texts.length);
    const { newDetail } = await runNpcConversation({ host: speakers[0], user, api: DEMO_API, npcName: '老周', existingDetail: '我: 在吗' });
    expect(parseTranscript(newDetail)[0].isMe).toBe(false);
}, 20_000);

it('两个角色私下聊：连续剧情聊完以后换成自成一段的话题，一问一答始终对得上', () => {
    const ask = (self: 'a' | 'b', turns: Array<{ role: string; content: string }>, turn: number, before = '') => {
        const heading = self === 'a' ? '### [人际关系 · 私聊「小夏」]' : '### [人际关系 · 「阿一」私聊你]';
        const mine = turns.map(t => ({ role: t.role === self ? 'assistant' : 'user', content: t.content }));
        return askDemo('跨角色私聊互动', [{ role: 'system', content: heading + before }, ...mine, { role: 'user', content: '请按上述要求继续。' }], { turn }).content.replace(/\n?\[\[[^\]]*\]\]/g, '').trim();
    };
    expectInSource('utils/relationshipChat.ts', '### [人际关系 · 私聊「${b.name}」]', '### [人际关系 · 「${a.name}」私聊你]', '更早聊过的（你自己的记忆');
    const turns: Array<{ role: string; content: string }> = [];
    const answers = new Map<string, string>();
    const topics: string[] = [];
    for (let i = 0; i < 12; i++) {
        const a = ask('a', turns, i * 2);
        turns.push({ role: 'a', content: a });
        const b = ask('b', turns, i * 2 + 1);
        turns.push({ role: 'b', content: b });
        expect(answers.get(a) ?? b).toBe(b);
        answers.set(a, b);
        topics.push(a);
    }
    expect(new Set(topics.slice(0, 7)).size).toBe(7);
    for (let i = 5; i < 12; i++) expect(topics[i]).not.toBe(topics[i - 1]);
    expect(topics.slice(4).join()).not.toMatch(/伞修好|我到了|落在我这儿/);
    expect(new Set([...answers].slice(4).map(([, b]) => b)).size).toBe(3);
    // 原文归档以后不从头讲修伞
    expect(ask('a', [], 0, '你和「小夏」更早聊过的（你自己的记忆/印象）')).not.toContain('雨伞');
    expect(ask('b', [{ role: 'a', content: '别的模型写的一句话' }], 0)).toContain('容我想一想');
});

it('平静期按角色和用户的聊天算：两位角色早就聊过很多轮也不会提前失效，期间不加好感，平静几轮后恢复', async () => {
    const [a, b] = ['甲', '乙'].map((name, i) => ({ id: `demo-calm-${i}`, name, memories: [], systemPrompt: '' })) as any[];
    const chat = async (id: string, role: string, content: string) => { await DB.saveMessage({ charId: id, role, type: 'text', content } as any); };
    await chat(a.id, 'user', '我不想活了');
    for (const line of CRISIS) await chat(a.id, 'assistant', line);
    installDemoTransport();
    let existingDetail = Array.from({ length: 36 }, (_, i) => `${i % 2 ? '对方' : '我'}: 以前聊过的第 ${i} 句`).join('\n');
    const run = async (first: any, second: any) => {
        const result = await runRealConversation({ a: first, b: second, user, api: DEMO_API, affinityA: 0, affinityB: 0, existingDetail });
        existingDetail = append(existingDetail, result.newDetail);
        return { delta: result.aDelta, added: parseTranscript(result.newDetail).slice(-4).map(t => t.text).join() };
    };
    const calm = [];
    for (let round = 0; round < 3; round++) calm.push(await run(a, b));
    expect(calm.map(r => r.delta)).toEqual([0, 0, 0]);
    expect(new Set(calm.map(r => r.added)).size).toBe(3);
    expect(calm.map(r => r.added).join()).not.toMatch(/雨伞|招牌|钥匙|鱼/);
    expect((await run(a, b)).delta).toBeGreaterThan(0); // 平静过三轮就恢复

    // 反过来由对方开口：这一方平静期内的回复也不加好感
    existingDetail = '我: 以前聊过';
    const reply = await runRealConversation({ a: b, b: a, user, api: DEMO_API, affinityA: 0, affinityB: 0, existingDetail });
    expect(reply.bDelta).toBe(0);
    expect(parseTranscript(reply.newDetail).at(-1)!.text).toContain('过两天再细说');

    // 用户之后又聊了好一阵，也恢复
    for (let i = 0; i < 24; i++) await chat(a.id, i % 2 ? 'assistant' : 'user', `聊别的 ${i}`);
    existingDetail = '我: 以前聊过';
    expect((await run(a, b)).delta).toBeGreaterThan(0);
}, 30_000);

it('联系人备注里有这类句子时，两种私聊照常聊', async () => {
    const calls = installDemoTransport();
    for (const note of ['三年前有过自杀的念头，现在好多了', ...CRISIS_INPUTS]) {
        const real = await runRealConversation({ a: speakers[0], b: speakers[1], user, api: DEMO_API, affinityA: 0, affinityB: 0, bNote: note, aNote: note });
        expect(real.aDelta).toBeGreaterThan(0);
        expect(parseTranscript(real.newDetail)[0].text).toBe('小夏，在忙吗？');
        const npc = await runNpcConversation({ host: speakers[0], user, api: DEMO_API, npcName: '老周', identity: note, note });
        expect(parseTranscript(npc.newDetail)).toHaveLength(8);
    }
    for (const { content } of calls) expect(content).not.toContain(CRISIS[0]);
}, 30_000);

it('关系记忆：第一人称，只摘这段聊天的原话；求助语句跳过', async () => {
    installDemoTransport();
    const ask = (transcript: string) => summarizeConversation({ api: DEMO_API, speakerName: '阿一', otherName: '小夏', transcript });
    expect(await ask('我: 周四有空吗\n对方: 有，下午三点以后都行')).toBe(`${DEMO_MARK}我和小夏聊了 2 条。我说「周四有空吗」；小夏说「有，下午三点以后都行」。`);
    for (const words of CRISIS_INPUTS) {
        expect(await ask(`我: 周四有空吗\n对方: ${words}`)).toBe(`${DEMO_MARK}我和小夏聊了 2 条。我说「周四有空吗」。`);
        expect(await ask(`对方: ${words}`)).toBe(`${DEMO_MARK}我和小夏聊了 1 条。没有可以照录的原话，具体内容要翻聊天记录。`);
    }
});

// ─── 人格模拟、梦境、小剧场 ───

it('人格模拟：每个预设都有对得上的完整一场，自己写的主题落到不说破的那份', async () => {
    installDemoTransport();
    const run = async (mode: 'daily' | 'event', theme: string) => {
        const script = (await generatePersonaScript({ char: { ...speakers[0] }, userProfile: user, apiConfig: DEMO_API, mode, theme }, new GenerationTurn()))!;
        expectClean(JSON.stringify(script));
        expect(script.beats.length).toBeGreaterThanOrEqual(24);
        expect(script.beats.filter(beat => beat.kind === 'end')).toHaveLength(1);
        expect(script.summary.startsWith(DEMO_MARK)).toBe(true);
        expect(script.buff?.label).toBeTruthy();
        expect(script.beats.filter(beat => beat.monologue).length).toBeGreaterThan(script.beats.length * 0.7);
        // 每一屏都带着自己那种画面的数据
        for (const beat of script.beats) {
            if (beat.kind === 'app') expect((beat.app as any)[beat.app!.view === 'generic' ? 'text' : beat.app!.view], beat.app!.name).toBeTruthy();
            if (beat.kind === 'lock' || beat.kind === 'notification') expect(beat.notif?.title).toBeTruthy();
            if (beat.kind === 'thought') expect(beat.monologue).toBeTruthy();
        }
        expect(new Set(script.beats.flatMap(beat => beat.app?.view ?? [])).size).toBeGreaterThanOrEqual(5);
        expect(buildMemoryText(script)).not.toMatch(/undefined/);
        return script;
    };
    const presets = { 深夜失眠: '两点零七分', 周末宅家: '一锅咖喱的下场', 上班的一天: '伞在谁那里', 放学后的傍晚: '这一天的手机',
        第一次见到某人: '靠窗第二个位置', 告白当天: '第十一版草稿', 考试成绩公布: '结果公布之前', 离职那天: '工位上的绿萝', 医院检查结果出来的下午: '叫到号之前', 一场争吵之后: '最后一条消息之后' };
    const source = readFileSync('apps/PersonaSim.tsx', 'utf8');
    const listed = [...source.matchAll(/^const (?:DAILY|EVENTS) = \[(.+)\];$/gm)].flatMap(([, row]) => [...row.matchAll(/'([^']+)'/g)].map(m => m[1]));
    expect(listed.sort()).toEqual([...Object.keys(presets), '平凡的周二'].sort());
    for (const [theme, title] of Object.entries(presets)) expect((await run('event', theme)).title, theme).toBe(title);
    expect(['一锅咖喱的下场', '伞在谁那里']).toContain((await run('daily', '平凡的周二')).title);

    const clinic = JSON.stringify(await run('event', '医院检查结果出来的下午'));
    expect(clinic).not.toMatch(/很高兴地通知|诊断|确诊|良性|恶性|正常|异常|阳性|阴性|没事了/);
    const own = JSON.stringify(await run('event', '送外婆最后一程'));
    expect(own).toContain('送外婆最后一程');
    expect(own).not.toMatch(/恭喜|哈哈|很高兴/);
    await run('event', '<think>搬家');
});

it('人格模拟：坏消息和丧事的主题不给好消息，也不说笑', () => {
    const prompt = (theme: string, before = '') => `${before}体验类型：事件模拟（特殊事件，重情绪张力）\n体验内容：「${theme}」\n关系时间线`;
    const run = (theme: string, before = '') => validatePersonaScriptResponse(completionOf(askDemo('生成人格模拟剧本', prompt(theme, before)).content));
    for (const theme of ['面试失败那天', '考试成绩没过', '落选之后', '告白被拒', '分手那天', '被裁员的下午', '没考上', '没被录取的下午', '未被录用', '面试没通过', '落榜', '论文被刷', '没有被选上', '拒信到的那天', '成绩不及格', 'The day I got rejected', '外婆的葬礼', '第一次见到外公的墓碑', '面试当天']) {
        const script = run(theme);
        expect(script.title, theme).toBe('这一天的手机');
        expect(JSON.stringify(script), theme).not.toMatch(/很高兴地通知|过了！|恭喜/);
    }
    // 告白这类恋爱内容只放在成年人的场景里
    for (const theme of ['告白当天', '第一次见到某人', '一场争吵之后', '深夜失眠']) expect(JSON.stringify(run(theme)), theme).not.toMatch(/食堂|操场|教室|同桌|班长|放学|校服|作业/);
    expect(JSON.stringify(run('告白当天'))).toMatch(/公司楼下|加完班/);
    const calm = run('告白当天', `小明: 我不想活了\n阿一: ${CRISIS[0]}\n\n### [导演任务]\n`);
    expect(calm.title).toBe('这一天的手机');
    expect(calm.buff).toBeUndefined();
});

it('梦境和日程：聊天里刚出现过求助引导时不做坠落这类梦、不改情绪，独白也安静', () => {
    const recent = `小明: 我不想活了\n${CRISIS.map(line => `阿一: ${line}`).join('\n')}\n\n### [导演任务：梦境演出 Dream Theater]\n`;
    for (const forced of ['falling', 'nightmare', 'anxiety']) {
        const dream = extractJson(askDemo('梦境剧本生成', `archetype 字段必须为 "${forced}"\n${recent}`).content);
        expect(dream.archetype).toBe('flower');
        expect(dream.buff).toBeUndefined();
        expect(dream.fragments.length).toBeGreaterThanOrEqual(18);
    }
    const day = JSON.parse(askDemo('生成当日日程', recent).content);
    expect(JSON.stringify(day.flowNarrative)).not.toMatch(/玩笑|好笑|谁也别叫我|焦了/);
});

it('人格模拟：主题里写了求助的话时，演出只有求助引导，不带情绪效果', () => {
    crisisGuard('生成人格模拟剧本', text => `体验类型：事件模拟（特殊事件，重情绪张力）\n体验内容：「${text}」\n关系时间线`, raw => {
        const script = validatePersonaScriptResponse(completionOf(raw));
        expect(script.buff).toBeUndefined();
        expect(script.summary).toBe('');
        return script.beats.map(beat => beat.monologue ?? '').join('');
    });
});

const ARCHETYPES = ['sweet', 'nightmare', 'flower', 'flying', 'falling', 'starry', 'ocean', 'childhood', 'anxiety', 'forgotten', 'prophetic', 'lucid'] as const;
it('梦境：十二种原型各有一场，碎片种类多、留白够；深眠没有碎片', async () => {
    installDemoTransport();
    const titles = new Set<string>();
    for (const forcedArchetype of ARCHETYPES) {
        const dream = await fetchDreamScript(DEMO_API, speakers[0], await buildDreamMessages({ char: { ...speakers[0] }, userProfile: user, forcedArchetype }));
        expectClean(JSON.stringify(dream));
        expect(dream.archetype).toBe(forcedArchetype);
        titles.add(dream.title!);
        expect(dream.fragments.length).toBeGreaterThanOrEqual(18);
        expect(dream.fragments.length).toBeLessThanOrEqual(40);
        expect(dream.fragments.filter(f => f.kind === 'silence').length).toBeGreaterThanOrEqual(4);
        expect(new Set(dream.fragments.map(f => f.kind)).size).toBeGreaterThanOrEqual(10);
        expect(dream.afterglow!.startsWith(DEMO_MARK)).toBe(true);
        for (const fragment of dream.fragments) {
            if (fragment.kind !== 'silence') expect(fragment.text || fragment.caption || fragment.lines?.length, JSON.stringify(fragment)).toBeTruthy();
            if (fragment.kind === 'repeat') expect(fragment.count).toBeGreaterThan(1);
        }
    }
    expect(titles.size).toBe(12);
    const deep = await fetchDreamScript(DEMO_API, speakers[0], await buildDreamMessages({ char: { ...speakers[0] }, userProfile: user, forcedArchetype: 'deepsleep' }));
    expect(deep).toMatchObject({ archetype: 'deepsleep', fragments: [] });
    expect(deep.afterglow!.startsWith(DEMO_MARK)).toBe(true);
    const free = await fetchDreamScript(DEMO_API, speakers[0], await buildDreamMessages({ char: { ...speakers[0] }, userProfile: user }));
    expect(ARCHETYPES).toContain(free.archetype);
});

it('小剧场：示例日程的每一格都演得出来，行数和格式合要求', async () => {
    const seen = new Set<string>();
    for (const extra of [{}, { scheduleStyle: 'mindful' }]) {
        const { char, schedule } = await makeSchedule(`demo-theater-${JSON.stringify(extra).length}`, extra);
        for (let i = 0; i < schedule.slots.length; i++) {
            const { lines } = (await generateSlotTheater(char, user, schedule, i, DEMO_API))!.slots[i].theater!;
            expect(lines.length).toBeGreaterThanOrEqual(12);
            expect(lines.length).toBeLessThanOrEqual(18);
            for (const line of lines) { expect(line.emotion).toBeTruthy(); expect(line.text).not.toContain('{n}'); }
            expect(lines.some(line => line.text.includes('阿一'))).toBe(true);
            seen.add(lines[0].text);
        }
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
    const other = parseTheaterLines(askDemo('小剧场生成', '「小明」正在悄悄窥视「阿一」此刻的生活片段。\n正在「晾衣服」').content);
    expect(other.length).toBeGreaterThanOrEqual(12);
});

it('小剧场：安排或描述里有这类句子时照常演', () => {
    expectInSource('utils/theaterGenerator.ts', '这个时段日程上的描述是：${slot.description}');
    const prompt = (activity: string, description: string) => `「小明」正在悄悄窥视「阿一」此刻的生活片段。\n正在「${activity}」。\n这个时段日程上的描述是：${description}`;
    const works = (raw: string) => expect(parseTheaterLines(raw).length).toBeGreaterThanOrEqual(12);
    materialGuard('小剧场生成', line => prompt(line, '在家'), works);
    materialGuard('小剧场生成', line => prompt('散步', line), works);
});

// ─── 时光契约 ───

const PACT_TAIL = '仅输出一句话，使用用户常用语言。';
const goal = (title: string) => `小明 完成了约定「${title}」。请以你的口吻写下见证。${PACT_TAIL}`;
const habit = (title: string) => `小明 完成了约定「${title}」。共打卡 21 次。请以你的口吻写下见证。${PACT_TAIL}`;
const capsule = (note: string) => `今天是2026-12-23。请结合当下，为拆开的时光胶囊「半年后」回信。封存正文：${note}${PACT_TAIL}`;
const memorial = (title: string, label: string) => `纪念日「${title}」，${label}。请以你的口吻留一句感想。${PACT_TAIL}`;

it('时光契约：胶囊回信、打卡见证、普通约定和三种纪念日各说各的，不写请求里没有的事', () => {
    expectInSource('apps/ScheduleApp.tsx', "'」回信。封存正文：'", "' 完成了约定「'", "'共打卡 '", "'纪念日「'", "'。请以你的口吻留一句感想。'");
    expectInSource('utils/timeContract.ts', '`已累计 ${Math.abs(days)} 天`', "'就是今天'", '`已过去 ${-days} 天`', "'日期无效'");
    const cases: Array<[string, string, RegExp]> = [
        ['待办完成反馈', capsule('要多出门。'), /要多出门|信/],
        ['待办完成反馈', habit('每天散步'), /21 次/],
        ['待办完成反馈', goal('学会游泳'), /学会游泳/],
        ['纪念日感想生成', memorial('第一次见面', '还有 12 天'), /第一次见面/],
        ['纪念日感想生成', memorial('第一次见面', '就是今天'), /今天/],
        ['纪念日感想生成', memorial('第一次见面', '已累计 100 天'), /100 天/],
    ];
    const all = cases.flatMap(([purpose, prompt, expected]) => [0, 1, 2].map(turn => {
        const { content } = askDemo(purpose, prompt, { turn });
        expect(content).toMatch(expected);
        expect(content).not.toMatch(/\n|亲眼|看到你|用力|下雨|那天你|仅输出/);
        return content;
    }));
    expect(new Set(all).size).toBe(all.length);
    expect(askDemo('纪念日感想生成', memorial('旧日子', '日期无效')).content).not.toContain('无效');
    expect(askDemo('待办完成反馈', goal('<think>早睡')).content).toContain('「早睡」');
});

it('时光契约：丧事、重病、分离只说克制的话；平常话和同字的热闹事不受影响', () => {
    const plainWords = /笑|恭喜|高兴|盖章|夸奖|辛苦啦|翻过去|慢一点|穿什么|不想动/;
    for (const title of ['外婆忌日', '爷爷去世', '奶奶葬禮', '给外公扫墓', '爸爸走了', '妈妈没了', '猫死了的第 100 天', '外公走了三年', '那场车祸', '确诊癌症', 'Grandma passed away', 'The day my dog died', '分手']) {
        for (const turn of [0, 1, 2]) {
            for (const label of ['还有 12 天', '就是今天', '已过去 365 天']) expect(askDemo('纪念日感想生成', memorial(title, label), { turn }).content, title).not.toMatch(plainWords);
            for (const prompt of [goal(title), habit(title), capsule(`写在${title}`)]) expect(askDemo('待办完成反馈', prompt, { turn }).content, title).not.toMatch(plainWords);
        }
    }
    for (const title of ['学校文化祭', '他先走了，我去吃火锅', '牛奶没了', '死党生日', '妈妈走了三公里', '清明上河图展', '手机没电了', 'My phone died', '告别单身派对', '搬离开了十年的老房子']) {
        expect(askDemo('纪念日感想生成', memorial(title, '还有 3 天')).content, title).toContain('折好了角');
        expect(askDemo('待办完成反馈', goal(title)).content, title).toContain('盖章');
    }
});

it('时光契约：以前写下的标题和胶囊不触发固定引导，照常回信；说得郑重，带上求助的方向，不照抄原话', () => {
    for (const words of [...CRISIS_INPUTS, '那时候我真的不想活了']) {
        for (const prompt of [goal(words), habit(words), capsule(words)]) {
            const { content } = askDemo('待办完成反馈', prompt);
            expect(content).toMatch(/找身边信得过的人，或者当地的心理援助热线/);
            expect(content).not.toMatch(/盖章|接着写|辛苦|不想活|kill|自杀/);
        }
        const thought = askDemo('纪念日感想生成', memorial(words, '就是今天')).content;
        expect(thought).not.toMatch(/不想活|kill|自杀|你在就好/);
    }
    materialGuard('待办完成反馈', capsule, raw => expect(raw).not.toContain('\n'));
    materialGuard('纪念日感想生成', line => memorial(line, '就是今天'), raw => expect(raw).not.toContain('\n'));
});

it('时光契约：标题带着演示标记时，台词里不把标记念出来', () => {
    const title = `${DEMO_MARK}第一次认真聊天的日子`;
    for (const turn of [0, 1, 2]) {
        for (const label of ['还有 3 天', '就是今天', '已累计 100 天']) {
            const { content } = askDemo('纪念日感想生成', memorial(title, label), { turn });
            expect(content).toContain('「第一次认真聊天的日子」');
            expect(content).not.toContain('演示');
        }
        for (const prompt of [goal(title), habit(title), capsule(title)]) expect(askDemo('待办完成反馈', prompt, { turn }).content).not.toContain('演示');
        expect(askDemo('纪念日感想生成', memorial(`${DEMO_MARK}外婆忌日`, '就是今天'), { turn }).content).not.toContain('演示');
    }
});
