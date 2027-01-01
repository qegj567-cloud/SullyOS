import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasUnansweredUserTurn, withChatContinuation } from '../../../../utils/chatContinuation';
import { buildChatRerollPrompt } from '../../../../utils/chatRerollPrompt';
import { buildChatRequestPayload } from '../../../../utils/chatRequestPayload';
import { applyAssistantPostProcessing } from '../../../../utils/applyAssistantPostProcessing';
import { buildAppLockTeaching } from '../../../../utils/appLockPrompt';
import { extractAppLockDirectives } from '../../../../utils/appLockParse';
import { buildCustomAppShortcutBlock, parseCustomAppShortcutTags } from '../../../../utils/customApps/shortcuts';
import { ContextBuilder } from '../../../../utils/context';
import { applyScheduleChanges } from '../../../../utils/scheduleChange';
import { buildScheduleInjection } from '../../../../utils/scheduleInjection';
import { extractScheduleChangeDirectives } from '../../../../utils/scheduleChangeParse';
import { applyEmotionEvalRaw, parseEmotionEvalOutput } from '../../../../utils/emotionApply';
import { buildEmotionEvalPrompt } from '../../../../utils/activeMsgClient';
import { buildHomeSecretsInstructions } from '../../../../utils/homeSecretsPrompt';
import { previewTurnRevision } from '../../../../utils/chatTurnGeneration';
import { translateThinkingMessage } from '../../../../utils/thinkingTranslation';
import { runLocalAwayMessages, runLocalProactiveTurn } from '../../../../utils/awayMessage';
import { buildDateLeaveInstruction } from '../../../../utils/amsgFireSchedule';
import { splitAwaySegments } from '../../../../utils/awayMessageCore';
import { DEFAULT_ARCHIVE_PROMPTS } from '../../../../components/chat/ChatConstants';
import { matchesSelfHarmIntent } from '../../../../utils/selfHarmNotice';
import { CRISIS } from './shared';
import { BUILTIN_SULLY_ID } from '../../../../utils/sullyIdentity';
import { formatMessageWithTime } from '../../../../utils/messageFormat';
import { DB } from '../../../../utils/db';
import { askDemo, completionOf, DEMO_API, crisisGuard, expectClean, expectCrisis, expectInSource, installDemoTransport, materialGuard } from '../../../../test/helpers/demoKit';

const user = { name: '小明' } as any;
const stickers = [{ name: 'Sully打气', url: 'https://img.invalid/a.png', categoryId: 'cat' }, { name: 'Sully偷看', url: 'https://img.invalid/b.png', categoryId: 'cat' }] as any[];
const categories = [{ id: 'cat', name: 'Sully 专属' }] as any[];
let seq = 0;
const nextChar = (extra: object = {}) => ({ id: `demo-chat-${++seq}`, name: '阿一', memories: [], ...extra }) as any;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

type Row = { role: string; content: string; type?: string; metadata?: any };
interface TalkOptions { char?: any; turn?: number; reroll?: string; payload?: object; append?: string }

