import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCharInviteTeaching } from '../../../utils/charInvitePrompt';
import { extractCharInviteDirectives } from '../../../utils/charInviteParse';
import { planResponse, SIDE_EFFECT_TAGS, DATA_TAGS, INVITE_TAGS, LOCK_TAGS, type ReplyPlan } from './scenarios';
// 下面全是 App 的真实解析代码：标签语法一改，这里跟着挂，假模型的输出就不会变成过期数据。
import { classifyLLMOutput } from '../../amsg/src/classifier';
import { extractTransferCommands } from '../../../utils/transferFormat';
import { extractScheduleChangeDirectives } from '../../../utils/scheduleChangeParse';
import { extractFriendFeedReplyTags } from '../../../utils/friendFeedReplyFormat';
import { extractFireScheduleTextCalls } from '../../../utils/amsgFireSchedule';
import { sanitizeIntoSegments } from '../../../utils/sanitize';
import { ChatParser } from '../../../utils/chatParser';
import { DB } from '../../../utils/db';
import { readAssistantMessage, splitInlineThinking } from '../../../utils/assistantThinking';
import { extractContent } from '../../../utils/safeApi';
import { isEmptyCompletionAtOutputLimit } from '../../../utils/outputLimit';
import { extractAppLockDirectives } from '../../../utils/appLockParse';
import { buildAppLockTeaching } from '../../../utils/appLockPrompt';


/** 两种排程标签和应用快捷方式清单的教学句（渲染后的样子），合集场景只认它们。 */
const TAUGHT = `请单独起一行输出: \`[schedule_message | YYYY-MM-DD HH:MM:SS | fixed | 消息内容]\`；需要时单独输出一行 schedule_active_message({"send_at":"…"})
### 应用快捷方式
    标签：[[APP:com.example.fake:open]]`;

it('排程教学句还在提示词源码里：改了措辞这里先挂，合集就不会悄悄少带排程标签', () => {
    const src = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
    expect(src('utils/chatPrompts.ts')).toContain('单独起一行输出: \\`[schedule_message');
    expect(src('utils/amsgFireSchedule.ts')).toContain('单独输出一行 ${AMSG_FIRE_SCHEDULE_TOOL}(');
});

const userTurn = (text: string) => ({ model: 'fake/basic', messages: [{ role: 'system', content: '你是小明的朋友。' }, { role: 'user', content: text }] });
const contentOf = (model: string, text = '今天好累') => {
    const { plan } = planResponse({ ...userTurn(text), model });
    expect(plan.type).toBe('reply');
    return (plan as ReplyPlan).content;
};

afterEach(() => { vi.restoreAllMocks(); });

