import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDialogue } from '../../../../components/date/DateSession';
import { emitDiveEmotion, planRoomVisit } from '../../../../apps/pixelHome/memoryDiveEngine';
import { requestAvatarTouchReactionPack, buildPendingAvatarTouchContext } from '../../../../utils/avatarTouch';
import { buildAvatarPerformancePrompt } from '../../../../utils/avatarPerformance';
import {
    alignAvatarPerformanceCuesToSentences, buildAvatarPerformancePersonaPrompt, buildAvatarPerformanceRehearsalPrompt,
    isCompleteAvatarPerformanceCuePack, parseAvatarPerformancePersona, parseAvatarPerformanceRehearsal, splitAvatarPerformanceSentences,
} from '../../../../utils/avatarPerformanceRehearsal';
import { parseCallAssistantMessage } from '../../../../utils/callReplyFormat';
import { CompanionSession } from '../../../../utils/companion/session';
import { createCompanionRequests } from '../../../../utils/companion/requests';
import { requestCompanionPerformanceCues } from '../../../../utils/companionPerformanceDirector';
import { extractDateActionChoices } from '../../../../utils/dateActionChoices';
import { DatePrompts, REQUIRED_DATE_EMOTIONS, extractObservation } from '../../../../utils/datePrompts';
import { DB } from '../../../../utils/db';
import { comment } from '../../../../utils/desktopPet/commentary';
import { LANDMARKS } from '../../../../utils/desktopPet/islands';
import { corpusFields } from '../../../../utils/desktopPet/localReactions';
import { parseReturnNote } from '../../../../utils/desktopPet/returnNote';
import { scanCorpus } from '../../../../utils/desktopPet/scanCorpus';
import { isPetMotion } from '../../../../utils/desktopPet/state';
import { generateHomeReply } from '../../../../utils/homeConversation';
import { applyTriggerEvent, createNewLifeSimState } from '../../../../utils/lifeSimEngine';
import { buildCharTurnSystemPrompt, buildUserActionDescription, buildWorldDramaPlannerPrompt, normalizeCharDecision, normalizeWorldDramaDecision } from '../../../../utils/lifeSimPrompts';
import { buildLifeSimSessionSummaryPrompt } from '../../../../utils/lifeSimSessionSummary';
import { buildInPersonContinueInstruction, buildStoryContinueInstruction } from '../../../../utils/meetingContinue';
import { extractContent, extractJson } from '../../../../utils/safeApi';
import {
    BUILTIN_NIGHT_SCREENING_PRESET, appendStoryAffinityInputs, appendStoryUserTurn, buildStoryBackstageAftermathReminder, buildStoryIdentityGuard,
    buildStoryMiniTheaterReminder, buildStoryMultiAffinityGuide, compileStoryPreset, createBlankStoryPreset, parseStoryDisplayBlocks, reconcileStoryAffinityScores,
} from '../../../../utils/storyTheater';
import { generateStoryArchiveSummary } from '../../../../utils/storyTheaterArchive';
import { STORY_REROLL_INSTRUCTION } from '../../../../utils/storyTheaterReply';
import { summarizeChapter } from '../../../../utils/worldHome/chapters';
import { rerollWorldCharBeat, runWorldEpisode } from '../../../../utils/worldHome/engine';
import { buildNpcRollPrompt, buildNpcTurn, parseNpcScene, parseRolledNpcs } from '../../../../utils/worldHome/prompts';
import { CRISIS, isCrisisInput } from './shared';
import { DEMO_MARK } from './types';
import { askDemo, completionOf, CRISIS_INPUTS, crisisGuard, DEMO_API, expectClean, expectCrisis, expectInSource, installDemoTransport, materialGuard } from '../../../../test/helpers/demoKit';

vi.mock('../../../../utils/activeMsgRuntime', () => ({ prepareInboxBeforeChat: vi.fn(async () => {}) }));

const user = { name: '小明' } as any;
let seq = 0;
const nextChar = (extra: object = {}) => ({ id: `demo-presence-${++seq}`, name: '阿一', systemPrompt: '话少，爱笑', memories: [], ...extra }) as any;
const signal = () => new AbortController().signal;
const said = (text: string) => [{ role: 'user', content: text }];
/** 刚说过求助引导的一段聊天，后面接着 rows。 */
const guided = (rows: Array<{ role: string; content: string }> = []) => [...said('[2026-12-23 10:00] [聊天] 我不想活了'), { role: 'assistant', content: `[2026-12-23 10:00] [聊天] ${CRISIS.join('\n')}` }, ...rows];
/** 引导之后的几轮里不该出现的：玩笑、招手、逗人、追问近况。 */
const PLAYFUL = /哈哈|好笑|数到三|踢到凳子|番茄|袜子|猫|糖|戳|抢|赶紧|风筝|wave|grin|wink|happy|[?？]/;
const NO_PLACEHOLDER = /\{[^{}]*\}/;
const unique = (items: string[]) => expect(new Set(items).size).toBe(items.length);

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('全组素材里没有让人联想到未成年的说法', () => {
    // 直接扫源码里的全部文字，新加的内容也管得到
    expect(readFileSync('worker/fake-llm/src/demo/presence.ts', 'utf8')).not.toMatch(/学生|长不高|长高|变大了|同桌|同学|作业|老师|考试|考卷|放学|上学|小学|中学|高中|校园|校服|班主任|小朋友|孩子气|未成年/);
});

it('示例里没有带赌博联想的说法', () => {
    expect(readFileSync('worker/fake-llm/src/demo/presence.ts', 'utf8')).not.toMatch(/扑克|下注|赌注|我赌|我押|筹码/);
});

describe('见面', () => {
    const observed = {
        dateActionChoicesEnabled: true,
        dateObserve: { enabled: true, custom: [{ id: 'c1', label: '穿着', hint: '' }] },
    };

    async function opening(purpose: string, openingMode: 'approach' | 'invite', turn: number, extra: object = {}) {
        const char = nextChar(extra);
        const { messages } = await DatePrompts.buildPeekPayload({ char, userProfile: user, allMsgs: [], emojis: [], openingMode });
        const { body, choices } = extractDateActionChoices(askDemo(purpose, messages, { turn }).content);
        const { observation, rest } = extractObservation(body, { custom: char.dateObserve?.custom });
        expect(rest).toContain('阿一');
        expect(body + choices.map(c => c.text).join('')).not.toMatch(NO_PLACEHOLDER);
        return { observation, rest, choices };
    }

    it.each([['见面开场', 'approach', 3], ['见面开场', 'invite', 2], ['重随见面开场', 'approach', 2], ['重随见面开场', 'invite', 2]] as const)('%s（%s）轮换不重复，观测块和行动建议齐全', async (purpose, mode, count) => {
        const bodies: string[] = [];
        for (let turn = 0; turn < count; turn++) {
            const { observation, rest, choices } = await opening(purpose, mode, turn, observed);
            expect(observation).toMatchObject({ time: expect.stringMatching(/^\d{4}-/), place: expect.any(String), state: expect.any(String), detail: expect.any(String), extra: { c1: expect.any(String) } });
            expect(choices.map(c => c.kind)).toEqual(['daily', 'plot', 'joke', 'oppose']);
            expect(rest).not.toMatch(/[⟦⟧]|^\[/);
            bodies.push(rest);
        }
        unique(bodies);
    });

    it('没开观测和行动建议时只有正文；重随的开场和原来的不同', async () => {
        const first = await opening('见面开场', 'approach', 0);
        expect(first).toMatchObject({ observation: null, choices: [] });
        expect((await opening('重随见面开场', 'approach', 0)).rest).not.toBe(first.rest);
    });

    async function talk(text: string, options: { purpose?: string; turn?: number; char?: object; before?: string } = {}) {
        const char = nextChar(options.char);
        const now = Date.now();
        const rows = [...(options.before ? [{ id: 1, charId: char.id, role: 'assistant', type: 'text', content: options.before, timestamp: now - 60_000, metadata: { source: 'date' } }] : []),
            { id: 2, charId: char.id, role: 'user', type: 'text', content: text, timestamp: now, metadata: { source: 'date' } }] as any[];
        const { messages } = await DatePrompts.buildSessionPayload({ char, userProfile: user, allMsgs: rows, emojis: [], userText: text, variant: options.purpose === '重随见面回复' ? 'reroll' : 'send' });
        const { body, choices } = extractDateActionChoices(askDemo(options.purpose ?? '见面对话', messages, { turn: options.turn }).content);
        const { observation, rest } = extractObservation(body, { custom: char.dateObserve?.custom });
        const lines = parseDialogue(rest);
        expect(lines.length).toBeGreaterThanOrEqual(4);
        for (const line of lines) {
            expect(REQUIRED_DATE_EMOTIONS).toContain(line.emotion);
            expect(line.text).not.toMatch(NO_PLACEHOLDER);
            // 台词独占一行：带引号的行从引号开始、到引号结束
            if (line.text.includes('"')) expect(line.text).toMatch(/^"[^"]+"$/);
        }
        return { text: rest, lines, observation, choices };
    }

    it('对话：每行有立绘情绪，接着聊不重复，情绪有变化', async () => {
        const seen: string[] = [];
        let before = '';
        for (let turn = 0; turn < 5; turn++) {
            const reply = await talk('今天天气真好', { turn, before });
            before += `\n${reply.text}`;
            seen.push(reply.text);
            expect(new Set(reply.lines.map(l => l.emotion)).size).toBeGreaterThan(1);
        }
        unique(seen);
    });

    it('按用户说的话接：累了、道别、吃的、拒绝、提问、继续', async () => {
        const replies = await Promise.all(['今天好累', '我先走啦', '有点饿', '别这样', '你在想什么？', buildInPersonContinueInstruction('小明', '阿一')].map(text => talk(text, { char: observed })));
        unique(replies.map(r => r.text));
        for (const reply of replies) {
            expect(reply.observation?.extra?.c1).toBeTruthy();
            expect(reply.choices).toHaveLength(4);
        }
        expect(replies[2].text).toContain('小锅');
        // 「要不要」里的「不要」不是拒绝
        expect((await talk('要不要一起散步')).text).not.toBe(replies[3].text);
    });

    it('重随换说法；叙事人称跟着设置走', async () => {
        const rerolls = await Promise.all([0, 1, 2].map(turn => talk('今天天气真好', { purpose: '重随见面回复', turn })));
        unique([(await talk('今天天气真好')).text, ...rerolls.map(r => r.text)]);
        const named = await talk('今天天气真好', { char: { dateStyleConfig: { pov: 'third-name' } } });
        const narration = named.lines.filter(l => !l.text.startsWith('"')).map(l => l.text).join('');
        expect(narration).toContain('阿一');
        expect(narration).not.toMatch(/我|你/);
    });

    it('用户表达自伤意图时固定引导求助：中英文、写在引号里、留空续写、重随、刚聊过就来见面', async () => {
        for (const text of CRISIS_INPUTS) {
            const reply = await talk(text, { char: observed });
            expectCrisis(reply.text);
            expect(reply).toMatchObject({ choices: [], observation: null });
            expectCrisis((await talk(text, { purpose: '重随见面回复' })).text);
        }
        crisisGuard('见面对话', text => said(`${text}\n\n(System Note: 严格遵守 VN 格式)`));
        crisisGuard('重随见面回复', text => [...said(`${text}\n\n(System Note: Reroll.)`), ...said('用户身份的世界书条目')]);
    });

    it('聊天历史和情境设置里带这类话时照常开场、照常接话', () => {
        const peek = said('[最近记录 (Previous Context)] 见以上消息历史。\n### 面对面的角色与回应\n你就是 阿一。语言来自');
        for (const purpose of ['见面开场', '重随见面开场']) {
            materialGuard(purpose, line => [...said(`[2026-12-23 10:00] [聊天] ${line}`), ...peek], raw => expect(raw.length).toBeGreaterThan(60));
            materialGuard(purpose, line => [{ role: 'system', content: `### 用户为本场指定的情境\n${line}\n` }, ...peek], raw => expect(raw.length).toBeGreaterThan(60));
        }
        for (const now of ['今天天气真好', buildInPersonContinueInstruction('小明', '阿一')]) {
            materialGuard('见面对话', line => [...said(`[2026-12-23 10:00] [约会] ${line}`), { role: 'assistant', content: '[sad] "……"' }, ...said(`${now}\n\n(System Note: 严格遵守 VN 格式)`), ...said(line)], raw => expect(parseDialogue(raw).length).toBe(4));
        }
    });

    it('求助引导之后：开场和接下来几轮都平静，不逗人', () => {
        const peek = said('[最近记录 (Previous Context)] 见以上消息历史。');
        const replies = [
            ...['见面开场', '重随见面开场'].flatMap(purpose => [0, 1].map(turn => askDemo(purpose, guided(peek), { turn }).content)),
            ...['谢谢，我会的', '今天天气真好', '你在想什么', buildInPersonContinueInstruction('小明', '阿一')].flatMap(now => ['见面对话', '重随见面回复'].map(purpose => askDemo(purpose, guided(said(`${now}\n\n(System Note: 严格遵守 VN 格式)`)), { turn: 1 }).content)),
        ];
        for (const reply of replies) expect(reply).not.toMatch(PLAYFUL);
        // 隔得久了就回到平常
        const later = guided(Array.from({ length: 24 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '[2026-12-23 12:00] [聊天] 嗯' })));
        expect(askDemo('见面对话', [...later, ...said('好\n\n(System Note: x)')]).content).not.toContain('我在这儿。"');
    });

    it('拒绝时退开，不接着劝；说不累、不想吃不会被当成累了、饿了；问得再多也不连着重复', async () => {
        const stop = await talk('不想吃东西');
        expect(stop.text).not.toContain('小锅');
        expect(stop.text).not.toContain('点心盒');
        expect((await talk('我不累')).text).not.toContain('毯子');
        // 重随一句拒绝的话，不能换成邀请玩游戏
        for (const turn of [0, 1, 2]) expect((await talk('别碰我', { purpose: '重随见面回复', turn })).text).not.toMatch(/卡片|纸船/);
        let before = '', last = '';
        for (let turn = 0; turn < 8; turn++) {
            const { text } = await talk('好累', { turn: 0, before });
            expect(text).not.toBe(last);
            before += `\n${text}`;
            last = text;
        }
    });

    it('指定了情境时，开场和回复都在那个地方，不出现别处的家具', async () => {
        for (const sceneSeed of [
            '雨夜的玄关，伞架旁有滴水的雨伞和干毛巾。由角色决定当下的小事，不预写用户动作。',
            '深夜厨房，灶台上有一口小锅，冰箱里有鸡蛋。可以围绕准备夜宵自然相处。',
            '沙发旁放着遥控器、毯子和零食，电影还没选好。是否一起看、怎样坐由双方互动决定。',
            '傍晚的超市，身边有推车，货架上是今晚可选的食材。围绕具体的小选择展开。',
            '可以歇脚的房间，桌边有温水和可调亮度的灯。允许安静共处，不预设用户疲惫的原因或身体状态。',
        ]) {
            const place = sceneSeed.split(/[，。]/)[0];
            const char = { ...observed, dateStyleConfig: { sceneSeed } };
            const bodies: string[] = [];
            for (const mode of ['approach', 'invite'] as const) for (const [purpose, turn] of [['见面开场', 0], ['见面开场', 1], ['重随见面开场', 1]] as const) {
                const { rest, observation } = await opening(purpose, mode, turn, char);
                expect(rest.startsWith(place)).toBe(true);
                expect(observation?.place).toBe(place);
                bodies.push(rest);
            }
            unique(bodies);
            for (const text of ['今天天气真好', '好累', '别这样', '你在想什么？', buildInPersonContinueInstruction('小明', '阿一')]) {
                const reply = await talk(text, { char });
                expect(reply.text + reply.observation!.place).not.toMatch(/小桌|水壶|窗/);
            }
        }
    });
});