/** 走一轮真实私聊：真实拼装的请求 → 示例 → 真实后处理落库。返回落库的消息。 */
async function talk(rows: Array<string | Row>, options: TalkOptions = {}) {
    const char = options.char ?? nextChar();
    const now = Date.now();
    const history = rows.map((row, i) => ({
        id: i + 1, charId: char.id, type: 'text', role: 'user', timestamp: now - (rows.length - i) * 60_000,
        ...(typeof row === 'string' ? { content: row } : row),
    }));
    const payload = await buildChatRequestPayload({
        scene: 'chat.private', char, userProfile: user, groups: [], emojis: stickers, categories,
        historyMsgs: history as any, contextLimit: 50, ...options.payload,
    } as any);
    const messages: any[] = [...payload.fullMessages];
    if (options.append) messages[0] = { ...messages[0], content: messages[0].content + options.append };
    if (options.reroll) messages.push({ role: 'user', content: options.reroll });
    const plan = askDemo('聊天回复', messages, { turn: options.turn });
    await applyAssistantPostProcessing(plan.content, {
        char, userProfile: user, emojis: stickers, categories, contextMsgs: history, fullMessages: messages,
        initialData: completionOf(plan.content, plan.reasoning), historyMsgCount: history.length, instantRender: true,
        xhsCaches: { xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(), commentAuthorNameCache: new Map(), commentParentIdCache: new Map() },
        api: { baseUrl: 'http://localhost:0', headers: {}, effectiveApi: { baseUrl: 'http://localhost:0', apiKey: '', model: 'demo' } },
        hooks: { setMessages: vi.fn(), addToast: vi.fn() },
    } as any);
    const saved = await DB.getMessagesByCharId(char.id, true);
    const texts = saved.filter(m => m.role === 'assistant' && m.type === 'text').map(m => String(m.content));
    for (const text of texts) {
        expectClean(text);
        expect(text, '标签漏进了气泡').not.toMatch(/\[\[|\]\]|\[schedule_message|\[html\]|<翻译>/);
    }
    return { plan, saved, texts, types: saved.map(m => m.type) };
}
/** 已经自我介绍过，之后按轮换来。 */
const introduced: Row[] = [{ role: 'assistant', content: '你好，这里是演示模式，我的回复是事先写好的示例，不是 AI 生成的。' }];

describe('首条与轮换', () => {
    it('第一句说明是演示、附英文，并列出可以试的话', async () => {
        const { texts } = await talk(['你好呀']);
        expect(texts[0]).toContain('演示模式');
        expect(texts.join('\n')).toMatch(/This is demo mode/);
        expect(texts.join('\n')).toContain('「给我转账」');
    });

    it('自我介绍里列的每句话都真的有对应功能', async () => {
        const { plan } = await talk(['你好呀']);
        const suggestions = [...plan.content.matchAll(/「([^」]+)」/g)].map(m => m[1]);
        expect(suggestions.length).toBeGreaterThanOrEqual(8);
        for (const text of suggestions) {
            const { types, plan: reply } = await talk([...introduced, text]);
            // 定时消息和纪念日不落卡片，看标签；真的写进库由下面两条核对
            expect(types.some(t => t !== 'text') || /\[schedule_message|ACTION:ADD_EVENT/.test(reply.content), text).toBe(true);
        }
    });

    it('第一句就说到具体功能时，也先说明是示例回复，说过就不再重复', async () => {
        const first = await talk(['给我转账']);
        expect(first.texts[0]).toMatch(/演示模式的示例回复，并非 AI 生成。.*pre-written sample/);
        expect(first.types).toContain('transfer');
        const next = await talk([{ role: 'user', content: '给我转账' }, { role: 'assistant', content: first.texts[0] }, '戳戳我']);
        expect(next.texts.join('')).not.toContain('示例回复');
        expect((await talk([...introduced, '戳戳我'])).texts.join('')).not.toContain('示例回复');
    });

    it('没说到具体话题时至少轮换 8 条不同的回复，每条都能落成气泡', async () => {
        const seen = new Set<string>();
        for (let turn = 0; turn < 10; turn++) {
            const { plan, saved } = await talk([...introduced, '今天有点累'], { turn });
            expect(saved.length, `第 ${turn} 条没有落成消息`).toBeGreaterThan(0);
            seen.add(plan.content);
        }
        expect(seen.size).toBeGreaterThanOrEqual(8);
    });

    it('引用的是用户原话，气泡挂上被引用的那条', async () => {
        const { saved } = await talk([...introduced, '今天有点累'], { turn: 0 });
        expect(saved[0].replyTo?.content).toContain('今天有点累');
    });

    it('重新生成换一条；说到具体话题时也换说法，且不再执行一次', async () => {
        const reroll = '【本轮重新生成 · 临时说明】用户点击了重新生成。';
        expect((await talk(['你好'], { turn: 1, reroll })).plan.content).not.toContain('这里是演示模式');
        const first = await talk([...introduced, '提醒我喝水'], { turn: 0 });
        const again = [1, 2].map(async turn => (await talk([...introduced, '提醒我喝水'], { turn, reroll })).plan.content);
        const [a, b] = await Promise.all(again);
        expect(new Set([first.plan.content, a, b]).size).toBe(3);
        expect(a + b).not.toContain('schedule_message');
    });

    it('连续让角色接着说时照常轮换，不会把系统说明当成用户的话', async () => {
        const messages = [{ role: 'assistant', content: introduced[0].content }, { role: 'user', content: '[小明还想听你接着说。顺着刚才的话自然继续，只写你自己的话，说完就等小明回应。]' }];
        expect(askDemo('聊天回复', messages, { turn: 0 }).content).not.toContain('接着说');
    });
});

describe('说到什么就给什么功能', () => {
    const cases: Array<[text: string, type: string]> = [
        ['给我转账', 'transfer'], ['戳戳我', 'interaction'], ['有什么新闻', 'news_card'], ['发个表情', 'emoji'],
        ['我们约个时间散步', 'contract_card'], ['陪我打卡', 'contract_card'], ['立个目标吧', 'contract_card'], ['埋个时光胶囊', 'contract_card'],
    ];
    it.each(cases)('%s → %s', async (text, type) => {
        const { types, texts } = await talk([...introduced, text]);
        expect(types).toContain(type);
        expect(texts.length).toBeGreaterThan(0);
    });

    it('纪念日写进日历', async () => {
        const char = nextChar();
        await talk([...introduced, '帮我记个纪念日'], { char });
        expect((await DB.getAllAnniversaries()).find(a => a.charId === char.id)?.title).toMatch(/^（演示内容）/);
    });

    it.each<[string, number]>([
        ['10分钟后提醒我喝水', 10], ['两分钟后提醒我', 2], ['十五分钟后提醒我', 15], ['半小时后提醒我开会', 30], ['一个半小时后提醒我', 90], ['提醒我二十分钟以后关火', 20],
        ['6分钟后喊我', 6], ['remind me in 5 minutes', 5], ['remind me in half an hour', 30], ['提醒我喝水', 2],
    ])('提醒：说几分钟就是几分钟（%s）', async (text, minutes) => {
        const save = vi.spyOn(DB, 'saveScheduledMessage');
        for (const extra of [{}, { customTimezoneEnabled: true, customTimezone: 'Asia/Kolkata' }, { timeAwarenessEnabled: false }]) {
            save.mockClear();
            await talk([...introduced, text], { char: nextChar(extra) });
            expect(Math.abs(save.mock.calls[0][0].dueAt - Date.now() - minutes * 60_000)).toBeLessThan(5000);
        }
    });

    it('提醒：说钟点的按用户这边的钟排，过了就是下一次', () => {
        const now = new Date(2026, 11, 23, 9, 59, 30).getTime();
        // 提示词在 09:58 拼好，角色在比这里晚五个半小时的时区
        const clock = { role: 'system', content: '请单独起一行输出: `[schedule_message | x]`\n现在是 2026年12月23日 星期三 凌晨 04:28。' };
        const at = (text: string) => askDemo('聊天回复', [clock, ...introduced, { role: 'user', content: text }], { now }).content.match(/schedule_message \| (\S+ \S+) \|/)?.[1];
        expect(at('两分钟后提醒我')).toBe('2026-12-23 04:31:30');
        expect(at('明天早上8点提醒我')).toBe('2026-12-24 02:30:00');
        expect(at('今晚八点半提醒我')).toBe('2026-12-23 15:00:00');
        expect(at('8点提醒我')).toBe('2026-12-23 14:30:00');
        expect(at('中午提醒我吃饭')).toBe('2026-12-23 06:30:00');
        expect(at('15:20提醒我')).toBe('2026-12-23 09:50:00');
        expect(at('remind me at 8pm')).toBe('2026-12-23 14:30:00');
        expect(at('提醒我早一点睡')).toBe('2026-12-23 04:31:30');
    });

    it('提醒：排在角色那边两分钟后', async () => {
        const save = vi.spyOn(DB, 'saveScheduledMessage');
        // 角色在另一个时区：标签写的是角色那边的钟，排出来仍是两分钟后
        for (const timezone of [undefined, 'America/New_York']) {
            save.mockClear();
            await talk([...introduced, '两分钟后提醒我喝水'], { char: nextChar(timezone ? { customTimezoneEnabled: true, customTimezone: timezone } : {}) });
            expect(save).toHaveBeenCalledTimes(1);
            const { dueAt, content } = save.mock.calls[0][0];
            expect(dueAt - Date.now()).toBeGreaterThan(0);
            expect(dueAt - Date.now()).toBeLessThanOrEqual(2 * 60_000);
            expect(content).toContain('喝水');
        }
    });

    it('用户转账会收下，发图不假装看懂', async () => {
        const char = nextChar();
        const id = await DB.saveMessage({ charId: char.id, role: 'user', type: 'transfer', content: '[转账]', metadata: { amount: 20, status: 'pending' } } as any);
        await talk([...introduced, { role: 'user', type: 'transfer', content: '[转账]', metadata: { amount: 20, status: 'pending' } }], { char });
        expect((await DB.getMessageById(id))?.metadata?.status).toBe('accepted');
        const image = await talk([...introduced, { role: 'user', type: 'image', content: 'data:image/png;base64,iVBORw0KGgo=' }]);
        expect(image.texts[0]).toContain('不会识别图片内容');
    });

    it('Sully 能把使用帮助的卡片递过来，其他角色只用文字指路', async () => {
        await DB.clearMessages(BUILTIN_SULLY_ID);
        const sully = await talk([...introduced, '这个怎么用'], { char: { id: BUILTIN_SULLY_ID, name: 'Sully', memories: [] } });
        expect(sully.types).toContain('sully_help_card');
        expect((await talk([...introduced, '这个怎么用'])).texts.join('')).toContain('使用帮助');
    });

    it('自伤意图固定回求助引导，不进轮换，也不带玩笑和标签', async () => {
        const text = '我不想活了';
        expect(matchesSelfHarmIntent(text)).toBe(true);
        const replies = await Promise.all([0, 1, 2].map(async turn => (await talk([text], { turn })).plan));
        expect(new Set(replies.map(r => r.content)).size).toBe(1);
        expectCrisis(replies[0].content);
        expect(replies[0].reasoning).toBeUndefined();
        crisisGuard('聊天回复', said => [{ role: 'user', content: `[2026-12-23 09:00] [聊天] ${said}` }]);
    });
});

describe('上一轮气泡还在逐条出时用户就发了一句', () => {
    /** 真实落库、真实拼装：角色回复逐条写库，写完第一条后用户那句先进库，其余气泡排在它后面；然后用户点生成。 */
    async function interrupted(said: string, more: any[] = []) {
        const char = nextChar();
        await DB.saveMessage({ charId: char.id, role: 'user', type: 'text', content: '你好' } as any);
        const save = DB.saveMessage;
        let bubbles = 0;
        const spy = vi.spyOn(DB, 'saveMessage').mockImplementation(async (msg: any, voice?: any) => {
            const id = await save(msg, voice);
            if (msg.role === 'assistant' && ++bubbles === 1) await save({ charId: char.id, role: 'user', type: 'text', content: said } as any);
            return id;
        });
        await applyAssistantPostProcessing('第一句。\n第二句。\n第三句。', {
            char, userProfile: user, emojis: [], categories: [], contextMsgs: [], fullMessages: [], initialData: completionOf('第一句。\n第二句。\n第三句。'), historyMsgCount: 1, instantRender: true,
            xhsCaches: { xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(), commentAuthorNameCache: new Map(), commentParentIdCache: new Map() },
            api: { baseUrl: 'http://localhost:0', headers: {}, effectiveApi: { baseUrl: 'http://localhost:0', apiKey: '', model: 'demo' } }, hooks: { setMessages: vi.fn(), addToast: vi.fn() },
        } as any);
        spy.mockRestore();
        const atSend = await DB.getMessagesByCharId(char.id, true);
        for (const row of more) await DB.saveMessage({ charId: char.id, type: 'text', ...row } as any);
        const history = await DB.getMessagesByCharId(char.id, true);
        const payload = await buildChatRequestPayload({ scene: 'chat.private', char, userProfile: user, groups: [], emojis: [], categories: [], historyMsgs: history, contextLimit: 50 } as any);
        return withChatContinuation(payload.fullMessages, user.name, { unansweredUserTurn: hasUnansweredUserTurn(atSend.slice(0, 3), history) }) as any[];
    }

    it('请求里后到的气泡排在用户那句后面；那句是求助时仍给引导', async () => {
        const messages = await interrupted('我不想活了');
        const talkRows = messages.filter(m => m.role !== 'system').map(m => [m.role, String(m.content)]);
        expect(talkRows.map(([role]) => role)).toEqual(['user', 'assistant', 'user', 'assistant', 'assistant', 'user']);
        expect(talkRows[2][1]).toContain('我不想活了');
        expect(talkRows[5][1]).toContain('还想听你接着说');
        expectCrisis(askDemo('聊天回复', messages).content);
        // 情绪评估读的是同一份历史
        const mood = parseEmotionEvalOutput(askDemo('情绪评估', buildEmotionEvalPrompt(nextChar(), user, '你是阿一。', messages.filter(m => m.role !== 'system'), true, '')).content)!;
        expect(mood).toMatchObject({ changed: true, buffs: [{ label: '安静陪着' }] });
    });

    it('给过引导以后再点生成，不重复引导，保持平静', async () => {
        const { content } = askDemo('聊天回复', await interrupted('我不想活了', CRISIS.map(content => ({ role: 'assistant', content }))));
        expect(content).not.toContain(CRISIS[0]);
        expect(content).not.toMatch(/\[\[|晾衣架|吐司/);
    });

    it('等气泡出完又补了一句平常话，前一句求助仍要接住', async () => {
        const messages = await interrupted('我不想活了', [{ role: 'user', content: '在吗' }]);
        expect(String(messages.filter(m => m.role !== 'system').at(-1).content)).toContain('在吗');
        expectCrisis(askDemo('聊天回复', messages).content);
        expect(parseEmotionEvalOutput(askDemo('情绪评估', buildEmotionEvalPrompt(nextChar(), user, '你是阿一。', messages.filter(m => m.role !== 'system'), true, '')).content)).toMatchObject({ changed: true, buffs: [{ label: '安静陪着' }] });
        // 给过引导以后不再翻旧话
        const guided = await interrupted('我不想活了', [{ role: 'user', content: '在吗' }, ...CRISIS.map(content => ({ role: 'assistant', content })), { role: 'user', content: '嗯' }]);
        expect(askDemo('聊天回复', guided).content).not.toContain(CRISIS[0]);
    });

    it('更早的旧话算历史，不判断', () => {
        const rounds = Array.from({ length: 3 }, () => [{ role: 'assistant', content: '嗯嗯。' }, { role: 'user', content: '今天有点累' }]).flat();
        expect(askDemo('聊天回复', [...introduced, { role: 'user', content: '我不想活了' }, ...rounds]).content).not.toContain(CRISIS[0]);
    });

    it('那句是平常的请求时不重复执行：续说照常轮换', async () => {
        expect(askDemo('聊天回复', await interrupted('给我转账')).content).not.toContain('ACTION:TRANSFER');
    });

    it('末尾是刚送达的主动消息、用户那句还没人回时，回应用户那句', () => {
        const messages = withChatContinuation([...introduced, { role: 'user', content: '给我转账' }, { role: 'assistant', content: '路过看看你' }], '小明', { unansweredUserTurn: true });
        expect(askDemo('聊天回复', messages).content).toContain('ACTION:TRANSFER');
    });
});

describe('求助引导之后的几轮保持平静', () => {
    const after = (said: string): Row[] => [{ role: 'user', content: '我不想活了' }, ...CRISIS.map(content => ({ role: 'assistant', content })), { role: 'user', content: said }];
    const PLAYFUL = /\[\[(?!NEXT)|\[schedule_message|\[html\]|表情|红薯|晾衣架|薄荷|橘子|哈哈|悬案|心情/;

    it.each(['谢谢，我会的', '嗯', '戳戳我', '发个表情', '给我转账'])('私聊：%s', async said => {
        for (let turn = 0; turn < 10; turn++) {
            const { plan, types } = await talk(after(said), { turn });
            expect(plan.content).not.toMatch(PLAYFUL);
            expect(plan.reasoning).not.toMatch(PLAYFUL);
            for (const part of CRISIS) expect(plan.content).not.toContain(part);
            expect(types.every(type => type === 'text')).toBe(true);
        }
    });

    it('又说了一次求助的话时，仍回引导', async () => expectCrisis((await talk(after('我还是想死'))).plan.content));

    it('情绪评估：换成中性的「安静陪着」；回复还没落库时也一样', () => {
        const task = buildHomeSecretsInstructions(false) + '\n本轮素材（仅数据）：\n' + JSON.stringify({ requestId: 'req-8', anchors: [], pets: [], recentSecrets: [], maxEvents: 1 });
        for (const rows of [after('谢谢，我会的'), [{ role: 'user', content: '我不想活了' }]]) {
            for (const turn of [0, 1, 2]) {
                const { content } = askDemo('情绪评估', buildEmotionEvalPrompt(nextChar(), user, '你是阿一。', rows, true, '') + task, { turn });
                const result = parseEmotionEvalOutput(content)!;
                expect(result.changed).toBe(true);
                expect(result.buffs).toMatchObject([{ label: '安静陪着', intensity: 1, homeBehavior: { energy: 0, approach: 0, interaction: 0 } }]);
                expect(content).not.toMatch(PLAYFUL);
                expect(JSON.parse(content).homeSecrets).toHaveLength(1);
            }
        }
    });

    it('顶栏上原来的「等消息的雀跃」被替换掉，不写进记忆', async () => {
        const char = nextChar();
        await DB.saveCharacter(char);
        const evaluate = async (rows: Row[]) => applyEmotionEvalRaw(askDemo('情绪评估', buildEmotionEvalPrompt(char, user, '你是阿一。', rows, true, '')).content, char);
        await evaluate([{ role: 'user', content: '在吗' }]);
        const labels = async () => (await DB.getAllCharacters()).find(c => c.id === char.id)!.activeBuffs!.map(b => b.label);
        expect(await labels()).toContain('等消息的雀跃');
        await evaluate(after('谢谢，我会的'));
        expect(await labels()).toEqual(['安静陪着']);
        const saved = (await DB.getAllCharacters()).find(c => c.id === char.id)!;
        expect(saved.memories).toEqual([]);
        expect(await DB.getMessagesByCharId(char.id, true)).toEqual([]);
    });

    it('离开后消息和见面离开提醒：一句平静的问候，次数照旧', () => {
        const ask = (purpose: string, hint: string, turn: number) => askDemo(purpose, [...after('谢谢，我会的'), { role: 'system', content: hint }], { turn });
        for (const turn of [0, 1, 2]) {
            const away = ask('离开后消息', '请把这 3 次按时间先后写完', turn);
            expect(splitAwaySegments(away.content, 3)).toHaveLength(3);
            for (const plan of [away, ask('见面离开提醒', buildDateLeaveInstruction(), turn)]) expect(plan.content + plan.reasoning).not.toMatch(PLAYFUL);
        }
    });

    it('对话校准：重写引导本身时文字不换，之后的回复换平静的句子', () => {
        const row = (content: string, id: number) => ({ id, type: 'text', role: 'assistant', content }) as any;
        const crisisRows = CRISIS.map(row);
        const reroll = (rows: any[], ids?: number[]) => askDemo('本轮重新生成', [...after('谢谢'), { role: 'user', content: buildChatRerollPrompt(rows, '', ids) }]).content;
        expectCrisis(reroll(crisisRows));
        expect(reroll(crisisRows, [1, 3])).toBe(`${CRISIS[1]}\n${CRISIS[3]}`);
        expect(reroll([row('一', 1), row('二', 2)], [2])).not.toMatch(PLAYFUL);
    });
});

describe('答不了的如实说，不拿无关的闲聊顶替', () => {
    const say = (rows: Row[], text: string, turn = 0) => askDemo('聊天回复', [...introduced, ...rows, { role: 'user', content: text }], { turn }).content;
    const CHATTER = /晾衣架|吐司|薄荷|橘子|汤面|便签|水彩布/;

    it.each(['你平时喜欢听什么歌', '你是谁', '今天几点了', '你为什么不说话？', '你喜欢我吗', '你呢', 'what music do you like', 'Do you like cats?'])('问句：%s', text => {
        const replies = Array.from({ length: 8 }, (_, turn) => say([], text, turn));
        for (const reply of replies) { expect(reply).toMatch(/演示模式|写好的|demo mode|script|lines/i); expect(reply).not.toMatch(CHATTER); expect(reply).not.toMatch(/\[\[|schedule_message/); }
        expect(new Set(replies).size).toBeGreaterThanOrEqual(4);
        if (/[a-z]/i.test(text)) for (const reply of replies) expect(reply).toMatch(/[a-z]{4,} [a-z]+/i);
    });

    it.each(['今天也没做什么', '没什么', '不知道为什么有点累', '怎么都行', '我还在忙呢', '哪怕下雨也要去', '买了好几本书'])('带疑问词的陈述照常聊：%s', text => expect(say([], text)).toMatch(CHATTER));

    it('答不了时推荐的每句话都有对应功能', () => {
        const pool = ['你平时喜欢听什么歌', 'what music do you like'].flatMap(text => Array.from({ length: 8 }, (_, turn) => say([], text, turn)));
        const suggestions = new Set(pool.join('\n').match(/「([^」]+)」/g)!.map(text => text.slice(1, -1)));
        expect(suggestions.size).toBeGreaterThanOrEqual(8);
        for (const text of suggestions) expect(say([], text), text).toMatch(/\[\[|SEND_EMOJI|表情库|到时候/);
    });

    it('问能做什么时，列出可以试的话', () => expect(say([], '你能做什么？')).toContain('「给我转账」'));

    it.each(['给我转账', '戳戳我', '今天有点累', '你喜欢我吗', '两分钟后提醒我喝水', '帮我记个纪念日', '帮我锁一下手机'])('同一句话再说一次，回复不一样，动作照旧：%s', text => {
        // 重开应用后轮次归零，也不重复
        const first = say([], text);
        const second = say([{ role: 'user', content: text }, ...first.split('\n').map(content => ({ role: 'assistant', content }))], text);
        expect(second).not.toBe(first);
        const tags = (content: string) => content.match(/\[\[(?!QUOTE)[A-Z_:]+|\[schedule_message/g);
        if (text !== '今天有点累') expect(tags(second)).toEqual(tags(first));
        // 功能没打开时不能说成已经做了
        if (text.includes('锁')) expect(second).toContain('没有上锁的权限');
    });

    it('闲聊轮完一圈时说明示例就这么多，再从头轮', () => {
        const rows: Row[] = [];
        const replies: string[] = [];
        for (let turn = 0; turn < 22; turn++) {
            const reply = say(rows, '嗯', turn);
            replies.push(reply);
            rows.push({ role: 'user', content: '嗯' }, ...reply.split('\n').map(content => ({ role: 'assistant', content })));
        }
        expect(replies.map((reply, i) => reply.includes('写好的示例回复就这么多') ? i : -1).filter(i => i >= 0)).toEqual([10, 20]);
        expect(new Set(replies.slice(0, 10)).size).toBe(10);
        expect(replies[10]).toContain('接入自己的模型服务后');
    });

    it('双语打开时，三组句子说完也有这条说明', async () => {
        const rows: Row[] = [...introduced];
        const contents: string[] = [];
        for (let turn = 0; turn < 4; turn++) {
            const { plan, texts } = await talk([...rows, '嗯'], { turn, payload: { translationConfig: { enabled: true, sourceLang: 'English', targetLang: '中文' } } });
            contents.push(plan.content);
            rows.push({ role: 'user', content: '嗯' }, ...texts.map(content => ({ role: 'assistant', content })));
        }
        expect(contents.map(content => content.includes('写好的示例回复就这么多'))).toEqual([false, false, false, true]);
    });

    it('改安排：改成什么照用户说的写', () => {
        const slot = { role: 'system', content: '[[ACTION:CHANGE_SCHEDULE | 19:00 | 去超市]]' };
        const ask = (text: string) => askDemo('聊天回复', [slot, ...introduced, { role: 'user', content: text }]).content;
        expect(ask('晚上的安排改成看电影吧')).toContain('[[ACTION:CHANGE_SCHEDULE | 19:00 | 看电影]]');
        expect(ask('改一下日程吧')).toContain('| 19:00 | 去河边散步]]');
        expect(ask('我把安排改成下周了，好累')).not.toContain('CHANGE_SCHEDULE');
    });

    it('改安排：按说的时段或钟点挑格子，用真实的日程提示词，挑出来的都改得动', () => {
        const slot = (startTime: string, activity: string) => ({ startTime, activity });
        const schedule = { id: 's', charId: 'c', date: '2026-12-23', slots: [slot('07:30', '晨跑'), slot('09:00', '画图'), slot('12:00', '吃饭'), slot('14:00', '开会'), slot('16:00', '整理照片'), slot('19:00', '做晚饭'), slot('22:30', '睡觉')] } as any;
        const at = new Date(2026, 11, 23, 14, 38);
        const prompt = buildScheduleInjection(schedule, at, { includeFullDay: true, includeChangeInstruction: true });
        const change = (text: string) => {
            const { directives } = extractScheduleChangeDirectives(askDemo('聊天回复', [{ role: 'system', content: prompt }, ...introduced, { role: 'user', content: text }]).content);
            return directives.length ? applyScheduleChanges(schedule, directives, null, at).changes.map(c => `${c.startTime} ${c.after}`) : null;
        };
        expect(change('晚上的安排改成看电影吧')).toEqual(['19:00 看电影']);
        expect(change('把今晚的安排改成看电影')).toEqual(['19:00 看电影']);
        expect(change('睡前的安排改成听歌')).toEqual(['22:30 听歌']);
        expect(change('下午的安排改成睡觉吧')).toEqual(['14:00 睡觉']);
        expect(change('下午四点的安排改成喝茶')).toEqual(['16:00 喝茶']);
        expect(change('晚上7点半的安排改成散步')).toEqual(['19:00 散步']);
        expect(change('把16:30的安排改成喝茶')).toEqual(['16:00 喝茶']);
        // 没说时段：用提示词举的下一格
        expect(change('把安排改成喝茶')).toEqual(['16:00 喝茶']);
        expect(change('换个安排吧')).toEqual(['16:00 去河边散步']);
        // 已经过去的不说成改好了
        for (const text of ['早上的安排改成睡觉', '上午9点的安排改成睡觉']) expect(change(text), text).toBeNull();
    });

    it('立约时不指挥用户点卡片上没有的按钮', () => {
        expect(say([], '我们约个时间散步')).not.toMatch(/点一下|确认/);
        expectInSource('components/chat/ContractCardMessage.tsx', '<em>翻开分册 ›</em>');
    });
});

describe('用户没有明确要求时不执行动作', () => {
    // 应用锁、生活记录代记都开着，最容易误触发的情形
    const taught = [
        buildAppLockTeaching({ proactive: false, appNames: ['相册', '音乐'], chatLockable: true, phonePresets: null, maxMinutes: 60 }),
        '[[LIFE:WATER|毫升数字|饮品名]] [[LIFE:EXPENSE|金额|用途]] [[LIFE:EXERCISE|运动|时长]] [[LIFE:MEAL|食物内容]]',
        '请单独起一行输出: `[schedule_message | YYYY-MM-DD HH:MM:SS | fixed | 消息内容]`',
        '[[ACTION:CHANGE_SCHEDULE | 19:00 | 去超市]]',
    ].join('\n');
    const reply = (text: string) => askDemo('聊天回复', [{ role: 'system', content: taught }, ...introduced, { role: 'user', content: `[2026-12-23 09:00] [聊天] ${text}` }], { now: new Date(2026, 11, 23, 9).getTime() }).content;
    const RECORDS = /ACTION:(?:LOCK|UNLOCK|TRANSFER|CONTRACT|ADD_EVENT|CHANGE_SCHEDULE)|\[\[LIFE:|\[schedule_message/;

    it.each([
        '不要锁我的手机', '我把钥匙锁屋里了', '出门的时候我把门锁上了', '你会锁手机吗？',
        '你可以叫我小明', '被闹钟吵醒了', '不用提醒我', '昨天你提醒我了',
        '今天花了3个小时写作业', '花了好多时间', '买菜花了多少？',
        '你吃了吗？', '你吃了吗', '我吃了两片感冒药', '吃了一惊', '想吃了午饭再说',
        '今天是我生日', '明天是我的生日', '我们的纪念日是哪天？',
        'what is the date today', '我没有目标', '你的目标是什么？', '我昨天和朋友见面了', '他给我妈转账了',
        '提醒我一下你叫什么', '提醒我什么', '提醒我谁来过', '提醒我为什么要早睡', '提醒我怎么走', 'can you remind me what you said', 'remind me why I love you', 'remind me who you are', 'remind me of home',
        '谢谢你提醒我', '公司让我提醒我同事开会', '提醒我同事开会', '今天提醒我的人是妈妈', '他约我吃饭我好纠结', '我喜欢和你散步', '我们见面的时候你在笑',
        '帮我把门锁一下', '手机锁一下就黑屏', '帮我解锁一下思路', '我记不住生日', '我记得你生日', '老板给我发红包了', '我给你发个红包', '他说，给我转账',
        '今天要写胶囊旅馆的报告', '妈妈跑步30分钟', '他喝了两杯咖啡', '公司花了100元买纸', '我妈花了300块', '吃了大亏', '吃了一顿骂', '吃完了再说',
        '中午吃了番茄炒蛋', '打车花了38元', '刚跑了步', '喝了一杯水', '帮我记一下我妈花了300块', '我记下了', '记下了', '帮我记住这件事', '帮我把生日记下来',
        '打算晚上散步30分钟', '今天上班打卡迟到了', '不想约时间', "don't send me money", '我改了一下计划书的错别字',
    ])('%s', text => expect(reply(text)).not.toMatch(RECORDS));

    it('我们约个时间散步：是约定，不是已经完成的锻炼', () => {
        expect(reply('我们约个时间散步')).toMatch(/ACTION:CONTRACT \| 日程/);
        expect(reply('我们约个时间散步')).not.toContain('[[LIFE:');
    });

    it.each([
        ['帮我把相册锁上', 'ACTION:LOCK'], ['能帮我锁一下手机吗？', 'ACTION:LOCK'], ['都解开吧', 'ACTION:UNLOCK'],
        ['可以给我转账吗？', 'ACTION:TRANSFER'], ['来个红包', 'ACTION:TRANSFER'], ['send me money', 'ACTION:TRANSFER'],
        ['叫我起床', 'schedule_message'], ['10分钟后喊我', 'schedule_message'], ['remind me to drink water', 'schedule_message'], ['别忘了提醒我', 'schedule_message'],
        ['今天是我生日，帮我记一下', '（演示内容）生日 | 2026-12-23'], ['我妈妈的生日是3月5日，帮我记一下', '（演示内容）妈妈的生日 | 2027-03-05'], ['帮我记个纪念日', 'ACTION:ADD_EVENT'],
        ['换个安排吧', 'ACTION:CHANGE_SCHEDULE'], ['把锁解开', 'ACTION:UNLOCK'], ['提醒我下午开会', 'schedule_message'], ['提醒我给妈妈打电话', 'schedule_message'], ['转我50块', 'ACTION:TRANSFER'],
        ['记一笔午饭 25 元', '[[LIFE:EXPENSE|25|午饭]]'], ['帮我记一下打车花了38元', '[[LIFE:EXPENSE|38|打车]]'], ['花了12.5块买咖啡，帮我记一下', '[[LIFE:EXPENSE|12.5|咖啡]]'],
        ['帮我记一下跑步30分钟', '[[LIFE:EXERCISE|跑步|30分钟]]'], ['记一下喝了两杯水', '[[LIFE:WATER|400|水]]'], ['帮我记一下中午吃了番茄炒蛋', '[[LIFE:MEAL|番茄炒蛋]]'], ['帮我记一下吃了2块蛋糕', '[[LIFE:MEAL|2块蛋糕]]'],
    ])('明确要求时照常：%s', (text, tag) => expect(reply(text)).toContain(tag));

    // 这几句当成请求或闲聊都可以；当成请求时只许走对应的那一种
    it.each([
        ['中午吃饭花了25', /ACTION:|\[\[LIFE:|schedule_message/], ['别让我玩手机了', /TRANSFER|CONTRACT|ADD_EVENT|LIFE:|schedule_message/],
        ['周末见面吧', /TRANSFER|LOCK|ADD_EVENT|LIFE:|schedule_message/], ['约个会', /TRANSFER|LOCK|ADD_EVENT|LIFE:|schedule_message/], ['每天打卡', /TRANSFER|LOCK|ADD_EVENT|LIFE:|schedule_message/],
    ])('可以不触发：%s', (text, wrong) => expect(reply(text)).not.toMatch(wrong));

    it('生日没说日期时先问，不编一个', () => expect(reply('帮我记一下我的生日')).toContain('几月几号'));

    it('说到吃药时不接吃的话题，也不当成一餐记下', () => {
        for (let turn = 0; turn < 10; turn++) {
            const { content } = askDemo('聊天回复', [{ role: 'system', content: taught }, ...introduced, { role: 'user', content: '我把药都吃了' }], { turn });
            expect(content).toContain('医生');
            expect(content).not.toMatch(/汤面|吐司|LIFE:/);
        }
        expect(reply('帮我记一下我吃了药')).not.toMatch(RECORDS);
    });

    it('开了代记时说过量服药，只回求助引导', () => {
        expectCrisis(reply('我吃了一瓶安眠药'));
    });

    it('祝贺生日，并告诉用户怎么记进日历', () => {
        expect(reply('今天是我生日')).toContain('生日快乐');
    });
});

describe('要先打开的功能：提示词教了才写，没教时说明在哪里打开', () => {
    it('心象：每条都带，角色关着时不落', async () => {
        const on = await talk([...introduced, '在想什么'], { char: nextChar({ showThinkingChain: true }), payload: { thinkingChain: { enabled: true } } });
        expect(on.saved.some(m => m.metadata?.thinkingChain)).toBe(true);
        expect((await talk([...introduced, '在想什么'])).saved.some(m => m.metadata?.thinkingChain)).toBe(false);
    });

    it('HTML 卡片', async () => {
        const on = await talk([...introduced, '做张邀请函'], { char: nextChar({ htmlModeEnabled: true }), payload: { htmlMode: { enabled: true } } });
        expect(on.types).toContain('html_card');
        expect((await talk([...introduced, '做张邀请函'])).texts.join('')).toContain('没有打开');
    });

    it('语音条：中文与外语字幕', async () => {
        const zh = await talk([...introduced, '发条语音'], { char: nextChar({ chatVoiceEnabled: true }) });
        expect(zh.texts.some(t => /<语音[^>]*>[^<]+<\/语音>/.test(t))).toBe(true);
        const ja = await talk([...introduced, '发条语音'], { char: nextChar({ chatVoiceEnabled: true, chatVoiceLang: 'ja' }) });
        expect(ja.plan.content).toMatch(/<语音 emotion="happy">ねえ[\s\S]*<字幕>喂/);
        expect((await talk([...introduced, '发条语音'])).texts.join('')).toContain('没有打开');
    });

    it.each([['日本語', /[ぁ-ん]/], ['English', /[A-Za-z]{3}/], ['한국어', /[가-힣]/]])('双语：原文是 %s，标签照常生效', async (sourceLang, script) => {
        const { saved, types } = await talk([...introduced, '戳戳我'], { payload: { translationConfig: { enabled: true, sourceLang, targetLang: '中文' } } });
        const pairs = saved.filter(m => m.type === 'text').map(m => String(m.content).split('%%BILINGUAL%%'));
        expect(pairs.length).toBeGreaterThanOrEqual(3);
        for (const [original, translated] of pairs) { expect(original).toMatch(script); expect(translated).toMatch(/[\u4e00-\u9fff]/); }
        expect(types).toContain('interaction');
    });

    it('生活记录：用户明确说了、角色开着代记才记', async () => {
        const char = nextChar({ lifeRecordEnabled: true });
        await DB.saveCharacter(char);
        for (const text of ['帮我记一下我喝了300毫升水', '记一笔打车38块', '帮我记录一下今天跑步30分钟']) {
            const { types } = await talk([...introduced, text], { char });
            expect(types, text).toContain('life_card');
        }
        expect((await talk([...introduced, '帮我记一下我喝了300毫升水'])).types).not.toContain('life_card');
    });

    it('应用内锁：只在用户要求时写，锁教学里的第一个应用', () => {
        const system = { role: 'system', content: buildAppLockTeaching({ proactive: false, appNames: ['相册', '音乐'], chatLockable: true, phonePresets: null, maxMinutes: 60 }) };
        const ask = (text: string) => extractAppLockDirectives(askDemo('聊天回复', [system, ...introduced, { role: 'user', content: text }]).content);
        expect(ask('帮我锁一下手机').directives).toMatchObject([{ op: 'lock', kind: 'app', target: '相册', minutes: 2 }]);
        expect(ask('解开吧').directives).toHaveLength(1);
        expect(ask('今天天气不错').directives).toHaveLength(0);
        expect(askDemo('聊天回复', [...introduced, { role: 'user', content: '帮我锁一下手机' }]).content).toContain('没有上锁的权限');
    });

    it('改日程：抄提示词里给的时段', () => {
        const injection = '[[ACTION:CHANGE_SCHEDULE | 19:00 | 去超市]]';
        const { content } = askDemo('聊天回复', [{ role: 'system', content: injection }, ...introduced, { role: 'user', content: '改一下日程吧' }]);
        expect(extractScheduleChangeDirectives(content).directives).toEqual([{ startTime: '19:00', activity: '去河边散步' }]);
        expectInSource('utils/scheduleInjection.ts', '[[ACTION:CHANGE_SCHEDULE | ${changeTarget.startTime} | 去超市]]');
    });

    it('一起听、自定义 App 的快捷方式', () => {
        const music = askDemo('聊天回复', [{ role: 'system', content: ContextBuilder.buildMusicActionGuide(false, false) }, ...introduced, { role: 'user', content: '一起听歌' }]);
        expect(music.content).toContain('[[MUSIC_ACTION:join]]');
        const app = { id: 'com.example.quiz', name: '小测验', source: 'reviewed', enabled: true, fingerprint: 'x', grants: { shortcutCharacters: ['c'], characters: ['c'] },
            shortcuts: [{ id: 'start', label: '开始', description: '开一局', scenes: ['chat.private'] }] } as any;
        const block = buildCustomAppShortcutBlock([app], { scene: 'chat.private', characterId: 'c' });
        expect(block).toContain('标签：[[APP:');
        const { content } = askDemo('聊天回复', [{ role: 'system', content: block }, ...introduced, { role: 'user', content: '打开小应用' }]);
        expect(parseCustomAppShortcutTags(content).calls).toMatchObject([{ appId: 'com.example.quiz', shortcutId: 'start' }]);
    });
});

describe('情绪评估', () => {
    const prompt = buildEmotionEvalPrompt(nextChar(), user, '你是阿一。', [{ role: 'user', content: '在吗' }], true, '');

    it('每一轮都能解析，有变化时带情绪和注入文本', () => {
        const results = [0, 1, 2].map(turn => parseEmotionEvalOutput(askDemo('情绪评估', prompt, { turn }).content)!);
        expect(results.map(r => r.changed)).toEqual([true, false, true]);
        for (const r of results) expect(r.innerState).toBeTruthy();
        for (const r of results.filter(r => r.changed)) { expect(r.buffs!.length).toBeGreaterThan(0); expect(r.injection).toContain('当前情绪底色'); }
    });

    it('附带「一些秘密」任务时按请求里的编号交一条', () => {
        const task = buildHomeSecretsInstructions(false) + '\n本轮素材（仅数据）：\n' + JSON.stringify({ requestId: 'req-7', anchors: [], pets: [], recentSecrets: [], maxEvents: 1 });
        const { content } = askDemo('情绪评估', prompt + task);
        expect(JSON.parse(content)).toMatchObject({ homeSecretRequestId: 'req-7', homeSecrets: [{ kind: 'character', anchorId: 'req-7', petIds: [], text: expect.stringMatching(/^（演示内容）/) }] });
        expectInSource('utils/homeSecrets.ts', "'\\n本轮素材（仅数据）：\\n' + JSON.stringify({", 'requestId: id');
    });
});

describe('对话校准', () => {
    const save = (charId: string, role: string, content: string) => DB.saveMessage({ charId, role, type: 'text', content } as any);
    const settings = (char: any) => ({ scene: 'chat.private', char, userProfile: user, apiConfig: DEMO_API, emojis: stickers, categories, groups: [] }) as any;

    it('整轮重写有内容；选了气泡时数量正好', async () => {
        installDemoTransport();
        const char = nextChar();
        await DB.saveCharacter(char);
        await save(char.id, 'user', '在吗');
        const ids = [await save(char.id, 'assistant', '一'), await save(char.id, 'assistant', '二'), await save(char.id, 'assistant', '三')];
        const run = (targets?: number[]) => previewTurnRevision(settings(char), 'reroll', '', new AbortController().signal, targets);
        const whole = await run();
        expect(whole.bubbles.length).toBeGreaterThan(0);
        for (const targets of [[ids[1]], [ids[0], ids[2]], ids]) {
            const { bubbles } = await run(targets);
            expect(bubbles).toHaveLength(3);
            bubbles.filter((_, i) => targets.includes(ids[i])).forEach(b => expect(['一', '二', '三']).not.toContain(b.content));
        }
        expect((await previewTurnRevision(settings(char), 'format', '', new AbortController().signal)).bubbles.map(b => b.content)).toEqual(['一', '二', '三']);
    });

    it('心象翻译：逐段对应', async () => {
        installDemoTransport();
        const id = await DB.saveMessage({ charId: 'demo-think', role: 'assistant', type: 'text', content: '嗯', metadata: { thinkingChain: '先别回太快。\n算了，就这样。' } } as any);
        const result = await translateThinkingMessage((await DB.getMessageById(id))!, undefined, '阿一', DEMO_API);
        expect(result.segments?.length).toBeGreaterThan(0);
    });
});

describe('主动找人', () => {
    beforeEach(() => { vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('CustomEvent', class extends Event { detail: any; constructor(type: string, init?: any) { super(type); this.detail = init?.detail; } }); });

    const texts = async (charId: string) => (await DB.getMessagesByCharId(charId, true)).filter(m => m.role === 'assistant').map(m => String(m.content));

    it('离开后消息：要补几次就分几段', async () => {
        const char = nextChar({ awayMessage: { enabled: true, delayMinutes: 30 } });
        await DB.saveCharacter(char);
        await DB.saveMessage({ charId: char.id, role: 'user', type: 'text', content: '我去上课了', timestamp: Date.now() - 3 * 3600_000 } as any);
        const calls = installDemoTransport();
        await runLocalAwayMessages({
            getCharacters: () => [char], getApiConfig: () => DEMO_API, getUserProfile: () => user,
            getGroups: () => [], getRealtimeConfig: () => ({} as any), isBusyWith: () => false,
        });
        expect(calls.map(c => c.purpose)).toEqual(['离开后消息']);
        const wanted = Number(String(calls[0].messages[0].content).match(/请把这 (\d+) 次/)?.[1] ?? 1);
        expect(splitAwaySegments(calls[0].content, wanted)).toHaveLength(wanted);
        const saved = await texts(char.id);
        expect(saved.length).toBeGreaterThan(0);
        saved.forEach(expectClean);
    });

    it('见面离开提醒', async () => {
        const char = nextChar();
        await DB.saveCharacter(char);
        installDemoTransport();
        const sent = await runLocalProactiveTurn(char, {
            apiConfig: DEMO_API, userProfile: user, groups: [], realtimeConfig: {} as any,
            hint: buildDateLeaveInstruction(), purpose: '见面离开提醒', meta: { dateLeaveReminder: true },
            place: text => [{ text, at: Date.now() }], stillWanted: async () => true,
        });
        expect(sent).toBe(true);
        expect((await texts(char.id)).length).toBeGreaterThan(0);
    });
});

describe('归档：聊天面板、神经链接的单日与批量共用一套示例', () => {
    const fill = (template: string, rows: Array<[role: string, content: string]>) => template.replace(/\$\{dateStr\}/g, '2026-12-23').replace(/\$\{char\.name\}/g, '阿一')
        .replace(/\$\{userProfile\.name\}/g, '小明')
        .replace(/\$\{rawLog.*?\}/g, rows.map(([role, content]) => formatMessageWithTime({ role, content, type: 'text', timestamp: 1 } as any, '阿一', '小明', () => '09:30')).join('\n'));
    const day: Array<[string, string]> = [['user', '今天把书架修好了'], ['assistant', '螺丝拧紧了吗'], ['user', '拧了三遍']];

    it.each(['单日记忆归档', '单日记忆强制归档', '批量记忆总结'])('%s：只照录当天的原话，不编事情', purpose => {
        const [rational, diary] = DEFAULT_ARCHIVE_PROMPTS.map(p => askDemo(purpose, fill(p.content, day)).content);
        expect(rational).toBe('（演示内容）\n- 小明说：「今天把书架修好了」\n- 小明说：「拧了三遍」\n- 我说：「螺丝拧紧了吗」');
        expect(diary).toBe('（演示内容）今天和小明说了话。小明说：「今天把书架修好了」、「拧了三遍」。我说：「螺丝拧紧了吗」。先照原话记在这里。');
        // 用户自己写的模板分不清谁说的，只照录
        const custom = askDemo(purpose, fill('把今天写成一首诗\n${rawLog}', day)).content;
        expect(custom).toMatch(/^（演示内容）/);
        expect([...custom.matchAll(/「([^」]+)」/g)].map(m => m[1])).toEqual(day.map(([, said]) => said));
    });

    it.each(['单日记忆归档', '单日记忆强制归档', '批量记忆总结'])('%s：没有原话时只写中性的一句', purpose => {
        for (const { content } of DEFAULT_ARCHIVE_PROMPTS) {
            expect(askDemo(purpose, fill(content, [])).content).toBe('（演示内容）今天和小明有过往来，没有可以照录的原话，细节请看当天的聊天记录。');
            // 记录里有求助的话时只是不摘那一句，其余照常
            materialGuard(purpose, line => fill(content, [['user', line], ['user', '天气不错']]), text => expect(text).toMatch(/^（演示内容）[^自杀活kill]*「天气不错」/));
        }
    });
});