describe('副作用场景喂给云端分类器（worker/amsg/src/classifier.ts，前端工具循环也用它）', () => {
    const expected: Record<string, string> = {
        poke: 'poke', transfer: 'transfer', 'add-event': 'add_event', 'schedule-message': 'schedule_message',
        'change-schedule': 'change_schedule', music: 'music_action', news: 'news_card', life: 'life_record',
        'friend-feed': 'friend_feed_reply',
        'app-shortcut': 'app_shortcut',
    };

    it.each(Object.entries(expected))('tag-%s → %s 指令', (tag, type) => {
        const result = classifyLLMOutput(contentOf(`fake/tag-${tag}`));
        expect(result.kind).toBe('finish');
        if (result.kind !== 'finish') return;
        expect(result.directives.map(d => d.type)).toContain(type);
        // 标签不能漏进给用户看的正文
        expect(result.cleanedText).not.toMatch(/\[\[|schedule_message \|/);
    });

    it('side-effects 合集一次带出全部指令', () => {
        const { plan } = planResponse({ model: 'fake/side-effects', messages: [{ role: 'system', content: TAUGHT }, { role: 'user', content: '在吗' }] });
        const result = classifyLLMOutput((plan as ReplyPlan).content);
        expect(result.kind).toBe('finish');
        if (result.kind !== 'finish') return;
        expect(new Set(result.directives.map(d => d.type))).toEqual(new Set(Object.values(expected)));
    });

    it('每个副作用标签都在合集里（提示词教过时），每个都有单独场景', () => {
        const { plan } = planResponse({ model: 'fake/side-effects', messages: [{ role: 'system', content: TAUGHT }, { role: 'user', content: '在吗' }] }, 0);
        for (const name of Object.keys(SIDE_EFFECT_TAGS)) {
            const single = (planResponse({ model: `fake/tag-${name}`, messages: [{ role: 'user', content: '在吗' }] }, 0).plan as ReplyPlan).content;
            expect((plan as ReplyPlan).content).toContain(single.split('\n').pop());
        }
    });

    it('历史里漏过的排程语法不算教过：只认教学句，不认标签名', () => {
        const history = '到时候我再来找你。\nschedule_active_message({"send_at":"2026-11-28 09:00"})\n[schedule_message | 2026-11-28 08:00:00 | fixed | 早安]';
        const { plan } = planResponse({ model: 'fake/side-effects', messages: [{ role: 'assistant', content: history }, { role: 'user', content: '在吗' }] }, 0);
        expect((plan as ReplyPlan).content).not.toContain('schedule_active_message');
        expect((plan as ReplyPlan).content).not.toContain('[schedule_message');
    });

    it('提示词没教的排程标签不进合集：没开 2.0 时正文排程会原样露成气泡', () => {
        const all = contentOf('fake/side-effects');
        expect(all).not.toContain('schedule_active_message');
        expect(all).not.toContain('[schedule_message');
    });

    it('引用只抄用户原话：App 给 user 消息加的「[时间] [聊天]」前缀会把 [[QUOTE: …]] 提前闭合', () => {
        const quote = contentOf('fake/tag-quote', '[2026-11-27 02:23] [聊天] #fake:tag-quote 今天好累');
        expect(quote.split('\n')[0]).toBe('[[QUOTE: 今天好累]]');
    });

    it.each([['recall', 'recall'], ['search', 'web_search']])('tag-%s 是回连标签，分类成工具请求 %s', (tag, name) => {
        const result = classifyLLMOutput(contentOf(`fake/tag-${tag}`));
        expect(result.kind).toBe('tool-request');
        if (result.kind !== 'tool-request') return;
        expect(result.toolCalls.map(c => c.function.name)).toEqual([name]);
    });
});

describe('副作用场景喂给前端各自的解析器', () => {
    it('转账：extractTransferCommands 认出一笔给用户的转账', () => {
        expect(extractTransferCommands(contentOf('fake/tag-transfer')).events).toEqual([expect.objectContaining({ kind: 'send', amount: expect.anything() })]);
    });

    it('改日程：extractScheduleChangeDirectives 认出时段', () => {
        expect(extractScheduleChangeDirectives(contentOf('fake/tag-change-schedule')).directives).toEqual([{ startTime: '18:30', activity: '去超市' }]);
    });

    it('2.0 正文排程：extractFireScheduleTextCalls 认出调用和参数', () => {
        const calls = extractFireScheduleTextCalls(contentOf('fake/tag-amsg-schedule'));
        expect(calls).toHaveLength(1);
        expect(calls[0].args).toMatchObject({ send_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2} 09:00$/) });
    });

    it('哔哔：从提示词里抄到真实 requestId 和 postId', () => {
        const prompt = '在正常回复末尾输出 [[FRIEND_FEED_REPLY:{"requestId":"ffr_1","kind":"comment","postId":"p_9","comment":"1–2000字评论"}]]。';
        const { plan } = planResponse({ model: 'fake/tag-friend-feed', messages: [{ role: 'system', content: prompt }, { role: 'user', content: '在吗' }] });
        const { actions } = extractFriendFeedReplyTags((plan as ReplyPlan).content);
        expect(actions).toEqual([expect.objectContaining({ requestId: 'ffr_1', postId: 'p_9', kind: 'comment' })]);
    });

    it('表情包：splitResponse 切出单独的表情段', () => {
        expect(ChatParser.splitResponse(contentOf('fake/tag-sticker')).map(p => p.type)).toEqual(['text', 'emoji', 'text']);
    });

    it('戳一戳、转账、纪念日、新闻卡、定时消息：parseAndExecuteActions 真的落库', async () => {
        const saved = vi.spyOn(DB, 'saveMessage').mockResolvedValue(undefined as any);
        const anniversary = vi.spyOn(DB, 'saveAnniversary').mockResolvedValue(undefined as any);
        const scheduled = vi.spyOn(DB, 'saveScheduledMessage').mockResolvedValue(undefined as any);
        vi.spyOn(DB, 'getLatestHotNewsSnapshot').mockResolvedValue(null as any);
        const content = ['poke', 'transfer', 'add-event', 'news', 'schedule-message'].map(t => contentOf(`fake/tag-${t}`)).join('\n');
        const out = await ChatParser.parseAndExecuteActions(content, 'c-fake', '小明', () => {});
        expect(out).not.toMatch(/\[\[|\[schedule_message/);
        expect(saved.mock.calls.map(c => c[0].type)).toEqual(expect.arrayContaining(['interaction', 'transfer', 'news_card']));
        expect(anniversary).toHaveBeenCalledTimes(1);
        expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({ content: '早安，这是假模型排的消息' }));
    });
});

describe('分句与思考链', () => {
    it('multi-part 在云端切成多条推送，前端切成多个气泡', () => {
        const content = contentOf('fake/multi-part');
        expect(sanitizeIntoSegments(content).length).toBeGreaterThanOrEqual(5);
        expect(ChatParser.chunkText(content).length).toBeGreaterThanOrEqual(5);
    });

    it('thinking-field 走 reasoning_content，正文干净', () => {
        const { plan } = planResponse({ ...userTurn('嗨'), model: 'fake/thinking-field' });
        const parts = readAssistantMessage({ content: (plan as ReplyPlan).content, reasoning_content: (plan as ReplyPlan).reasoning });
        expect(parts.reasoning).toContain('先想一想');
        expect(parts.content).not.toContain('先想一想');
    });

    it('thinking-tag 的 <think> 块被拆出去', () => {
        const split = splitInlineThinking(contentOf('fake/thinking-tag'));
        expect(split.reasoning).toContain('先想一想');
        expect(split.content).not.toContain('<think>');
    });

    it('thinking-only 按空回复处理：extractContent 不拿思考补正文', () => {
        const { plan } = planResponse({ ...userTurn('嗨'), model: 'fake/thinking-only' });
        const p = plan as ReplyPlan;
        expect(extractContent({ choices: [{ message: { role: 'assistant', content: p.content, reasoning_content: p.reasoning }, finish_reason: 'stop' }] })).toBe('');
    });

    it('thinking-limit 被认成「达到输出上限且没有正文」', () => {
        const p = planResponse({ ...userTurn('嗨'), model: 'fake/thinking-limit' }).plan as ReplyPlan;
        const data = { choices: [{ message: { role: 'assistant', content: p.content, reasoning_content: p.reasoning }, finish_reason: p.finishReason }] };
        expect(isEmptyCompletionAtOutputLimit(data)).toBe(true);
    });
});

describe('应用内锁场景：目标和「教没教」都从真实教学文字里取', () => {
    // 用真实的 buildAppLockTeaching 拼提示词：教学措辞一改，场景取不到目标，这里跟着挂。
    const teaching = (appNames: string[], chatLockable: boolean, phonePresets: string[] | null = null) =>
        buildAppLockTeaching({ proactive: false, appNames, chatLockable, phonePresets, maxMinutes: 1440 });
    const lockReply = (tag: string, system: string) => (planResponse({
        model: `fake/tag-${tag}`, messages: [{ role: 'system', content: `你是小明的朋友。${system}` }, { role: 'user', content: '帮我锁一下' }],
    }).plan as ReplyPlan).content;
    const full = teaching(['彼方', '音乐'], true, ['学习']);

    it.each([
        ['lock', { op: 'lock', kind: 'app', target: '彼方', minutes: 2, note: expect.any(String) }, 'app_lock'],
        ['lock-chat', { op: 'lock', kind: 'chat', target: '自己', minutes: 2, note: expect.any(String) }, 'app_lock'],
        ['lock-phone', { op: 'lock', kind: 'phone', target: '默认', minutes: 1, note: expect.any(String) }, 'app_lock'],
        ['unlock', { op: 'unlock' }, 'app_unlock'],
    ])('tag-%s：客户端解析器和云端分类器都认出指令，正文不残留标签', (tag, directive, type) => {
        const content = lockReply(tag, full);
        const parsed = extractAppLockDirectives(content);
        expect(parsed.directives).toEqual([directive]);
        expect(parsed.cleanedText).not.toContain('[[');
        expect(parsed.cleanedText.length).toBeGreaterThan(0);
        const result = classifyLLMOutput(content);
        expect(result.kind).toBe('finish');
        if (result.kind !== 'finish') return;
        expect(result.directives.map(d => d.type)).toEqual([type]);
        expect(result.cleanedText).not.toContain('[[');
    });

    it('没连接 Latch 时 tag-lock-phone 不写标签', () => {
        expect(extractAppLockDirectives(lockReply('lock-phone', teaching(['彼方'], true))).directives).toEqual([]);
    });

    it('教学里没教 chat 时 tag-lock-chat 不写标签，tag-lock 照常', () => {
        const appsOnly = teaching(['彼方'], false);
        expect(extractAppLockDirectives(lockReply('lock-chat', appsOnly)).directives).toEqual([]);
        expect(extractAppLockDirectives(lockReply('lock', appsOnly)).directives).toEqual([expect.objectContaining({ target: '彼方' })]);
    });

    it('名单里没有 App 时 tag-lock 不写标签', () => {
        expect(extractAppLockDirectives(lockReply('lock', teaching([], true))).directives).toEqual([]);
    });

    it.each(Object.keys(LOCK_TAGS))('没有教学（角色没开应用锁）时 tag-%s 不写标签', tag => {
        const content = lockReply(tag, '');
        expect(content).not.toContain('[[');
        expect(extractAppLockDirectives(content).directives).toEqual([]);
    });

    it('锁标签不进 side-effects 合集：会把测试的人锁在 App 或窗口外面', () => {
        const { plan } = planResponse({ model: 'fake/side-effects', messages: [{ role: 'system', content: `${TAUGHT}${full}` }, { role: 'user', content: '在吗' }] }, 0);
        expect(extractAppLockDirectives((plan as ReplyPlan).content).directives).toEqual([]);
    });
});

it.each(Object.keys(INVITE_TAGS))('tag-%s：教过才写标签，写出来的客户端认得', kind => {
    const reply = (teaching: string) => {
        const { plan } = planResponse({ model: `fake/tag-${kind}`, messages: [{ role: 'system', content: teaching }, { role: 'user', content: '在吗' }] }, 0);
        return extractCharInviteDirectives((plan as ReplyPlan).content).directives;
    };
    expect(reply(buildCharInviteTeaching({ id: 'c', proactiveCall: 'allow', meetInviteEnabled: true }))).toEqual([expect.objectContaining({ kind })]);
    expect(reply('')).toEqual([]);
});

it('DATA_TAGS、LOCK_TAGS、INVITE_TAGS 和 SIDE_EFFECT_TAGS 不重名（场景名 tag-<name> 共用一个命名空间）', () => {
    const names = [...Object.keys(SIDE_EFFECT_TAGS), ...Object.keys(DATA_TAGS), ...Object.keys(LOCK_TAGS), ...Object.keys(INVITE_TAGS)];
    expect(new Set(names).size).toBe(names.length);
});

it('回连那一轮之后，App 交回工具结果时给收尾正文，不再重复打标签', () => {
    const lead = contentOf('fake/basic', '#fake:tag-recall 上个月聊了啥').split('\n')[0];
    // 照前端工具循环的样子：上一轮正文（剥掉回连标签）+ 一条 [系统: …] 工具结果；
    // 场景写在第一轮的 #fake: 里，这一轮已经读不到了。
    const { plan, scenario } = planResponse({ model: 'fake/basic', messages: [
        { role: 'user', content: '#fake:tag-recall 上个月聊了啥' },
        { role: 'assistant', content: lead },
        { role: 'user', content: '[系统: 你调取某个月的记忆，拿回了下面这些]\n{"ok":false}' },
    ] });
    expect(scenario).toBe('follow-up');
    expect(classifyLLMOutput((plan as ReplyPlan).content).kind).toBe('finish');
    expect((plan as ReplyPlan).content).toContain('工具结果拿到了');
});