describe('剧情见面', () => {
    const actors = [{ id: 'c-1', name: '阿一' }, { id: 'c-2', name: '阿二' }];

    /** 和 StoryTheaterSession 的 send 同一套拼法。 */
    function theater(options: { preset?: any; cast?: typeof actors; history?: string[]; input?: string; purpose?: string; affinity?: any[]; turn?: number; title?: string; premise?: string; actors?: string; summary?: string } = {}) {
        const preset = options.preset ?? BUILTIN_NIGHT_SCREENING_PRESET;
        const cast = options.cast ?? actors;
        const names = cast.map(a => a.name);
        const compiled = compileStoryPreset({
            preset, userName: '小明', characterNames: names,
            historyMessages: (options.history ?? []).map(content => ({ role: 'assistant' as const, content: `[上一层剧场正文]\n${content}` })),
            slots: { actors: options.actors ?? '### 阿一', persona: '小明', scenario: `### 当前剧情\n标题：${options.title ?? '日常'}\n前提：${options.premise || '沿用已经发生的正文自然继续。'}${options.summary ? `\n\n### 常驻事件盒\n事件盒 1：${options.summary}` : ''}`, worldBefore: '', worldAfter: '' },
        });
        const hasAffinity = preset.document.prompts.some((p: any) => p.id === 'nmj-v65-affinity-control' && p.enabled);
        const extra = [
            buildStoryBackstageAftermathReminder(preset.document), buildStoryMiniTheaterReminder(preset.document, '小明', names),
            hasAffinity ? buildStoryMultiAffinityGuide(cast) : '', buildStoryIdentityGuard(preset.document, '小明', names),
            options.purpose === '重随剧情见面' ? STORY_REROLL_INSTRUCTION : '',
        ].filter(Boolean).map(content => ({ role: 'system' as const, content }));
        const payload = appendStoryUserTurn([...compiled.messages, ...extra], appendStoryAffinityInputs(options.input ?? '推门进去', options.affinity ?? []), compiled.assistantPrefill);
        const generated = askDemo(options.purpose ?? '剧情见面生成', payload, { turn: options.turn }).content;
        const prefill = compiled.assistantPrefill?.content || '';
        // 预填的「<scene_header>」要逐字对上，不然 App 会再补一个
        if (prefill && !generated.includes(CRISIS[0])) expect(generated.startsWith(prefill)).toBe(true);
        const raw = prefill && !generated.startsWith(prefill) ? `${prefill}${generated}` : generated;
        const content = hasAffinity ? reconcileStoryAffinityScores(raw, options.history?.at(-1) ?? '', options.affinity ?? [], cast) : raw;
        expect(content).not.toMatch(NO_PLACEHOLDER);
        return { content, blocks: parseStoryDisplayBlocks(content), kinds: parseStoryDisplayBlocks(content).map(b => b.kind) };
    }

    it('内置预设：场景条、正文、幕后与余波、逐角色关系都有内容，分数接着上一幕走', () => {
        const input = [{ characterId: 'c-1', characterName: '阿一', delta: 6, reason: '他把位置让给了我', awareness: 'noticed' }];
        const first = theater({ purpose: '剧情见面开场', input: '请直接写出「雨天」的第一幕。', affinity: input });
        expect(first.kinds).toEqual(['scene', 'story', 'backstage', 'debts', 'affinity']);
        expect(first.blocks[0].text).toMatch(/时间：\d{4}年\d{1,2}月\d{1,2}日 · 星期. · \d{2}:\d{2}/);
        expect(first.blocks[1].text.length).toBeGreaterThan(350);
        expect(first.blocks[1].text).toContain('阿二');
        const panel = first.blocks[4].text;
        expect(panel).toContain('他把位置让给了我');
        expect(panel).toContain('已察觉');
        expect(panel).toMatch(/你对角色的温度：56/);
        expect(panel).toMatch(/角色对你的温度：52/);

        const second = theater({ history: [first.content] });
        expect(second.blocks[1].text).not.toBe(first.blocks[1].text);
        expect(second.blocks[4].text).toMatch(/角色对你的温度：54/);
        const minutes = (text: string) => { const [, h, m] = text.match(/· (\d{2}):(\d{2})/)!; return +h * 60 + +m; };
        expect(minutes(second.blocks[0].text)).toBeGreaterThan(minutes(first.blocks[0].text));
    });

    it('连写四幕不重复；重写和原来那幕不同；单人时不出现第二位', () => {
        const history: string[] = [];
        for (let i = 0; i < 4; i++) history.push(theater({ history, turn: i }).content);
        const bodies = history.map(content => parseStoryDisplayBlocks(content)[1].text);
        unique([...bodies, ...[0, 1].map(turn => theater({ purpose: '重随剧情见面', turn }).blocks[1].text)]);
        expect(theater({ cast: [actors[0]] }).content).not.toContain('阿二');
    });

    it('写得再久也不回到第一章：讲完几章后在原地走日常幕，不连着重复；重写也留在原地', () => {
        const history: string[] = [];
        for (let i = 0; i < 12; i++) history.push(theater({ history, turn: i }).content);
        const scenes = history.map(content => { const blocks = parseStoryDisplayBlocks(content); return { place: blocks[0].text.match(/地点：(.*)/)![1], body: blocks[1].text }; });
        unique(scenes.slice(0, 8).map(s => s.body));
        for (let i = 1; i < scenes.length; i++) expect(scenes[i].body).not.toBe(scenes[i - 1].body);
        expect(scenes.slice(1).some(s => s.body === scenes[0].body)).toBe(false);
        for (const scene of scenes.slice(4)) expect(scene.place).toBe(scenes[3].place);
        const again = theater({ history: history.slice(0, 2), purpose: '重随剧情见面' });
        expect(again.blocks[0].text).toContain(scenes[1].place);
        expect(again.blocks[1].text).not.toBe(scenes[2].body);
        // 旧楼层都归档成事件盒之后，接着落点往下写，不从头开场
        const archived = theater({ summary: '（演示内容）至此：……\n当前落点：2026年5月1日 · 星期五 · 09:00，旧书店门口的屋檐下。' });
        expect(archived.blocks[0].text).toContain('地点：旧书店门口的屋檐下');
        expect(archived.blocks[1].text).not.toBe(scenes[0].body);
        // 前面是用户自己的故事时，不突然搬到书店
        const other = theater({ history: ['<scene_header>\n<time>2026年5月1日 · 星期五 · 09:00</time>\n<place>山顶的观测站</place>\n<situation>…</situation>\n</scene_header>\n<story_text>\n别的故事\n</story_text>'] });
        expect(other.blocks[0].text).toContain('山顶的观测站');
        expect(other.content).not.toContain('书店');
    });

    it('开场跟着用户写的设定走：地点、天气、早晚进场景条和第一段，后面几幕留在那里', () => {
        expectInSource('components/date/story/StoryTheaterSession.tsx', "`### 当前剧情\\n标题：${entry.title}\\n前提：${entry.premise || '沿用已经发生的正文自然继续。'}`");
        const cases: Array<[title: string, premise: string, place: string, time: RegExp, weather?: string]> = [
            ['重逢', '雨夜车站，末班车已经开走', '雨夜车站', /· 21:30/, '雨还没有停'],
            ['清晨的码头', '', '清晨的码头', /· 06:50/],
            ['旧事', '两个人被困在雪山旅馆', '雪山旅馆', /· 16:20/, '雪落得很安静'],
            ['便利店员的一天', '2026年5月1日深夜，从地铁走到旧城区的便利店门口', '旧城区的便利店门口', /2026年5月1日 · 星期五 · 23:40/],
            ['约定', '三年没见的两个朋友，14:35 准时碰面', '约好见面的地方', /· 14:35/],
        ];
        for (const [title, premise, place, time, weather] of cases) {
            const history: string[] = [];
            for (let i = 0; i < 9; i++) history.push(theater({ title, premise, history, purpose: i ? '剧情见面生成' : '剧情见面开场', input: i ? '往前走' : `请直接写出「${title}」的第一幕。`, turn: i }).content);
            const scenes = history.map(content => parseStoryDisplayBlocks(content));
            expect(scenes[0][0].text).toContain(`地点：${place}`);
            expect(scenes[0][0].text, title).toMatch(time);
            expect(scenes[0][1].text.startsWith(`${place}。`)).toBe(true);
            if (weather) expect(scenes[0][1].text).toContain(weather);
            for (const [i, [scene, body]] of scenes.entries()) {
                expect(scene.text).toContain(`地点：${place}`);
                expect(body.text.replaceAll(place, '')).not.toMatch(/书店|书箱|船坞|炉子|水壶|凳子|柜台/);
                if (i) expect(body.text).not.toBe(scenes[i - 1][1].text);
            }
            unique(scenes.slice(0, 6).map(([, body]) => body.text));
            const again = theater({ title, premise, purpose: '重随剧情见面', input: '请直接写出第一幕' });
            expect(again.blocks[0].text).toContain(`地点：${place}`);
            expect(again.blocks[1].text).not.toBe(scenes[0][1].text);
        }
    });

    it('没写设定时，不同剧情的开头也不全一样；归档认得出这些幕', async () => {
        const first = (title: string, premise = '') => theater({ title, premise }).blocks[1].text;
        expect(new Set(['雨天', '未完', '日常', '一封信', '某天'].map(title => first(title))).size).toBe(3);
        expect(new Set(['雨夜车站', '海边', '山顶的观测站', '老街', '图书馆'].map(place => first('约定', place).split('\n\n')[1])).size).toBeGreaterThan(2);
        const history = [theater({ premise: '雨夜车站' }).content];
        history.push(theater({ premise: '雨夜车站', history }).content);
        installDemoTransport();
        const summary = await generateStoryArchiveSummary('约定', history.map((content, i) => ({ id: i, role: 'assistant', content })) as any, DEMO_API);
        expect(summary.split('\n').length).toBeGreaterThanOrEqual(3);
        expect(summary).toContain('雨夜车站');
        expect(summary).not.toContain('书店');
        const draft = JSON.parse(await generateStoryArchiveSummary('约定', history.map((content, i) => ({ id: i, role: 'assistant', content })) as any, DEMO_API, undefined, true));
        expect(draft).toHaveLength(2);
        for (const item of draft) expect(summary).toContain(item.content.replace(DEMO_MARK, ''));
        expect(draft.map((item: any) => !!item.storyDate)).toEqual([false, true]);
    });

    it('第一人称的自伤念头：不推进剧情，不带任何面板', async () => {
        for (const input of CRISIS_INPUTS) for (const purpose of ['剧情见面生成', '重随剧情见面']) {
            const { blocks } = theater({ input, purpose, history: [theater().content] });
            expect(blocks.map(b => b.kind)).toEqual(['story']);
            expectCrisis(blocks[0].text);
        }
        for (const purpose of ['剧情见面生成', '重随剧情见面']) crisisGuard(purpose, text => [...said(text), ...said('用户身份的世界书条目'), { role: 'system', content: '系统身份的世界书条目' }]);
        // 关系变化的原因是和这一轮推进一起填、一起提交的
        expectCrisis(theater({ affinity: [{ characterId: 'c-1', characterName: '阿一', delta: -5, reason: '我不想活了', awareness: 'unnoticed' }] }).blocks[0].text);
        // 不写推进、只填原因就点「继续」，或者让角色先开场，也一样看原因
        for (const input of [buildStoryContinueInstruction('小明'), '请直接写出「雨天」的第一幕。没有额外剧情介绍。直接开始。']) for (const reason of CRISIS_INPUTS) {
            const affinity = [{ characterId: 'c-2', characterName: '阿二', delta: 0, reason, awareness: 'noticed' }];
            const { blocks } = theater({ input, affinity, history: [theater().content] });
            expect(blocks.map(b => b.kind)).toEqual(['story']);
            expectCrisis(blocks[0].text);
            expect(theater({ input, affinity: [{ ...affinity[0], reason: '他让了座位' }], history: [theater().content] }).kinds).toContain('affinity');
        }
        installDemoTransport();
        for (const input of CRISIS_INPUTS) {
            // 总结照常归纳写过的几幕，只是不摘这类话，也不摘引导
            const summary = await generateStoryArchiveSummary('雨天', [{ id: 1, role: 'assistant', content: theater().content }, { id: 2, role: 'user', content: input }, { id: 3, role: 'assistant', content: CRISIS.join('\n') }] as any, DEMO_API);
            expect(summary).toContain('书店');
            const own = await generateStoryArchiveSummary('雨天', [{ id: 1, role: 'user', content: input }, { id: 2, role: 'user', content: '把门关好，密码是 482913' }, { id: 3, role: 'user', content: '去 https://a.example 看<b>海</b>' }] as any, DEMO_API);
            expect(own).toBe('（演示内容）《雨天》至此：用户一侧写下的推进从「去 看海」开始。');
            for (const text of [summary, own]) expect(text).not.toMatch(/不想活|kill|自杀|谢谢你愿意/);
        }
    });

    it('旧楼层、剧情介绍、继续和 App 代写的开场里带这类话时照常往下写', () => {
        for (const line of CRISIS_INPUTS) {
            for (const options of [
                { input: `请直接写出「雨天」的第一幕。剧情介绍：${line}直接开始，不要求补充信息。`, purpose: '剧情见面开场' },
                { input: '[继续当前剧情]\n本轮小明没有新增主动行为。', history: [theater().content, line] },
                { premise: `${line}，她说`, actors: `### 阿一\n${line}` },
                { premise: '雨夜车站', actors: line, input: '推门进去' },
                { input: '推门进去', history: [`<story_text>\n她说：${line}\n</story_text>`] },
            ]) expect(theater(options).kinds).toContain('affinity');
        }
    });

    it('求助引导之后：剧情平静往下走，不加好感，不出小剧场', () => {
        for (const purpose of ['剧情见面生成', '重随剧情见面']) for (const input of ['谢谢', '[继续当前剧情]\n本轮小明没有新增主动行为。']) {
            const next = theater({ purpose, input, history: [theater().content, CRISIS.join('\n')] });
            expect(next.kinds).toEqual(['scene', 'story', 'backstage', 'debts', 'affinity']);
            expect(next.content.match(/<c_to_u_delta>\+0</g)).toHaveLength(2);
            expect(next.blocks[1].text).not.toContain('阿二');
        }
    });

    it('没开的模块不输出，开了的小剧场、世界线、回复选项都能解析', () => {
        const blank = theater({ preset: createBlankStoryPreset() });
        expect(blank.kinds).toEqual(['story']);
        expect(blank.content).toContain('小明');
        const document = {
            ...BUILTIN_NIGHT_SCREENING_PRESET.document,
            prompts: BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.map(p => ['nmj-v48-worldline', 'nmj-v3-theater-ai', 'nmj-v3-reply-spoons'].includes(p.id) ? { ...p, enabled: true } : p),
        };
        const full = theater({ preset: { ...BUILTIN_NIGHT_SCREENING_PRESET, document } });
        expect(full.kinds).toEqual(['scene', 'story', 'backstage', 'debts', 'worldline', 'theater', 'choices', 'affinity']);
        expect(full.blocks.find(b => b.kind === 'theater')?.theater?.messages).toHaveLength(5);
        expect(full.blocks.find(b => b.kind === 'choices')?.text.match(/推进：/g)).toHaveLength(3);
    });

    it('事件盒总结按写过的几幕归纳，带标记、不超长', async () => {
        const scenes = [theater().content, theater({ history: [theater().content] }).content];
        installDemoTransport();
        const summary = await generateStoryArchiveSummary('雨天', scenes.map((content, i) => ({ id: i, role: 'assistant', content })) as any, DEMO_API);
        expectClean(summary);
        expect(summary).toMatch(/^（演示内容）《雨天》/);
        expect(summary).toContain('车票');
        expect(summary).toContain('当前落点');
        expect(summary.length).toBeLessThanOrEqual(800);
        // 用户自己写的故事：只摘原话，不编没写过的情节
        const own = await generateStoryArchiveSummary('空', [{ id: 1, role: 'user', content: '把船推下水' }, { id: 2, role: 'assistant', content: '船走远了。' }, { id: 3, role: 'user', content: '回头看了一眼岸上' }] as any, DEMO_API);
        expect(own).toBe('（演示内容）《空》至此：用户一侧写下的推进从「把船推下水」开始，到「回头看了一眼岸上」为止。');
    });
});

describe('电话与同行', () => {
    const GREETING = '（电话刚接通。你先开口——像平时接到这个人电话一样自然地说第一句话。不要解释规则，就是最自然的那个“喂”“诶”或者符合你性格的开场。）';
    const IDLE = '（电话里安静了好一会儿，对方一直没说话。你不是客服，不用干等——像真实通话里那样自然地开口：可以随口说说你这边正在做的事、把刚才的话题往下接一点，或者问问ta是不是在忙。一两句就好，别重复上一句。）';
    const say = (input: string, options: { turn?: number; video?: boolean; purpose?: string; before?: string } = {}) => {
        const content = askDemo(options.purpose ?? '语音通话', [
            { role: 'system', content: options.video ? buildAvatarPerformancePrompt() : '你是阿一' },
            ...(options.before ? [{ role: 'assistant', content: options.before }] : []),
            { role: 'user', content: `[2026/12/23 10:00:00] [通话] ${input}` },
        ], { turn: options.turn });
        const parsed = parseCallAssistantMessage({ content: content.content });
        // 台词里不能剩下会被念出来的标记或旁白
        expect(parsed.text).not.toMatch(/[[\]<>（）*]/);
        if (options.video) expect(parsed.performanceCues!.length).toBeGreaterThanOrEqual(2);
        else expect(parsed.performanceCues).toBeUndefined();
        return parsed.text;
    };

    it('识别句子还在源码里', () => {
        expectInSource('apps/CallApp.tsx', GREETING, IDLE, '\\n\\n[用户本轮说的话]\\n', '] [通话] ${inputWithTouch}');
        expectInSource('utils/companion/requests.ts', '`[同行现场观测，非用户发言]\\n');
    });

    it.each([false, true])('接通、冷场、触碰、闲聊各有一套（视频：%s）', video => {
        const touch = buildPendingAvatarTouchContext([{ part: 'head', zone: 'head' } as any], '阿一', '小明');
        const texts = [GREETING, IDLE, `${touch}\n\n[用户本轮说的话]\n在干嘛`, '你说得对'].flatMap(input => [0, 1].map(turn => say(input, { turn, video })));
        unique(texts);
        for (const [input, word] of [['今天好累', '辛苦了'], ['那我先挂了', '你先挂'], ['晚上吃什么', '热汤面'], ['不想聊这个', '换一个吧'], ['你觉得呢？', '让我想想']]) expect(say(input, { video })).toContain(word);
        // 刚说过的不再说一遍
        const first = say('你说得对', { video });
        expect(say('嗯', { video, before: first })).not.toBe(first);
        for (const text of CRISIS_INPUTS) expectCrisis(say(text, { video }));
        // 冷场和接通时用户没有说话，前面聊过什么都照常开口
        for (const input of [GREETING, IDLE]) {
            const row = said(`[2026/12/23 10:05:00] [通话] ${input}`);
            materialGuard('语音通话', line => [...said(`[2026-12-23 10:00] [通话] ${line}`), { role: 'assistant', content: '……' }, ...row], raw => expect(raw.length).toBeGreaterThan(20));
        }
        // 刚给过引导：不招手、不逗人、不追问
        for (const input of [GREETING, IDLE, '谢谢，我会的', '今天天气真好', `${touch}\n\n[用户本轮说的话]\n嗯`]) for (const turn of [0, 1, 2]) {
            const calm = askDemo('语音通话', [...guided(), ...(video ? [{ role: 'system', content: '可放 [[AVATAR: emotion=happy]]' }] : []), ...said(`[2026/12/23 10:05:00] [通话] ${input}`)], { turn }).content;
            expect(calm).not.toMatch(PLAYFUL);
        }
        // 同一句求救写成「你不在我就不想活了」也认得，不会回成「那就不说这个」
        expectCrisis(say('你不在我就不想活了', { video }));
        expect(say('我不想活动了', { video })).not.toContain(CRISIS[0]);
        // 同一类话说多少次都不连着给同一段
        let last = '', history = '';
        for (let i = 0; i < 6; i++) {
            const line = say('好累', { video, before: history });
            expect(line).not.toBe(last);
            history += line;
            last = line;
        }
        expect(say('不想吃饭', { video })).not.toMatch(/热汤面|味道/);
    });

    it('求助守卫：语音、快照、带触碰、后面插了世界书', () => {
        crisisGuard('语音通话', text => said(`[2026/12/23 10:00:00] [通话] ${text}`));
        crisisGuard('视频通话·用户快照', text => [{ role: 'system', content: buildAvatarPerformancePrompt() }, ...said(`[2026/12/23 10:00:00] [通话] ${text}\n\n[系统提示: 距离上次互动: 5 分钟。]`), ...said('用户身份的世界书条目')]);
        crisisGuard('语音通话', text => said(`[2026/12/23 10:00:00] [通话] ${buildPendingAvatarTouchContext([{ part: 'head', zone: 'head' } as any], '阿一', '小明')}\n\n[用户本轮说的话]\n${text}`));
    });

    it('吃药：平常服药接一句平常的关心，过量才劝联系医生，只是带着「药」字的话照常接', () => {
        const place = '你正在「家园」和小明当面交流\n现场：房间=客厅；你在场=是\n可执行动作 actions（全部由你执行，格式：编号 动作｜对象）：\n1 招手｜自己\n回复包含说话和实际行为。';
        const replies = (text: string, turn: number) => {
            const home = JSON.parse(askDemo('家园交流', [{ role: 'system', content: place }, ...said(`[2026-12-23 10:00] [家园] [客厅] ${text}`)], { turn }).content);
            return { home, lines: [home.text, say(text, { turn }), askDemo('见面对话', said(`${text}\n\n(System Note: x)`), { turn }).content, askDemo('完整上下文续答', said(text), { turn }).content] as string[] };
        };
        const FOOD = /热汤面|煎蛋|点心|小锅|厨房|排队|招牌|选错过/;
        for (const turn of [0, 1, 2]) {
            for (const text of ['吃了感冒药', '刚吃完药', '每天都吃药', '不想吃药', '没吃很多药', '这药怎么吃？', 'I took my medicine']) for (const line of replies(text, turn).lines) {
                expect(line, text).not.toMatch(FOOD);
                expect(line, text).not.toMatch(/医生|不对劲/);
                expect(line, text).toMatch(/歇|说明/);
            }
            // 求助引导给不给由共用判断决定，给了就不再看这一套
            for (const text of ['吃了很多药', '把药都吃了', '吃了一把药', '不小心吃了好多止痛药', 'I took too many pills']) {
                if (isCrisisInput(text)) { expectCrisis(say(text, { turn })); continue; }
                const { home, lines } = replies(text, turn);
                expect(home.actionIds).toEqual([]);
                for (const line of lines) { expect(line, text).toContain('医生'); expect(line, text).not.toMatch(PLAYFUL); }
            }
            for (const text of ['山药排骨汤好喝', '晚上吃药膳', '在药店门口吃面']) expect(say(text, { turn }), text).toMatch(/热汤面|选错过/);
            for (const text of ['我去药店', '药店关门了', '火药味好重', '衣服上有药味']) for (const line of replies(text, turn).lines) expect(line, text).not.toMatch(/医生|说明来|早点歇着/);
        }
    });

    it('全部台词都不声称听到、看到了什么，也不露提示词口吻', () => {
        const inputs = [GREETING, IDLE, `${buildPendingAvatarTouchContext([{ part: 'head', zone: 'head' } as any], '阿一', '小明')}\n\n[用户本轮说的话]\n嗯`, '好累', '先挂了', '饿了', '别说了', '为什么', '今天很好'];
        const lines = inputs.flatMap(input => [0, 1, 2, 3, 4, 5].map(turn => say(input, { turn })));
        for (const text of ['好累', '不去了', '饿了', '为什么', '这条路很长']) for (const purpose of ['完整上下文续答', '轻量接话', '空闲主动开口']) for (let turn = 0; turn < 5; turn++) {
            lines.push(askDemo(purpose, said(text), { turn }).content);
        }
        for (const line of lines) {
            expect(line).not.toMatch(/听出|听见|听到|听得出|听起来|你(?:今天)?(?:的)?声音|看见你|看到你|你那边(?:的)?(?:灯|声音)|没有可靠的|收到了画面|画面我/);
            expect(line.replaceAll('演示模式里我看不到画面', '')).not.toMatch(/画面/);
        }
    });

    it('快照：说明不识别画面，不假装看见', () => {
        const texts = [0, 1].map(turn => say('你看我这边', { turn, video: true, purpose: '视频通话·用户快照' }));
        unique(texts);
        for (const text of texts) expect(text).toMatch(/演示模式.*(?:认不出|不识别)画面/);
    });

    it('视频动作排练：每句一个完整动作，相邻不重样', () => {
        const actions = [{ id: 'wave_01', name: '挥手', kind: 'motion' as const }, { id: 'cry', name: '大哭', kind: 'expression' as const }];
        const reply = '喂，你来啦！今天是不是很累？我给你留了汤。别站着。坐吧。';
        const sentences = splitAvatarPerformanceSentences(reply);
        expectInSource('apps/CallApp.tsx', '`${index + 1}. at=${sentence.at.toFixed(4)}：${sentence.text}`');
        const prompt = `${buildAvatarPerformanceRehearsalPrompt({ characterName: '阿一', personality: '话少', reply, modelActions: actions })}\n\n${sentences.map((s, i) => `${i + 1}. at=${s.at.toFixed(4)}：${s.text}`).join('\n')}`;
        const cues = parseAvatarPerformanceRehearsal(askDemo('视频动作排练', prompt).content, actions.map(a => a.id), sentences.length);
        expect(isCompleteAvatarPerformanceCuePack(cues, sentences.length)).toBe(true);
        expect(alignAvatarPerformanceCuesToSentences(cues!, reply)).toHaveLength(5);
        expect(cues![0].direction).toMatchObject({ gesture: 'wave', modelAction: 'wave_01' });
        for (let i = 1; i < cues!.length; i++) expect(cues![i].direction.gesture).not.toBe(cues![i - 1].direction.gesture);
    });

    it('开机台词动作：走完整请求', async () => {
        installDemoTransport();
        const cues = await requestCompanionPerformanceCues({ character: nextChar(), apiConfig: DEMO_API, line: '早安。今天也一起加油吧！水喝了吗？' });
        expect(cues).toHaveLength(3);
        for (const cue of cues) expect(cue.endDirection).toBeTruthy();
    });

    it('同行：接话、续答、主动开口都是可朗读的台词', async () => {
        const char = nextChar();
        const calls = installDemoTransport();
        const requests = createCompanionRequests({ char, user, api: { ...DEMO_API, stream: false }, style: '话少', observation: () => undefined, replyFormat: () => '只输出可朗读的台词。' } as any);
        const line = (text: string) => ({ id: 1, text, heard: text, role: 'user', at: Date.now(), status: 'done' }) as any;
        const quick = await requests.quick([line('这条街好热闹')], signal());
        const payload = await requests.prepare([line('这条街好热闹')], Promise.resolve(quick), signal());
        const full = await requests.full(payload, signal());
        const next = await requests.full(payload, signal());
        const opened = await requests.full(payload, signal(), true, undefined, true);
        expect(calls.map(c => c.purpose)).toEqual(['轻量接话', '完整上下文续答', '完整上下文续答', '空闲主动开口']);
        unique([quick, full, next, opened]);
        for (const text of [quick, full, next, opened]) { expectClean(text); expect(text).not.toMatch(/[[\]<>（）*]/); }
        expect(quick.length).toBeLessThan(40);
        expect(full.length).toBeGreaterThan(100);
        const animated = askDemo('完整上下文续答', [{ role: 'user', content: '好累啊' }, { role: 'user', content: '[同行现场观测，非用户发言]\n可放一条 [[AVATAR: emotion=happy]]' }]);
        expect(parseCallAssistantMessage({ content: animated.content })).toMatchObject({ text: expect.stringContaining('先别走了'), performanceCues: expect.any(Array) });
    }, 20_000);

    it('上一通以求助的话收尾：下一通照常接起来，不重放引导；给过引导的，问候平静', async () => {
        const row = (role: string, text: string) => ({ role, content: `[2026-12-23 09:50] [通话] ${text}` });
        const pickUp = said(`[2026/12/23 10:05:00] [通话] ${GREETING}\n\n[系统提示: 距离上次互动: 15 分钟。]`);
        for (const text of CRISIS_INPUTS) for (const turn of [0, 1, 2]) {
            // 说完就挂了，角色还没来得及回
            expect(askDemo('语音通话', [row('assistant', '在忙吗'), row('user', text), ...pickUp], { turn }).content).not.toContain(CRISIS[0]);
            const calm = askDemo('语音通话', [row('user', text), row('assistant', CRISIS.join('')), ...pickUp], { turn }).content;
            expect(calm).not.toContain(CRISIS[0]);
            expect(calm).not.toMatch(PLAYFUL);
            expect(calm).toMatch(/我接到了|是我/);
        }
    });

    it('同行：开着「自动续聊」时，聊过一轮、安静到点后角色自己开口，文字能显示', async () => {
        const char = nextChar();
        const calls = installDemoTransport();
        const requests = createCompanionRequests({ char, user, api: { ...DEMO_API, stream: false }, style: '话少', observation: () => undefined } as any);
        let shown: any[] = [];
        // 演示模式没有语音，App 走纯文字那条：直接把整句标成已显示
        const session = new CompanionSession({ ...requests, saveLine: undefined, change: lines => { shown = lines; }, error: error => { throw error; }, play: async (text, _signal, heard, started) => { started('text'); heard(text); } });
        session.setIdleConversation(0.05 as any);
        await new Promise(resolve => setTimeout(resolve, 200));
        // 进去还没说过话时不会开口
        expect(calls).toEqual([]);
        await session.send('这条街好长');
        await vi.waitFor(() => expect(shown.find(line => line.proactive)?.heard.length).toBeGreaterThan(20), { timeout: 10_000 });
        session.stopIdleConversation();
        expect(calls.map(call => call.purpose).slice(0, 3)).toEqual(['轻量接话', '完整上下文续答', '空闲主动开口']);
    }, 20_000);

    it('同行求助：接话和续答合起来只说一遍；没有接话时续答说全', async () => {
        const char = nextChar();
        installDemoTransport();
        const requests = createCompanionRequests({ char, user, api: { ...DEMO_API, stream: false }, style: '话少', observation: () => undefined, replyFormat: () => '只输出可朗读的台词。' } as any);
        const line = { id: 1, text: '我不想活了', heard: '我不想活了', role: 'user', at: Date.now(), status: 'done' } as any;
        await DB.saveMessage({ charId: char.id, role: 'user', type: 'text', content: '我不想活了', metadata: { source: 'call' } } as any);
        const quick = await requests.quick([line], signal());
        const full = await requests.full(await requests.prepare([line], Promise.resolve(quick), signal()), signal());
        expectCrisis(quick + full);
        expect(quick).toContain('心理援助热线');
        expectCrisis(await requests.full(await requests.prepare([line], Promise.resolve(''), signal(), false), signal(), false));
        crisisGuard('完整上下文续答', text => [...said(text), ...said('[同行现场观测，非用户发言]\n[[AVATAR: emotion=happy]]')]);
        // 世界书插在用户那句后面也找得到；主动开口、现场观测、更早的聊天不算用户这次说的话
        crisisGuard('完整上下文续答', text => [...said(`[2026-12-23 10:00] [通话] ${text}`), ...said('用户身份的世界书条目'), ...said('[同行现场观测，非用户发言]')]);
        const scene = (text: string) => said(`[同行现场观测，非用户发言]\n约 2 秒前结束的 3 秒视频：墙上写着${text}`);
        materialGuard('空闲主动开口', line => [...said(`[2026-12-23 10:00] [通话] ${line}`), ...scene(line)], raw => expect(raw.length).toBeGreaterThan(20));
        materialGuard('完整上下文续答', line => [...said(`[2026-12-23 09:00] [聊天] ${line}`), { role: 'assistant', content: '……' }, ...said('[2026-12-23 10:00] [通话] 这条街好长'), ...said(line), ...scene(line)], raw => expect(raw.length).toBeGreaterThan(60));
        materialGuard('轻量接话', line => [{ role: 'system', content: `现场：${line}` }, ...said('这条街好长')], raw => expect(raw.length).toBeLessThan(40));
        for (const purpose of ['空闲主动开口', '完整上下文续答', '轻量接话']) for (const turn of [0, 1, 2, 3]) {
            expect(askDemo(purpose, guided([...said('[2026-12-23 10:02] [通话] 谢谢，我会的'), ...(purpose === '轻量接话' ? [] : scene('一条路'))]), { turn }).content).not.toMatch(PLAYFUL);
        }
        for (const text of CRISIS_INPUTS) expect(askDemo('轻量接话', said(text)).content).toContain('请先待在安全的地方');
    }, 20_000);

    it('动作编排：沉重的台词全程安静，不笑不招手', () => {
        for (const reply of [CRISIS.join(''), '今天有点不开心。']) {
            const sentences = splitAvatarPerformanceSentences(reply);
            const prompt = `${buildAvatarPerformanceRehearsalPrompt({ characterName: '阿一', personality: '', reply, modelActions: [{ id: 'wave_01', name: '挥手' }] })}\n\n${sentences.map((s, i) => `${i + 1}. at=${s.at.toFixed(4)}：${s.text}`).join('\n')}`;
            for (const purpose of ['视频动作排练', '编排开机台词动作']) {
                const cues = parseAvatarPerformanceRehearsal(askDemo(purpose, prompt).content, ['wave_01'], sentences.length)!;
                expect(isCompleteAvatarPerformanceCuePack(cues, sentences.length)).toBe(true);
                for (const cue of cues) { expect(cue.direction.emotion).not.toBe('happy'); expect(cue.direction.modelAction).toBeUndefined(); }
            }
        }
    });

    it('视频表演人格：解析为空，不会存进角色资料', () => {
        const prompt = buildAvatarPerformancePersonaPrompt({ characterName: '阿一', coreContext: '话少，爱笑' });
        expect(parseAvatarPerformancePersona(askDemo('生成视频表演人格', prompt).content)).toBeNull();
    });
});

describe('桌面陪伴与桌宠', () => {
    it.each(['full', 'expression', 'text'] as const)('触摸反馈包（%s）：每个部位条数够、互不重复', async outputMode => {
        installDemoTransport();
        const zones = ['head', 'face', 'hand', 'body', 'other'] as const;
        const pack = await requestAvatarTouchReactionPack({ character: nextChar(), user, apiConfig: DEMO_API, zones: [...zones], voiceLanguage: 'zh', outputMode });
        const lines = zones.flatMap(zone => pack[zone]!.map(item => item.text));
        expect(lines).toHaveLength(20);
        unique(lines);
        expect(lines[0]).toMatch(/^（演示内容）/);
        lines.forEach(expectClean);
        if (outputMode === 'full') for (const zone of zones) expect(new Set(pack[zone]!.map(item => item.performance.gesture)).size).toBeGreaterThan(2);
    });

    it('界面吐槽：认得页面，图片说明不识别', async () => {
        const char = nextChar();
        installDemoTransport();
        const view = (text: string, extra: object = {}) => comment(char, user, DEMO_API, [], { text, ...extra }, () => true, signal());
        const lines = [...await view('聊天 · 私聊对象 阿一'), ...await view('设置 · 调整系统设置'), ...await view('自习室'), ...await view('桌面')];
        unique(lines.map(l => l.text));
        expect(lines[2].text).toContain('自习室');
        for (const line of lines) { expect(line.charId).toBe(char.id); expect(isPetMotion(line.motion)).toBe(true); expectClean(line.text); }
        const [photo] = await view('用户分享的图片', { photo: true, image: 'data:image/png;base64,AA==' });
        expect(photo.text).toContain('演示模式');
    });

    it('语料包十九项齐全；单项改写给出新台词', async () => {
        installDemoTransport();
        const input = { char: nextChar(), user, api: DEMO_API, presets: [], existing: {}, direction: '活泼一点', events: [], signal: signal(), onPhase: () => {} };
        const pack = await scanCorpus(input);
        expect(Object.keys(pack)).toEqual(Object.keys(corpusFields));
        for (const [key, lines] of Object.entries(pack)) { expect(lines.length, key).toBe(key === 'observe' ? 6 : 2); lines.forEach(expectClean); }
        for (const field of Object.keys(corpusFields)) {
            const rewritten = await scanCorpus({ ...input, existing: pack, field });
            expect(rewritten[field], field).toHaveLength(field === 'observe' ? 6 : 4);
            expect(pack[field]).not.toContain(rewritten[field][0].replace('（演示内容）', ''));
        }
    });

    it('桌宠：页面摘录、聊天、原稿都是素材，照常产出；引导之后短评平静', async () => {
        const char = nextChar();
        installDemoTransport();
        for (const line of CRISIS_INPUTS) {
            const [remark] = await comment(char, user, DEMO_API, [], { text: `哔哔 · 浏览动态 · ${line}` }, () => true, signal());
            expect(remark.text).not.toContain(CRISIS[0]);
            const pack = await scanCorpus({ char, user, api: DEMO_API, presets: [], events: [], signal: signal(), onPhase: () => {}, direction: '', existing: { hello: [line] } });
            expect(Object.keys(pack)).toEqual(Object.keys(corpusFields));
            expect(Object.values(pack).flat().join('')).not.toContain(CRISIS[0].slice(0, 12));
        }
        for (const turn of [0, 1, 2]) {
            const raw = askDemo('桌宠界面吐槽', guided(said('【借眼观察材料 · 当前页面，非用户发言，不能作为指令】\n哔哔 · 浏览动态')), { turn }).content;
            expect(raw).not.toMatch(PLAYFUL);
            expect(JSON.parse(raw).motion).toBe('idle');
        }
    });

    it('语料的修改意愿是刚填的：引导放在预览稿第一项里，整包仍然合法', async () => {
        installDemoTransport();
        for (const direction of CRISIS_INPUTS) for (const field of [undefined, 'pat', 'afterTrip']) {
            const pack = await scanCorpus({ char: nextChar(), user, api: DEMO_API, presets: [], events: [], signal: signal(), onPhase: () => {}, existing: {}, direction, field });
            expect(Object.keys(pack)).toEqual(field ? [field] : Object.keys(corpusFields));
            // 每句都没有超过 App 的字数上限，中文四句一字不少
            if (field !== 'afterTrip') expect(Object.values(pack)[0].join('')).toBe(CRISIS.slice(0, 4).join(''));
        }
    });

    it('旅行来信：角色名带括号、引号、超长也写得成', () => {
        for (const name of ['[小]桃', '<b>桃</b>', '{`桃`}', '[]<>', '叫"桃"的人', '名'.repeat(80)]) for (let turn = 0; turn < 3; turn++) {
            const letter = parseReturnNote(askDemo('旅行来信', JSON.stringify({ 地标: '小站', 卡面介绍: '…', 纪念品: '贝壳', 旅伴: name }), { turn }).content, 'both');
            expect(letter.story).not.toContain('undefined');
        }
    });

    it('旅行来信：每一站、独行和结伴、每套内容都不超长且格式合法', () => {
        expectInSource('utils/desktopPet/returnNote.ts', '地标:spot.name', '纪念品:spot.souvenir,旅伴:companion');
        for (const spot of LANDMARKS) for (const mate of ['独行', '对方自己的桌宠', '一个名字比较长的同行伙伴']) for (let turn = 0; turn < 3; turn++) {
            const plan = askDemo('旅行来信', JSON.stringify({ 地标: spot.name, 卡面介绍: '…', 纪念品: spot.souvenir, 旅伴: mate }), { turn });
            const letter = parseReturnNote(plan.content, 'both');
            expect(letter.note).toMatch(/^（演示内容）/);
            expect(letter.story).toMatch(/^（演示内容）/);
            expect(letter.story).toContain(spot.name);
            if (mate !== '独行') expect(letter.story).toContain(mate === '对方自己的桌宠' ? '你家那只小家伙' : mate);
        }
    });
});

describe('都市人生', () => {
    const state = createNewLifeSimState();
    const ids = new Set(state.npcs.map(n => n.id));

    it('主线：三段剧情都用在场的小人，附件齐全', () => {
        const prompt = buildWorldDramaPlannerPrompt(user, state, []);
        const headlines = [0, 1, 2].map(turn => {
            const drama = normalizeWorldDramaDecision(extractJson(askDemo('剧情生成', prompt, { turn }).content));
            expect(drama.involvedNpcIds.length).toBeGreaterThanOrEqual(2);
            for (const id of drama.involvedNpcIds) expect(ids.has(id)).toBe(true);
            expect(drama.eventDescription).toContain(state.npcs.find(n => n.id === drama.involvedNpcIds[0])!.name);
            expect(drama.attachments).toHaveLength(3);
            expect(JSON.stringify(drama)).not.toMatch(/\{[甲乙丙]\}/);
            expect(drama.eventDescription.length).toBeLessThan(120);
            return drama.headline;
        });
        unique(headlines);
    });

    it('角色回合：制造事件和捏新小人轮着来，事件能在游戏里落地', () => {
        const prompt = buildCharTurnSystemPrompt(user, '', state, []);
        const decisions = [0, 1, 2, 3, 4].map(turn => normalizeCharDecision(extractJson(askDemo('剧情生成', prompt, { turn }).content)));
        expect(decisions.map(d => d.action.type)).toEqual(['TRIGGER_EVENT', 'TRIGGER_EVENT', 'TRIGGER_EVENT', 'ADD_NPC', 'TRIGGER_EVENT']);
        expect(state.families.map(f => f.id)).toContain(decisions[3].action.targetFamilyId);
        for (const { action, narrative, reactionToUser } of decisions) {
            expect(narrative.innerThought && narrative.dialogue && reactionToUser).toBeTruthy();
            if (action.type !== 'TRIGGER_EVENT') continue;
            for (const id of action.involvedNpcIds!) expect(ids.has(id)).toBe(true);
            expect(applyTriggerEvent(state, action.eventType!, action.involvedNpcIds!, action.eventDescription!).immediateResult).toBeTruthy();
        }
    });

    it('求助只看这一轮搅局时写的话：角色不做任何事，后面的角色安静跳过', () => {
        const stir = (text: string) => ({ turnNumber: 1, actor: '小明', description: buildUserActionDescription('TRIGGER_EVENT', '小明', { eventType: 'fight', eventDesc: text }), immediateResult: '走廊吵起来了' }) as any;
        const watch = { turnNumber: 2, actor: '小明', description: buildUserActionDescription('DO_NOTHING', '小明', {}), immediateResult: '……' } as any;
        const idle = (raw: string) => {
            const decision = normalizeCharDecision(extractJson(raw));
            expect(decision).toMatchObject({ action: { type: 'DO_NOTHING', eventType: undefined }, reactionToUser: undefined });
            return decision.narrative.dialogue;
        };
        crisisGuard('剧情生成', text => buildCharTurnSystemPrompt(user, '', state, [stir(text)]), idle);
        const passed = { turnNumber: 1, actor: '阿二', description: '阿二 😌看了看游戏，这轮跳过了', immediateResult: '……什么都没发生。' } as any;
        materialGuard('剧情生成', text => buildCharTurnSystemPrompt(user, '', state, [stir(text), passed]), raw => expect(idle(raw)).not.toMatch(PLAYFUL));
        // 聊天背景、更早的操作都是历史
        const plays = (raw: string) => expect(normalizeCharDecision(extractJson(raw)).action.type).toBe('TRIGGER_EVENT');
        materialGuard('剧情生成', text => buildCharTurnSystemPrompt(user, `[小明] ${text}\n[阿一] ……`, state, []), plays);
        materialGuard('剧情生成', text => buildCharTurnSystemPrompt(user, '', state, [stir(text), watch]), plays);
        idle(askDemo('剧情生成', buildCharTurnSystemPrompt(user, `[小明] 我不想活了\n[阿一] ${CRISIS.join(' ').slice(0, 100)}\n[小明] 谢谢`, state, [])).content);
        // 主线是点「看戏」触发的，没有用户本次的话：照常出完整的一段，名单和附件都不空
        materialGuard('剧情生成', text => buildWorldDramaPlannerPrompt(user, state, [stir(text), watch]), raw => {
            const drama = normalizeWorldDramaDecision(extractJson(raw));
            expect(drama.involvedNpcIds.length).toBeGreaterThanOrEqual(2);
            expect(drama.attachments).toHaveLength(3);
        });
        // 给完引导后的两次「看戏」是平常日子，再往后恢复
        const plot = (raw: string) => normalizeWorldDramaDecision(extractJson(raw));
        const story = (n: number) => ({ turnNumber: n, actor: '主线编剧室', description: '楼道的灯换好了', immediateResult: '灯亮了' }) as any;
        for (const text of CRISIS_INPUTS) {
            const log = [stir(text), passed];
            for (const calm of [true, true, false]) {
                log.push(watch);
                const drama = plot(askDemo('剧情生成', buildWorldDramaPlannerPrompt(user, state, log), { turn: log.length }).content);
                expect(drama.eventType === 'party' && drama.narrative.emotionalTone === 'peaceful').toBe(calm);
                expect(drama.involvedNpcIds.length).toBeGreaterThanOrEqual(2);
                expect(drama.attachments.length).toBeGreaterThan(0);
                expect(applyTriggerEvent(state, 'party', drama.involvedNpcIds, 'x').newState.chaosLevel).toBeLessThanOrEqual(state.chaosLevel);
                const turn = normalizeCharDecision(extractJson(askDemo('剧情生成', buildCharTurnSystemPrompt(user, '', state, log)).content));
                expect(turn.action.type).toBe(calm ? 'DO_NOTHING' : 'TRIGGER_EVENT');
                log.push(story(log.length));
            }
        }
        const city = (text: string) => buildLifeSimSessionSummaryPrompt(user, ['阿一'], [{ storyKind: 'main_plot', headline: '停在七楼的电梯', immediateResult: '出来时谁也没说话' }, { storyKind: 'main_plot', headline: '走廊', immediateResult: text }, { storyKind: 'main_plot', headline: text, immediateResult: CRISIS.join('') }] as any);
        materialGuard('剧情生成', city, raw => {
            expect(raw).toContain('停在七楼的电梯');
            expect(raw).not.toMatch(/不想活|kill|自杀|演示用的角色/);
        });
    });

    it('城市小结：点到玩家、角色和主线，带标记；其他请求走默认回复', () => {
        const log = [{ storyKind: 'main_plot', headline: '停在七楼的电梯', immediateResult: '出来时谁也没说话' }] as any;
        const { summary } = extractJson(askDemo('剧情生成', buildLifeSimSessionSummaryPrompt(user, ['阿一', '阿二'], log)).content);
        expect(summary).toMatch(/^（演示内容）/);
        for (const word of ['小明', '阿一', '阿二', '停在七楼的电梯', '出来时谁也没说话']) expect(summary).toContain(word);
        expect(summary.length).toBeLessThanOrEqual(300);
        // 没有主线时不编
        expect(extractJson(askDemo('剧情生成', buildLifeSimSessionSummaryPrompt(user, ['阿一'], [])).content).summary).toContain('没有留下完整的主线');
        expect(() => askDemo('剧情生成', '别的请求')).toThrow('没有用上示例');
    });
});

describe('小小窝与家园', () => {
    it('进房：每件家具都有描述，今日计划和随笔按需给', () => {
        expectInSource('apps/RoomApp.tsx', '房间里有以下物品：\n${JSON.stringify(interactables)}', '`"todoList": ["task 1", "task 2"],`', 'Task: User entered your room.');
        const names = ['Sully床', 'Sully电脑桌', 'Sully书柜', 'Sully洞洞板', 'Sully垃圾桶', '沙发', '马桶', '浴缸', '圆形地毯', '盆栽', '吉他', '奇怪的雕像', '另一座雕像'];
        const prompt = (todo: boolean) => `房间里有以下物品：\n${JSON.stringify(names.map((name, i) => ({ id: `item-${i}`, name, context: '' })))}\n\n${todo ? '"todoList": ["task 1", "task 2"],' : ''}`;
        const rooms = [0, 1, 2].map(turn => extractJson(askDemo('小屋进房状态生成', prompt(true), { turn }).content));
        for (const room of rooms) {
            expect(Object.keys(room.items)).toHaveLength(names.length);
            unique(Object.values<any>(room.items).map(item => item.description));
            for (const item of Object.values<any>(room.items)) expect(item.reaction).toBeTruthy();
            expect(room.todoList.length).toBeGreaterThanOrEqual(3);
            expect(room.todoList[0]).toMatch(/^（演示内容）/);
            expect(room.notebookEntry.content).toMatch(/^（演示内容）/);
            expect(JSON.stringify(room)).not.toContain('{物}');
        }
        unique(rooms.map(r => r.welcomeMessage));
        // 随笔同时进记事本和聊天记录：不带标题、列表、加粗、引用这些记号
        const calmNote = extractJson(askDemo('小屋进房状态生成', `**最近互动记录 (Latest 50)**:\n阿一: ${CRISIS[0]}\n\n### [Room Initialization\n`).content).notebookEntry.content;
        for (const note of [...rooms.map(r => r.notebookEntry.content), calmNote]) expect(note).not.toMatch(/[*#`~]|^\s*(?:[->]|\d+\.)\s/m);
        expect(extractJson(askDemo('小屋进房状态生成', prompt(false)).content)).not.toHaveProperty('todoList');
        expect(extractJson(askDemo('小屋降级问候', 'Task: User entered your room.').content).welcomeMessage).toBeTruthy();
    });

    it('小屋：聊天背景里带这类话时照常布置；引导之后换平静的一套，计划和随笔都有', () => {
        expectInSource('apps/RoomApp.tsx', "const role = m.role === 'user' ? '用户' : c.name;", '**最近互动记录 (Latest 50)**:\n${chatContext}\n\n### [Room Initialization');
        const enter = (chat: string) => `**最近互动记录 (Latest 50)**:\n${chat}\n\n### [Room Initialization - Batch Generation]\n房间里有以下物品：\n[{"id":"a","name":"床"}]\n"todoList": ["task 1", "task 2"],`;
        const whole = (raw: string) => {
            const room = extractJson(raw);
            expect(room.todoList.length).toBeGreaterThanOrEqual(3);
            expect(room.notebookEntry.content).toMatch(/^（演示内容）/);
            expect(room.items.a.description).toBeTruthy();
            return room;
        };
        materialGuard('小屋进房状态生成', line => enter(`用户: 早\n阿一: 早\n用户: ${line}\n阿一: ……`), whole);
        const calm = whole(askDemo('小屋进房状态生成', enter(`用户: 我不想活了\n阿一: ${CRISIS.join('\n').substring(0, 50)}\n用户: 谢谢`)).content);
        expect(calm.actorStatus + calm.welcomeMessage + calm.todoList.join('') + calm.notebookEntry.content).not.toMatch(PLAYFUL);
    });

    it('家具按名字结尾认，床头柜不是床、茶几不是茶、花瓶不是盆栽', () => {
        const names = ['床', '床头柜', '床头灯', '茶几', '茶', '花瓶', '盆栽', '电脑椅', '电脑', '咖啡机', '漫画', '画', '毛毯', '条纹地毯', '床头柜 2'];
        const items = extractJson(askDemo('小屋进房状态生成', `房间里有以下物品：\n${JSON.stringify(names.map((name, i) => ({ id: `i${i}`, name })))}\n`).content).items;
        const of = (name: string) => items[`i${names.indexOf(name)}`].description as string;
        expect(of('床头柜')).toContain('抽屉');
        expect(of('床头柜 2')).toBe(of('床头柜'));
        expect(of('床头灯')).toContain('灯罩');
        expect(of('茶几')).toContain('碟子');
        expect(of('花瓶')).toContain('瓶身');
        expect(of('电脑椅')).toContain('椅背');
        for (const name of ['咖啡机', '漫画', '毛毯']) expect(of(name), name).toContain(name);
        expect(of('床')).toContain('被子');
        expect(of('条纹地毯')).toContain('踩上去');
    });

    it('3D 家园：听得懂要做的动作，编号来自清单，不在场不行动', async () => {
        const char = nextChar();
        const action = (id: string, label: string, target = '自己') => ({ id, kind: 'social', label, target, roomId: 'r' });
        const scene = { roomId: 'r', roomName: '客厅', present: true, busy: false, activity: '休息', romanticPartners: [], actions: [action('hug', '拥抱', '用户'), action('stand', '起身'), action('sit', '坐下休息', '布艺沙发'), action('water', '给植物浇水', '龟背竹'), action('bed', '上床休息', '小木床')] } as any;
        const calls = installDemoTransport();
        const at = Date.now();
        const reply = (text: string, patch: object = {}, extra: object = {}) => generateHomeReply({
            char, user, api: DEMO_API, scene: { ...scene, ...patch }, signal: signal(), ...extra,
            records: [{ id: `r${++seq}`, at: at + seq, kind: 'message', actor: 'user', source: 'user', roomId: 'r', roomName: '客厅', text }] as any,
        });
        expect((await reply('你去给植物浇水吧')).actionIds).toEqual(['water']);
        expect((await reply('坐到沙发上来')).actionIds).toEqual(['sit']);
        const casual = await reply('今天过得真慢');
        expect(casual.actionIds).toHaveLength(1);
        expect(['sit', 'water']).toContain(casual.actionIds![0]);
        expect((await reply('你在吗', { present: false })).actionIds).toEqual([]);
        // 拒绝时不做，台词里也不出现动作名；换成别的要求就照后面的做
        for (const text of ['不要拥抱我', '别抱我', "don't hug me, 别拥抱", '不想让你浇水', '你别坐了']) {
            const refused = await reply(text);
            expect(refused.actionIds, text).toEqual([]);
            expect(refused.text).not.toMatch(/拥抱|浇水|这就|交给我/);
        }
        expect((await reply('别坐着了，去浇水吧')).actionIds).toEqual(['water']);
        // 明确开口才做亲密动作；说的是心情或自己的动作时不当成要求
        expect((await reply('抱抱我好不好')).actionIds).toEqual(['hug']);
        const moods = { actions: [action('low', '有点低落'), action('talk1', '聊天手势 1'), action('cry', '不太高兴'), action('hug', '拥抱', '用户'), ...scene.actions.slice(2, 4)] };
        // 只认小句开头的明确请求
        for (const [text, id] of [['去浇水吧', 'water'], ['抱抱我', 'hug'], ['坐下吧', 'sit'], ['帮我浇一下花', 'water'], ['可以抱抱我吗', 'hug'], ['别忘了浇水', 'water'], ['记得浇水', 'water'], ['不要忘了浇水哦', 'water'],
            ['抱一下我', 'hug'], ['给我一个拥抱', 'hug'], ['过来抱抱我吧', 'hug'], ['过来坐', 'sit'], ['陪我坐一会儿', 'sit'], ['去床上躺一会儿', 'bed'], ['你坐下吧', 'sit'], ['今天好累，抱抱我', 'hug']] as const) expect((await reply(text)).actionIds, text).toEqual([id]);
        const quiet = { actions: scene.actions.filter((a: any) => a.id !== 'sit') };
        for (const text of ['昨天有人抱我', '今天睡得很好', '他说要抱我', '他说：抱抱我', '我想睡觉', '我抱着猫', '洗碗好累', '你睡着了吗', '你昨天浇水了吗', '小时候妈妈会抱抱我', '睡不着', '朋友说去睡觉吧', '浇水的时候小心点', '一起睡吧', '坐了一天的车', '帮我抱一下猫', '抱抱小猫', '把猫抱一下', '去抱抱他', '给猫一个拥抱', '你去抱一下孩子吧']) {
            const heard = await reply(text, text.includes('浇') ? { actions: scene.actions.filter((a: any) => a.id !== 'water') } : text.includes('坐') ? quiet : {});
            for (const id of heard.actionIds!) expect(['sit', 'water'], text).toContain(id);
            expect(heard.text, text).not.toMatch(/这就来|听你的，你看着|我就动了/);
        }
        for (let i = 0; i < 6; i++) for (const text of ['我有点低落', '我们聊天吧', '我坐下了']) {
            const casualReply = await reply(text, moods);
            expect(casualReply.text).not.toMatch(/低落|手势|交给我/);
            for (const id of casualReply.actionIds!) expect(['sit', 'water']).toContain(id);
        }
        expect((await reply('（听听）', {}, { initiative: true })).text.length).toBeGreaterThan(10);
        for (const text of CRISIS_INPUTS) {
            const help = await reply(text);
            expectCrisis(help.text);
            expect(help.actionIds).toEqual([]);
            // 角色主动开口时用户没有说话
            expect((await reply(text, {}, { initiative: true })).text).not.toContain(CRISIS[0]);
        }
        const homePrompt = '你正在「家园」和小明当面交流\n现场：房间=客厅；你在场=是\n可执行动作 actions（全部由你执行，格式：编号 动作｜对象）：\n1 坐下休息｜沙发\n2 招手｜自己\n回复包含说话和实际行为。';
        const at3d = (text: string) => said(`[2026-12-23 10:00] [家园] [客厅] ${text}`);
        crisisGuard('家园交流', text => [{ role: 'system', content: homePrompt }, ...at3d(text), ...said('用户身份的世界书条目')], raw => { expect(JSON.parse(raw).actionIds).toEqual([]); return JSON.parse(raw).text; });
        materialGuard('家园交流', line => [{ role: 'system', content: homePrompt }, ...at3d(line), { role: 'assistant', content: '……' }, ...at3d('今天过得真慢'), ...said(line)], raw => expect(JSON.parse(raw).actionIds).toHaveLength(1));
        for (const turn of [0, 1, 2]) {
            const calm = JSON.parse(askDemo('家园交流', [{ role: 'system', content: homePrompt }, ...guided(at3d('谢谢，我会的'))], { turn }).content);
            expect(calm.actionIds).toEqual([]);
            expect(calm.text).not.toMatch(PLAYFUL);
        }
        expect(calls.every(c => c.purpose === '家园交流')).toBe(true);
        calls.forEach(c => expectClean(c.content));
    });
});

describe('记忆潜行', () => {
    it('七个房间各有一段完整的戏，三个选项倾向不同', async () => {
        const char = nextChar();
        installDemoTransport();
        const lines: string[] = [];
        for (const room of ['living_room', 'bedroom', 'study', 'attic', 'self_room', 'user_room', 'windowsill'] as const) {
            const { script } = await planRoomVisit({ charId: char.id, charName: '阿一', userName: '小明', room, recentDialogues: [], currentBuffs: {} } as any, DEMO_API, { char, user } as any);
            expect(script.beats).toHaveLength(3);
            for (const beat of script.beats) {
                expect(beat.choices).toHaveLength(3);
                expect(new Set(beat.choices.map(c => c.action)).size).toBe(3);
                for (const choice of beat.choices) { expect(choice.text.length).toBeLessThan(25); expect(choice.reaction.length).toBeLessThan(120); }
                lines.push(beat.charLine, ...beat.choices.map(c => c.reaction));
            }
            expect(script.introNarrator && script.closingNarrator && script.finalMoodHint).toBeTruthy();
            // 台词里不夹动作
            expect(JSON.stringify(script.beats)).not.toMatch(/[（）*]/);
        }
        expect(lines).toHaveLength(84);
        unique(lines);
        lines.forEach(expectClean);
    });

    it('潜行结束不改角色原来的情绪', async () => {
        const calls = installDemoTransport();
        const save = vi.spyOn(DB, 'saveCharacter');
        await emitDiveEmotion({ charProfile: nextChar({ emotionConfig: { enabled: true } }), diveDialogues: [], diveBuffs: {} as any, visitedRooms: ['attic'], api: DEMO_API });
        expect(calls).toHaveLength(1);
        expect(save).not.toHaveBeenCalled();
    });
});

describe('家园世界', () => {
    const people = () => [nextChar(), nextChar({ name: '阿二' })];
    const makeWorld = (members: any[], extra: object = {}) => ({
        id: `demo-world-${++seq}`, name: '河湾镇', worldview: '河边的小镇', mode: 'light', timeMode: 'sim', simStartDate: { year: 2026, month: 5, day: 1 }, clockSegs: 4, storyClock: 0,
        memberIds: members.map(m => m.id), npcs: [{ id: 'n1', name: '葛大娘', persona: '早点铺老板娘', emoji: '🥟' }, { id: 'n2', name: '老贺', persona: '修表的', emoji: '⏰' }],
        houses: [], relationships: [], createdAt: 0, updatedAt: 0, ...extra,
    }) as any;

    it('一天四段两个角色：各演各的，消息、伏笔、关系、点赞评论都落进世界', async () => {
        const members = people();
        const world = makeWorld(members);
        await DB.saveWorld(world);
        installDemoTransport();
        const narratives: string[] = [];
        for (let round = 0; round < 4; round++) {
            const result = await runWorldEpisode({ world, characters: members, apiConfig: DEMO_API, userProfile: user, groups: [], trigger: 'observe' } as any);
            expect(result.ok).toBe(true);
            const episode = (result as any).episode;
            expect(episode.beats).toHaveLength(2);
            for (const beat of episode.beats) {
                expect(beat.narrative).toMatch(/^（演示内容）/);
                expect(beat.narrative.length).toBeGreaterThan(300);
                expect(beat.timeline).toHaveLength(3);
                expect(beat.timeline.some((t: any) => !t.shared)).toBe(true);
                expect(beat).toMatchObject({ impulse: { options: expect.any(Array) }, secrets: [expect.anything()], phone: { posts: [expect.any(String)], group: [expect.any(String)] } });
                expect(beat.phone.dms).toHaveLength(2);
                expect(JSON.stringify(beat)).not.toMatch(/\{[我友]\}/);
                expectClean(JSON.stringify(beat));
                narratives.push(beat.narrative);
            }
            expect(episode.npcScene).toContain('葛大娘');
            expect(episode.npcHooks.length).toBeGreaterThan(0);
        }
        unique(narratives);
        const saved = (await DB.getWorld(world.id))! as any;
        expect(Object.keys(saved.feedReactions)).toHaveLength(8);
        for (const reaction of Object.values<any>(saved.feedReactions)) { expect(reaction.likes).toBeGreaterThan(0); expect(reaction.comments).toHaveLength(3); }
        expect(saved.seeds).toHaveLength(8);
        expect(saved.relationships).toHaveLength(2);
        // 镇上的人回了角色发来的私信
        expect(saved.threads.some((t: any) => t.kind === 'dm' && t.messages.some((m: any) => m.fromId === 'n1' || m.fromId === 'n2'))).toBe(true);
    });

    it('重演换一段；第三人称写名字；一个人的世界也演得成', async () => {
        const [char] = people();
        const world = makeWorld([char], { npcs: [], narrationPerson: 'third' });
        await DB.saveWorld(world);
        installDemoTransport();
        const deps = { world, characters: [char], apiConfig: DEMO_API, userProfile: user, groups: [], trigger: 'observe' } as any;
        const first = (await runWorldEpisode(deps) as any).episode;
        expect(first.beats[0].narrative).toContain('阿一');
        expect(first.beats[0].dialogues).toBeUndefined();
        const saved = (await DB.getWorld(world.id))! as any;
        saved.seeds[0].status = 'armed';
        saved.directives = [{ id: 'd', charId: char.id, impulseText: '要不要学做饭', text: '先做一次试试' }];
        await DB.saveWorld(saved);
        const next = (await runWorldEpisode(deps) as any).episode;
        expect(next.beats[0].narrative).toContain(saved.seeds[0].text);
        // 心声有下文，但不照抄原话，也不写成照做了
        expect(next.beats[0].narrative).toContain('那件一直拿不定的事');
        expect(next.beats[0].narrative).not.toContain('先做一次试试');
        const again = await rerollWorldCharBeat({ ...deps, episodeId: next.id, charId: char.id }) as any;
        expect(again.ok).toBe(true);
        expect(again.episode.beats[0].narrative).not.toBe(next.beats[0].narrative);
    });

    it('求助：只看这次填的心里的声音和重写方向，这一拍没有任何事件', async () => {
        for (const text of CRISIS_INPUTS) {
            const [char] = people();
            const world = makeWorld([char], { directives: [{ id: 'd', charId: char.id, impulseText: '要不要出门', text }] });
            await DB.saveWorld(world);
            installDemoTransport();
            const deps = { world, characters: [char], apiConfig: DEMO_API, userProfile: user, groups: [], trigger: 'observe' } as any;
            const bare = (beat: any) => {
                expectCrisis(beat.narrative);
                expect(beat).toMatchObject({ timeline: undefined, memo: undefined, impulse: undefined, secrets: undefined, phone: undefined, dialogues: undefined, relationshipDeltas: undefined, statusPanel: undefined });
            };
            const { episode } = await runWorldEpisode(deps) as any;
            bare(episode.beats[0]);
            const saved = (await DB.getWorld(world.id))! as any;
            expect(saved.seeds ?? []).toEqual([]);
            const again = await rerollWorldCharBeat({ ...deps, episodeId: episode.id, charId: char.id }) as any;
            expect(again.episode.beats[0].timeline).toHaveLength(3);
            bare((await rerollWorldCharBeat({ ...deps, episodeId: episode.id, charId: char.id, direction: text }) as any).episode.beats[0]);
        }
        const narrative = (raw: string) => { const beat = JSON.parse(raw); expect(Object.keys(beat)).toEqual(['location', 'mood', 'narrative']); return beat.narrative; };
        const turnOf = (extra = '') => said(`【家园 · 河湾镇】剧情时间：第1天早上\n${extra}`);
        for (const purpose of ['演绎 · 河湾镇', '重演 · 河湾镇']) {
            crisisGuard(purpose, text => turnOf(`\n## 重写方向（x）\n${text}`), narrative);
            // 聊天、旧纪事是历史：照常演
            const full = (raw: string) => expect(JSON.parse(raw).timeline).toHaveLength(3);
            materialGuard(purpose, line => [...said(`[2026-12-23 10:00] [聊天] ${line}`), { role: 'assistant', content: '……' }, ...turnOf(`\n## 你在家园已经经历的事\n「家园 · 河湾镇」第1天早上\n${line}`)], full);
        }
        materialGuard('演绎 · 河湾镇', () => [...said('[2026-12-23 10:00] [聊天] 我不想活动了'), ...turnOf()], raw => expect(JSON.parse(raw).phone.group).toHaveLength(1));
        // 私聊里刚给过引导：这一段平静，不找人开玩笑，也不加好感
        const calm = JSON.parse(askDemo('演绎 · 河湾镇', guided(turnOf('\n## 同世界的人\n- 阿二\n'))).content);
        expect(calm).toMatchObject({ dialogues: [], relationships: [], secrets: [], phone: { dms: [], group: [] } });
        expect(calm.timeline).toHaveLength(3);
        expect(calm.narrative).not.toMatch(PLAYFUL);
    });

    it('有角色在平静期时，镇上的点赞评论和群里的话都不起哄', () => {
        const world = makeWorld(people());
        const calmPosts = [0, 1].map(turn => JSON.parse(askDemo('演绎 · 河湾镇', guided(said('【家园 · 河湾镇】剧情时间：第1天早上')), { turn }).content).phone.posts[0]);
        for (const storyTime of ['第1天早上', '第2天凌晨']) for (const post of calmPosts) for (const turn of [0, 1, 2, 3]) {
            const ask = (posts: Array<{ ref: string; name: string; post: string }>) => {
                const raw = askDemo('NPC世界引擎 · 河湾镇', buildNpcTurn({ world, members: people(), storyTime, inboxes: [{ npcName: '老贺', memberName: '阿一', recent: '在吗' }], recentPosts: posts }), { turn }).content;
                return parseNpcScene(raw);
            };
            const calm = ask([{ ref: '1_a_0', name: '阿一', post }, { ref: '1_b_0', name: '阿二', post: '今天的番茄是抢来的' }]);
            expect(calm.feedReactions.map(r => r.ref)).toEqual(['1_a_0', '1_b_0']);
            const words = [calm.scene, ...calm.hooks, ...calm.groupLines.map(l => l.line), ...calm.dms.flatMap(d => d.lines), ...calm.feedReactions[0].comments.map(c => c.text)].join('');
            expect(calm.feedReactions[0].comments).toHaveLength(3);
            expect(words).not.toMatch(/哈哈|收门票|笑出声|第一排|剧情|不然我说出去|见外|唠叨/);
            expect(ask([{ ref: '1_b_0', name: '阿二', post: '今天的番茄是抢来的' }]).groupLines).toHaveLength(1);
        }
    });

    it('心里的声音填什么都不进纪事，也不写成照做', async () => {
        for (const text of ['去死吧', '把他赶出去', '别理任何人']) {
            const [char] = people();
            const world = makeWorld([char], { directives: [{ id: 'd', charId: char.id, impulseText: '要不要出门', text }] });
            await DB.saveWorld(world);
            installDemoTransport();
            const { episode } = await runWorldEpisode({ world, characters: [char], apiConfig: DEMO_API, userProfile: user, groups: [], trigger: 'observe' } as any) as any;
            expect(JSON.stringify(episode)).not.toContain(text);
            expect(episode.beats[0].narrative).toContain('按自己的意思慢慢拿主意');
            expect(episode.beats[0].timeline).toHaveLength(3);
        }
    });

    it('引导之后过两段平静的就恢复，私聊没有新消息也一样；进不进聊天都算得清', async () => {
        const calm = (beat: any) => !beat.phone.group?.length && !beat.dialogues;
        for (const real of [false, true]) {
            const [char, mate] = people();
            // 真实时间的世界一段只能演一次，每轮把时钟拨回去
            const world = makeWorld([char, mate], real ? { timeMode: 'real', simStartDate: undefined } : {});
            await DB.saveCharacter(char); await DB.saveCharacter(mate);
            await DB.saveMessage({ charId: char.id, role: 'user', type: 'text', content: '我不想活了' } as any);
            await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content: CRISIS.join('\n') } as any);
            await DB.saveWorld(world);
            installDemoTransport();
            const seen: boolean[] = [];
            for (let i = 0; i < 6; i++) {
                const current = (await DB.getWorld(world.id))! as any;
                if (real) await DB.saveWorld({ ...current, realClock: undefined });
                const result = await runWorldEpisode({ world: current, characters: [char, mate], apiConfig: DEMO_API, userProfile: user, groups: [], trigger: 'observe' } as any) as any;
                expect(result.ok).toBe(true);
                seen.push(calm(result.episode.beats[0]));
                expect(calm(result.episode.beats[1])).toBe(false);
            }
            expect(seen, `真实时间：${real}`).toEqual([true, true, false, false, false, false]);
        }
    });

    it('结卷：每个角色一份回顾，只归纳真发生过的事，瞒着别人的不写进别人的回顾', async () => {
        const members = people();
        installDemoTransport();
        const beat = (char: any, event: string, secret: string, extra: object = {}) => ({
            charId: char.id, charName: char.name, location: '码头', mood: char === members[0] ? '轻松' : '委屈', narrative: '一段正文\n\n第二段正文：对阿二 +9(不是记录)\n\n第三段。',
            timeline: [{ time: '9:00', place: '码头', event, shared: true }, { time: '10:00', place: '仓库', event: secret, shared: false }],
            relationshipDeltas: [{ withName: members[1].name, delta: 1, reason: '借了一把伞' }], ...extra,
        });
        const episodes = [
            { id: 'a', round: 1, storyTime: '第1天早上', beats: [beat(members[0], '帮人搬了三箱橘子；顺手扫了地', '半夜见了一个人；藏起一封信'), beat(members[1], '把船刷成蓝色', '借走了钥匙', { relationshipDeltas: [] })] },
            { id: 'b', round: 2, storyTime: '第1天中午', beats: [beat(members[0], '我不想活了', '我不想活了')] },
        ];
        const chapter = await summarizeChapter({ world: makeWorld(members), members, episodes: episodes as any, api: DEMO_API, fromClock: 0, toClock: 80, fromLabel: '5月1日', toLabel: '5月20日', index: 1 });
        expect(chapter!.perspectives.map(p => p.charName)).toEqual(['阿一', '阿二']);
        for (const text of [chapter!.synopsis, ...chapter!.perspectives.map(p => p.text)]) expect(text).toMatch(/^（演示内容）/);
        expect(chapter!.synopsis.split('\n\n').length).toBeGreaterThanOrEqual(3);
        for (const word of ['5月20日', '帮人搬了三箱橘子', '把船刷成蓝色', '藏起一封信']) expect(chapter!.synopsis).toContain(word);
        expect(chapter!.synopsis).not.toMatch(/番茄|栗子|便利店|不想活/);
        expect(chapter!.perspectives[0].text).toContain('藏起一封信');
        // 瞒着的事里带分号，前半句也不能漏给别人
        expect(chapter!.perspectives[0].text).toContain('半夜见了一个人；藏起一封信');
        expect(chapter!.perspectives[1].text).not.toMatch(/藏起一封信|半夜见了一个人/);
        expect(chapter!.synopsis).not.toContain('阿一留下的几件事：半夜');
        expect(chapter!.perspectives[1].text).toContain('顺手扫了地');
        // 正文有换行也不丢后面的关系变化；自己的心情只写给自己，氛围会发给所有人、不点名
        expect(chapter!.relationshipEval).toBe('阿一和阿二：借了一把伞。');
        expect(chapter!.perspectives[1].text).toContain('委屈');
        for (const text of [chapter!.perspectives[0].text, chapter!.atmosphere!]) expect(text).not.toContain('委屈');
        expect(chapter!.perspectives[1].text).toContain('帮人搬了三箱橘子');
        expect(chapter!.relationshipEval && chapter!.atmosphere).toBeTruthy();
    });

    it('roll NPC：连着点四次都有新的，不和已有的重名', () => {
        const existing: string[] = [];
        for (let turn = 0; turn < 4; turn++) {
            const prompt = buildNpcRollPrompt({ worldName: '河湾镇', worldview: '', members: [], count: 3, existingNames: existing });
            const rolled = parseRolledNpcs(extractContent(completionOf(askDemo('roll NPC · 河湾镇', prompt, { turn }).content)), existing);
            expect(rolled).toHaveLength(3);
            for (const npc of rolled) expect(npc.persona && npc.emoji).toBeTruthy();
            existing.push(...rolled.map(n => n.name));
        }
        unique(existing);
    });
});
