// 假模型的「这一轮该回什么」。零依赖的纯函数：不碰网络、不读时钟以外的环境，测试直接调。
// 场景清单与命名规则见 docs/fake-llm.md。标签语法全部照 App 真实解析器写，
// 改了解析器语法，worker/fake-llm/src/scenarios.parse.test.ts 会跟着挂。

import { detectAuxKind, AUX_KINDS, type AuxKind } from './auxRequests';
import { demoReplyFor } from './demo';
import { futureWallClock, messageText, userWords, type Message } from './text';

export interface ToolCall {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
}

export interface ReplyPlan {
    type: 'reply';
    model: string;
    content: string;
    reasoning?: string;
    toolCalls?: ToolCall[];
    finishReason: 'stop' | 'length' | 'tool_calls';
    /** 开始吐字之前先等多久。 */
    delayMs: number;
    /** >0 时逐字吐，每个字之间等这么久。 */
    charIntervalMs: number;
    /** 逐字吐时一次吐几个字，不写就是 1。只有演示示例会用。 */
    charsPerPiece?: number;
    promptTokens: number;
    completionTokens: number;
    /** 同一份请求前几次先回 503，次数记在 index.ts。 */
    busyFirst?: number;
}

export type Plan =
    | ReplyPlan
    | { type: 'http-error'; status: number; body: unknown; headers?: Record<string, string> }
    /** 连响应头都不给，等这么久再断。 */
    | { type: 'hang'; ms: number }
    /** 原样吐出去的坏数据：非流式用 body，流式用 sse。 */
    | { type: 'raw'; body: string; sse: string };

export interface PlanResult {
    plan: Plan;
    /** 实际生效的场景名（不带 fake/ 前缀）。 */
    scenario: string;
    /** 'main' 或某类辅助请求。 */
    requestKind: 'main' | AuxKind;
}

export const MODEL_PREFIX = 'fake/';
/** 应用内演示模式用的模型名（utils/demoModel.ts 的 DEMO_MODEL_ID）。 */
const DEMO_MODEL = 'fake/demo';

/** 应用内演示模式随请求带进来的归属信息，见 utils/demoModel.ts。 */
export interface DemoCall {
    /** 调用点的 ApiCallMeta.purpose；没写时是空串。 */
    purpose: string;
    /** 同一用途第几次请求，从 0 起。 */
    turn: number;
}
const DEFAULT_SCENARIO = 'basic';
/** 写在聊天里的一次性场景指令，例如用户发「#fake:side-effects 测一下」。 */
const INLINE_DIRECTIVE = /(?:^|[^\w])#fake:([\w./@-]+)/;
/** 定时任务的提示词会列出其他排程（带着它们的提示词），只认这一段之后的内容。 */
const SCHEDULED_TASK_MARK = '【本次任务】';
/**
 * 回连标签那一轮写在标签前面的话。App 下一轮把它当 assistant 上文交回来（标签剥掉），
 * 看到它就知道是「工具结果回来了」。不另加可见记号，免得用户在气泡里看到。
 */
const DATA_TAG_LEADS = ['我翻翻以前的记录。', '我搜一下。'];
/** 前端工具循环在上一轮正文为空时塞的占位（utils/amsg2ToolLoop.ts 的 TOOL_ROUND_PLACEHOLDER）。 */
const TOOL_ROUND_PLACEHOLDER = '(调用工具中)';
const MAX_DURATION_MS = 60 * 60_000;

// ─── 读请求 ───

function messagesOf(body: Record<string, unknown>): Message[] {
    return Array.isArray(body.messages) ? body.messages.filter(m => m && typeof m === 'object') as Message[] : [];
}

function lastUserText(messages: Message[]): string {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') return messageText(messages[i].content);
    }
    return '';
}

/** 上一轮是工具调用（原生 tool_calls 或回连标签），这一轮该给收尾正文了。 */
export function isFollowUpRound(messages: Message[]): boolean {
    const last = messages[messages.length - 1];
    if (last?.role === 'tool') return true;
    const prev = messages[messages.length - 2];
    if (prev?.role !== 'assistant') return false;
    const text = messageText(prev.content);
    return DATA_TAG_LEADS.includes(text.trim()) || text.trim() === TOOL_ROUND_PLACEHOLDER || Array.isArray(prev.tool_calls);
}

function inlineDirective(messages: Message[]): string | null {
    const all = messages.map(m => messageText(m.content)).join('\n');
    const at = all.lastIndexOf(SCHEDULED_TASK_MARK);
    const scope = at >= 0 ? all.slice(at + SCHEDULED_TASK_MARK.length) : lastUserText(messages);
    return scope.match(INLINE_DIRECTIVE)?.[1] ?? null;
}

function parseDuration(raw: string | undefined, fallbackMs: number): number {
    if (!raw) return fallbackMs;
    const m = raw.match(/^(\d+)(ms|s|m)$/);
    if (!m) return fallbackMs;
    const n = Number(m[1]) * (m[2] === 'ms' ? 1 : m[2] === 's' ? 1000 : 60_000);
    return Math.min(n, MAX_DURATION_MS);
}

// ─── 副作用标签 ───
// 每一条的语法出处写在后面；以 App 解析器为准，这里只是照抄。

interface Ctx {
    messages: Message[];
    requestText: string;
    lastUser: string;
    tools: Array<{ type?: string; function?: { name?: string; parameters?: any } }>;
    now: number;
}

/** 真实的哔哔待办 requestId 只在提示词里有，抄过来才能真落地；没有就用占位，App 只记一条警告。 */
function friendFeedTag(ctx: Ctx): string {
    const example = ctx.requestText.match(/\[\[FRIEND_FEED_REPLY:(\{.*?\})\]\]/);
    let action: Record<string, unknown> = { requestId: 'fake-request', kind: 'comment', postId: 'fake-post', comment: '' };
    if (example) {
        try { action = JSON.parse(example[1]); } catch { /* 用占位 */ }
    }
    if (action.kind === 'comment' || !action.kind) action = { ...action, kind: 'comment', comment: '假模型路过，留个评论～' };
    return `[[FRIEND_FEED_REPLY:${JSON.stringify(action)}]]`;
}

/**
 * taughtBy：提示词里出现这串才说明这一轮教了这个标签，合集场景才带上它。真模型不会写没教过的标签；
 * 判据取教学句里独有的那截，不取标签名本身：聊天历史里漏过一次的标签也会让标签名出现在请求里。
 * 带上的话，没开 2.0 时正文排程会原样露成一条气泡，合集看起来像坏了。单个 tag- 场景不看这个。
 */
export const SIDE_EFFECT_TAGS: Record<string, { describe: string; line: (ctx: Ctx) => string; taughtBy?: string }> = {
    // utils/chatPrompts.ts「戳一戳」；前端 utils/chatParser.ts，云端 worker/amsg/src/classifier.ts
    poke: { describe: '戳一戳', line: () => '戳你一下～\n[[ACTION:POKE]]' },
    // utils/transferFormat.ts extractTransferCommands；to 只能是 user
    transfer: { describe: '角色给用户转账', line: () => '这个给你，拿去买奶茶。\n[[ACTION:TRANSFER|to=user|amount=52.00]]' },
    // utils/chatParser.ts ADD_EVENT
    'add-event': { describe: '记一个纪念日', line: ctx => `这天我记下来了。\n[[ACTION:ADD_EVENT | 假模型纪念日 | ${futureWallClock(ctx.now, false).slice(0, 10)}]]` },
    // utils/chatParser.ts schedule_message：| 两边各一个空格，时间必须在未来；taughtBy 取 utils/chatPrompts.ts 的教学句
    'schedule-message': { describe: '本地定时消息 [schedule_message]', taughtBy: '单独起一行输出: `[schedule_message', line: ctx => `明早叫你起床。\n[schedule_message | ${futureWallClock(ctx.now, true)} | fixed | 早安，这是假模型排的消息]` },
    // utils/amsgFireSchedule.ts extractFireScheduleTextCalls：2.0 的正文排程，单独一行；taughtBy 取同文件正文模式的教学句
    'amsg-schedule': { describe: '2.0 正文排程 schedule_active_message(...)', taughtBy: '单独输出一行 schedule_active_message(', line: ctx => `到时候我再来找你。\nschedule_active_message(${JSON.stringify({ send_at: futureWallClock(ctx.now, false), prompt_hint: '假模型排的回访' })})` },
    // utils/scheduleChangeParse.ts；要今天日程里真有这个时段才会落地
    'change-schedule': { describe: '改今天的日程', line: () => '那我晚上改去超市。\n[[ACTION:CHANGE_SCHEDULE | 18:30 | 去超市]]' },
    // utils/chatParser.ts MUSIC_ACTION：前端要「正在一起听」才会出卡片，否则静默剥掉
    music: { describe: '一起听歌', line: () => '我也来听！\n[[MUSIC_ACTION:join]]' },
    // utils/realtimeWorldCore.ts 教的新闻卡
    news: { describe: '热搜新闻卡', line: () => '你看这个热搜。\n[[NEWS_CARD: 微博|假模型测试热搜]]' },
    // utils/lifeRecords.ts；角色要开着生活记录代记才会落地
    life: { describe: '生活记录代记一笔支出', line: () => '打车钱我帮你记上了。\n[[LIFE:EXPENSE|38|打车]]' },
    // utils/chatOutputStylePrompt.ts SEND_EMOJI；找不到这个表情会退成文字气泡
    sticker: { describe: '发表情包', line: () => '嘿嘿\n[[SEND_EMOJI: 开心]]\n表情发出去了' },
    // utils/applyAssistantPostProcessing.ts QUOTE：行首，引用用户原话
    quote: { describe: '引用用户的话', line: ctx => `[[QUOTE: ${userWords(ctx.lastUser) || '你好'}]]\n我在回你这句。` },
    // utils/friendFeedReplyFormat.ts extractFriendFeedReplyTags
    'friend-feed': { describe: '哔哔（好友圈）评论', line: friendFeedTag },
    // utils/customApps/shortcuts.ts buildCustomAppShortcutBlock：照抄清单里列出的第一个标签，参数的「值」原样留着；没有清单时用占位，App 核对不过、只记一条警告
    'app-shortcut': {
        describe: '发起自定义 App 的快捷方式', taughtBy: '### 应用快捷方式',
        line: ctx => `我帮你点开这个。\n${ctx.requestText.match(/标签：(\[\[APP:[^\]]+\]\])/)?.[1] ?? '[[APP:com.example.fake:open]]'}`,
    },
};

/** 回连标签：会让 App 再请求一轮模型，下一轮由 isFollowUpRound 认出来给收尾正文。 */
export const DATA_TAGS: Record<string, { describe: string; line: () => string }> = {
    // utils/chatPrompts.ts RECALL，classifier DATA_TAGS 里叫 recall
    recall: { describe: '回连：翻月度记忆', line: () => `${DATA_TAG_LEADS[0]}\n[[RECALL: 2026-10]]` },
    // classifier DATA_TAGS web_search
    search: { describe: '回连：联网搜索', line: () => `${DATA_TAG_LEADS[1]}\n[[SEARCH: 假模型测试关键词]]` },
};

// 判据全部取自 utils/appLockPrompt.ts buildAppLockTeaching 的教学句，不取标签名（理由同 taughtBy）。
const LOCK_TAUGHT = '解开你设下的全部锁：';
const LOCK_CHAT_TAUGHT = '锁聊天窗口时目标写联系人的名字';
const LOCK_PHONE_TAUGHT = '锁手机时，白名单以外的 App 和网站全都打不开';
const LOCK_APP_LIST = /能锁的 App 只有这些：([^、。\n]+)/;
// 没写标签时说清缺的是哪一样：测试的人看到这句就知道该去开哪个开关。
const LOCK_NOT_TAUGHT = '这轮提示词没教应用锁的写法，假模型不写锁标签。（角色资料页的「应用锁」没开，或者设置 › 应用锁里什么都没勾）';
const LOCK_NO_APP = '这轮提示词里没有可锁的 App，假模型不写锁标签。（设置 › 应用锁里没有勾选 App）';
const LOCK_NO_CHAT = '这轮提示词没教锁聊天窗口，假模型不写锁标签。（设置 › 应用锁里的「联系人聊天窗口」没开）';
const LOCK_NO_PHONE = '这轮提示词没教锁手机，假模型不写锁标签。（设置 › 应用锁里没有连接 Latch，或密钥已失效）';
const lockNotTaught = (ctx: Ctx, missing: string) => ctx.requestText.includes(LOCK_TAUGHT) ? missing : LOCK_NOT_TAUGHT;

/**
 * 应用内锁（docs/app-lock.md）。不放进 SIDE_EFFECT_TAGS、不进合集：合集是一次看全卡片用的，
 * 夹一把锁会把测试的人挡在某个 App 外面，锁自己窗口更是直接把结果盖住。
 * 只在提示词教了时才写标签（真模型不会写没教过的）；时长 2 分钟，方便等它到期。
 */
export const LOCK_TAGS: Record<string, { describe: string; line: (ctx: Ctx) => string }> = {
    // utils/appLockParse.ts extractAppLockDirectives；目标是教学里列出的第一个可锁 App
    lock: {
        describe: '应用内锁：锁教学里第一个可锁的 App 2 分钟',
        line: ctx => {
            const app = ctx.requestText.match(LOCK_APP_LIST)?.[1]?.trim();
            return app ? `先别玩${app}了，歇一会儿。\n[[ACTION:LOCK | app | ${app} | 2 | 假模型锁的，两分钟后自动解开]]` : lockNotTaught(ctx, LOCK_NO_APP);
        },
    },
    'lock-chat': {
        describe: '应用内锁：锁和自己的聊天窗口 2 分钟',
        line: ctx => ctx.requestText.includes(LOCK_CHAT_TAUGHT)
            ? '我先冷静两分钟，等会儿再聊。\n[[ACTION:LOCK | chat | 自己 | 2 | 假模型锁的窗口，两分钟后自动解开]]'
            : lockNotTaught(ctx, LOCK_NO_CHAT),
    },
    // 连接了 Latch 时会真的锁住手机，时长取最短的 1 分钟
    'lock-phone': {
        describe: '应用内锁：锁手机 1 分钟（需连接 Latch，会锁住真机）',
        line: ctx => ctx.requestText.includes(LOCK_PHONE_TAUGHT)
            ? '手机先放下，歇一分钟。\n[[ACTION:LOCK | phone | 默认 | 1 | 假模型锁的，一分钟后自动解开]]'
            : lockNotTaught(ctx, LOCK_NO_PHONE),
    },
    unlock: {
        describe: '应用内锁：解开这个角色设下的全部锁',
        line: ctx => ctx.requestText.includes(LOCK_TAUGHT) ? '好啦，都给你解开了。\n[[ACTION:UNLOCK]]' : LOCK_NOT_TAUGHT,
    },
};

/**
 * 主动来电与见面邀请（docs/character-invites.md）。来电会全屏响铃，同样不进合集。
 * 判据取自 utils/charInvitePrompt.ts 的教学句。
 */
const inviteLine = (taughtBy: string, line: string) => (ctx: Ctx) =>
    ctx.requestText.includes(taughtBy) ? line : '这轮提示词没教这种写法，假模型不写标签。（角色资料页的「主动来电与见面邀请」没允许，或和 TA 的见面还没结束）';
export const INVITE_TAGS: Record<string, { describe: string; line: (ctx: Ctx) => string }> = {
    // utils/charInviteParse.ts extractCharInviteDirectives
    call: { describe: '角色主动来电', line: inviteLine('### 给对方打电话', '等一下，我直接打给你。\n[[ACTION:CALL | 假模型想讲个睡前故事]]') },
    meet: { describe: '角色发来见面邀请', line: inviteLine('### 邀请对方见面', '今天天气不错。\n[[ACTION:MEET | 江边的长椅 | 出来走走吧，假模型在这里等你]]') },
};

// ─── 正文素材 ───

const BASIC_LINES = (ctx: Ctx) => [
    `收到啦，你刚才说的是「${userWords(ctx.lastUser)}」。`,
    '这是假模型的回复，没有调用真实模型。',
];

/**
 * 应用内演示模式（utils/demoModel.ts）的回复：用户和审核人员看得到，不用测试术语。
 * 不复述用户的话：电话、见面、小屋等场景的最后一条 user 是 App 塞的指令，复述出来就是把提示词摆给人看。
 */
const DEMO_LINES = [
    '你好呀，这里是演示模式。',
    '这是演示模式的固定回复，不是 AI 生成的。',
    '在「设置 → API 配置」里接入自己的模型服务后，就能真正聊起来了。',
];

// 群聊导演模式要一份 [{charId, content}] 数组，纯文本会被判成「格式无法解析」。
// 标题出自 utils/groupChat/prompts.ts buildDirectorInstruction，成员档案头出自 utils/groupChat/requestPipeline.ts。
// 轮流发言模式每位成员单独请求、要的就是纯文本，不用特殊处理。
const GROUP_DIRECTOR_MARK = '### 【AI 导演任务指令 (Director Mode)】';
const GROUP_MEMBER_ID = /<<< 角色档案 START: [^\n]*? \(ID: ([^)\n]+)\) >>>/g;
// 轮询模式的编排请求要 {timeline, callbacks}；回空时间线，成员的草稿按顺序补上，不提示编排失败。
// 标题出自 utils/groupChat/orchestrate.ts buildOrchestratorSystemPrompt。
const GROUP_ORCHESTRATOR_MARK = '【系统：群聊编排】';

// 小屋进门（apps/RoomApp.tsx initializeRoomState）要 JSON，纯文本会掉进降级，把每件家具写成英文占位。
// items 留空：点家具时 App 显示自己的中文默认句，也不往聊天里写记录；不带 todoList / notebookEntry，它们会写进聊天。
const ROOM_INIT_MARK = '### [Room Initialization - Batch Generation]';

function demoReply(ctx: Ctx): string {
    if (ctx.requestText.includes(ROOM_INIT_MARK)) {
        return JSON.stringify({ actorStatus: '在房间里', welcomeMessage: DEMO_LINES.join('\n'), items: {} });
    }
    if (ctx.requestText.includes(GROUP_ORCHESTRATOR_MARK)) return JSON.stringify({ timeline: [], callbacks: [] });
    if (!ctx.requestText.includes(GROUP_DIRECTOR_MARK)) return DEMO_LINES.join('\n');
    const [first, second] = new Set([...ctx.requestText.matchAll(GROUP_MEMBER_ID)].map(m => m[1]));
    // 认不出成员时只能回纯文本，App 会提示格式无法解析
    if (!first) return DEMO_LINES.join('\n');
    // 两位成员各说一段；content 里一行一个气泡
    return JSON.stringify(second
        ? [{ charId: first, content: DEMO_LINES[0] }, { charId: second, content: DEMO_LINES.slice(1).join('\n') }]
        : [{ charId: first, content: DEMO_LINES.join('\n') }]);
}

const MULTI_PART = [
    '先说第一句。',
    '再说第二句，这句稍微长一点，用来看看推送和气泡在中等长度下的样子。',
    '',
    '空一行之后是第三句。',
    '---',
    '分隔线后面的第四句。',
    '最后一句很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长，看看长句会不会被截断。',
].join('\n');

const THINKING = '先想一想：用户在测试思考链。我应该给出一段思考，再给正文。';

// ─── 场景 ───

type Build = (ctx: Ctx, param?: string) => Plan;

const tokens = (text: string) => Math.max(1, Math.ceil(text.length / 2));

function reply(ctx: Ctx, content: string, extra: Partial<ReplyPlan> = {}): ReplyPlan {
    const plan: ReplyPlan = {
        type: 'reply', model: '', content, finishReason: 'stop', delayMs: 0, charIntervalMs: 0,
        promptTokens: Math.max(1, Math.ceil(JSON.stringify(ctx.messages).length / 4)), completionTokens: 0, ...extra,
    };
    plan.completionTokens = tokens(plan.content + (plan.reasoning ?? '') + JSON.stringify(plan.toolCalls ?? ''));
    return plan;
}

const openAiError = (status: number, message: string, type: string, code: string) =>
    ({ type: 'http-error' as const, status, body: { error: { message, type, code } }, ...(status === 429 ? { headers: { 'Retry-After': '1' } } : {}) });

function pickTool(ctx: Ctx) {
    const tools = ctx.tools.filter(t => t?.function?.name);
    return tools.find(t => t.function!.name === 'schedule_active_message') ?? tools[0];
}

/** 按 JSON Schema 的 required 填最小参数，免得工具执行端因为缺参直接拒。 */
function minimalArgs(ctx: Ctx, schema: any): Record<string, unknown> {
    const args: Record<string, unknown> = {};
    const props = schema?.properties ?? {};
    for (const key of Array.isArray(schema?.required) ? schema.required : []) {
        const type = props[key]?.type;
        if (key === 'send_at') args[key] = futureWallClock(ctx.now, false);
        else if (Array.isArray(props[key]?.enum)) args[key] = props[key].enum[0];
        else args[key] = type === 'number' || type === 'integer' ? 1 : type === 'boolean' ? false : type === 'array' ? [] : type === 'object' ? {} : '假模型';
    }
    if (props.prompt_hint && !args.prompt_hint) args.prompt_hint = '假模型排的回访';
    return args;
}

/** 演示模式里看得到，不带调试用语，也不把工具返回的原文摆出来。 */
const DEMO_FOLLOW_UP = '好了，我看过结果了。\n演示模式里就先到这一步，接入自己的模型服务后，我会照着结果接着往下说。';

const followUpText = (ctx: Ctx) => {
    const last = ctx.messages[ctx.messages.length - 1];
    const result = messageText(last?.content).replace(/\s+/g, ' ').slice(0, 60);
    return `工具结果拿到了：${result || '（空）'}\n这是假模型在工具之后的收尾回复。`;
};

interface ScenarioDef { describe: string; build: Build; /** 带参数的场景：匹配 `名字-参数` */ param?: RegExp; examples?: string[] }

export const SCENARIOS: Record<string, ScenarioDef> = {
    basic: { describe: '两行普通回复，带上用户最后一句', build: ctx => reply(ctx, BASIC_LINES(ctx).join('\n')) },
    demo: { describe: '应用内演示模式的固定回复', build: ctx => reply(ctx, demoReply(ctx)) },
    'side-effects': {
        describe: '所有副作用标签一次全出（不含回连标签；两种排程只在提示词教了时才带）',
        build: ctx => reply(ctx, Object.values(SIDE_EFFECT_TAGS)
            .filter(t => !t.taughtBy || ctx.requestText.includes(t.taughtBy))
            .map(t => t.line(ctx)).join('\n')),
    },
    ...Object.fromEntries(Object.entries(SIDE_EFFECT_TAGS).map(([name, tag]) => [`tag-${name}`, {
        describe: `单个标签：${tag.describe}`, build: (ctx: Ctx) => reply(ctx, tag.line(ctx)),
    }])),
    ...Object.fromEntries(Object.entries(DATA_TAGS).map(([name, tag]) => [`tag-${name}`, {
        describe: `${tag.describe}；工具结果回来的下一轮给收尾正文`,
        build: (ctx: Ctx) => reply(ctx, tag.line()),
    }])),
    ...Object.fromEntries(Object.entries(LOCK_TAGS).map(([name, tag]) => [`tag-${name}`, {
        describe: `${tag.describe}；角色没开应用锁时不写标签`, build: (ctx: Ctx) => reply(ctx, tag.line(ctx)),
    }])),
    ...Object.fromEntries(Object.entries(INVITE_TAGS).map(([name, tag]) => [`tag-${name}`, {
        describe: `${tag.describe}；角色没允许时不写标签`, build: (ctx: Ctx) => reply(ctx, tag.line(ctx)),
    }])),
    'multi-part': { describe: '多句、多段、空行、--- 分隔、长短混合，切出多条气泡和推送', build: ctx => reply(ctx, MULTI_PART) },
    delay: {
        describe: '先等一段时间再回多句回复；等待期间吐保活字节。例：delay-30s、delay-6m（超过定时主动消息的 4 分钟总时长）、delay-11m（超过即时对话和云端生成的 10 分钟上限）',
        param: /^delay-(\d+(?:ms|s|m))$/, examples: ['delay-10s', 'delay-6m'],
        build: (ctx, p) => reply(ctx, MULTI_PART, { delayMs: parseDuration(p, 10_000) }),
    },
    'slow-stream': {
        describe: '逐字慢吐，默认每字 120ms。例：slow-stream-50ms',
        param: /^slow-stream-(\d+ms)$/, examples: ['slow-stream', 'slow-stream-50ms'],
        build: (ctx, p) => reply(ctx, MULTI_PART, { charIntervalMs: parseDuration(p, 120) }),
    },
    'thinking-field': { describe: 'reasoning_content 字段 + 正文', build: ctx => reply(ctx, BASIC_LINES(ctx).join('\n'), { reasoning: THINKING }) },
    'thinking-tag': { describe: '正文里的 <think> 标签 + 正文', build: ctx => reply(ctx, `<think>${THINKING}</think>\n${BASIC_LINES(ctx).join('\n')}`) },
    'thinking-only': { describe: '只有思考、正文为空（应当按空回复处理）', build: ctx => reply(ctx, '', { reasoning: THINKING }) },
    'thinking-limit': {
        describe: '思考把输出上限用光：只有思考、正文为空，finish_reason: length（应当说明是输出上限太小）',
        build: ctx => reply(ctx, '', { reasoning: THINKING, finishReason: 'length' }),
    },
    error: {
        describe: '返回 HTTP 错误码。例：error-401、error-429、error-500、error-502',
        param: /^error-(\d{3})$/, examples: ['error-401', 'error-429', 'error-500', 'error-502'],
        build: (_ctx, p) => {
            const status = Number(p) || 500;
            if (status === 401) return openAiError(401, 'Incorrect API key provided (fake-llm).', 'invalid_request_error', 'invalid_api_key');
            if (status === 429) return openAiError(429, 'Rate limit reached (fake-llm).', 'rate_limit_error', 'rate_limit_exceeded');
            return openAiError(status, `Upstream returned ${status} (fake-llm).`, 'server_error', `fake_${status}`);
        },
    },
    'busy-twice': { describe: '同一份请求前两次回 503，第三次正常回复（测自动重试）', build: ctx => reply(ctx, BASIC_LINES(ctx).join('\n'), { busyFirst: 2 }) },
    hang: {
        describe: '连响应头都不回，默认 30 分钟后才断。例：hang-90s',
        param: /^hang-(\d+(?:ms|s|m))$/, examples: ['hang'],
        build: (_ctx, p) => ({ type: 'hang', ms: parseDuration(p, 30 * 60_000) }),
    },
    'error-body': {
        describe: 'HTTP 200，但 body 是错误对象（流式时是一帧 data: {"error":…}）',
        build: () => {
            const error = JSON.stringify({ error: { message: 'Upstream error inside a 200 response (fake-llm).', type: 'server_error', code: 'fake_error_body' } });
            return { type: 'raw', body: error, sse: `data: ${error}\n\n` };
        },
    },
    empty: { describe: '正常结构，正文是空字符串', build: ctx => reply(ctx, '') },
    truncated: { describe: 'finish_reason: length，正文停在半句', build: ctx => reply(ctx, '这句话说到一半就被截断了，因为', { finishReason: 'length' }) },
    'bad-json': {
        describe: 'HTTP 200，body 是写了一半的 JSON（流式时是坏掉的 data 帧）',
        build: () => ({
            type: 'raw',
            body: '{"id":"chatcmpl-fake","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"半截',
            sse: 'data: {"id":"chatcmpl-fake","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"半截\n\ndata: [DONE]\n\n',
        }),
    },
    'tool-call': {
        describe: '原生 tool_calls：先调请求里的一个工具（有 schedule_active_message 就调它），拿到结果后给正文',
        build: ctx => {
            const tool = pickTool(ctx);
            if (!tool) return reply(ctx, '这次请求没带 tools，假模型没有工具可调。');
            const call: ToolCall = {
                id: `call_fake_${ctx.now.toString(36)}`,
                type: 'function',
                function: { name: tool.function!.name!, arguments: JSON.stringify(minimalArgs(ctx, tool.function!.parameters)) },
            };
            return reply(ctx, '', { toolCalls: [call], finishReason: 'tool_calls' });
        },
    },
};

/** /v1/models 列出来的名字：固定场景 + 带参数场景的几个示例 + 几个针对辅助请求的示例。 */
export function listModelIds(): string[] {
    const ids: string[] = [];
    for (const [name, def] of Object.entries(SCENARIOS)) {
        if (def.param) ids.push(...(def.examples ?? []));
        else ids.push(name);
    }
    ids.push('error-500@emotion', 'bad-json@emotion', 'delay-6m@emotion', 'busy-twice@emotion');
    return ids.map(id => MODEL_PREFIX + id);
}

function resolveScenario(name: string): { def: ScenarioDef; param?: string } | null {
    if (SCENARIOS[name] && !SCENARIOS[name].param) return { def: SCENARIOS[name] };
    for (const def of Object.values(SCENARIOS)) {
        if (!def.param) continue;
        if (def.examples?.includes(name) && !def.param.test(name)) return { def }; // 不带参数的默认写法，如 hang、slow-stream
        const m = name.match(def.param);
        if (m) return { def, param: m[1] };
    }
    return null;
}

/** 浏览器的定时器最短约 4 毫秒，靠缩短间隔快不起来，所以间隔固定，长文一次多吐几个字：最多这么多次，约两三秒。 */
const TYPING_INTERVAL_MS = 20;
const TYPING_MAX_PIECES = 100;

/** 示例回复 → 应答计划。台词类的像打字一样吐，短的一次一个字。 */
function demoPlan(ctx: Ctx, call: DemoCall, wantsStream: boolean): ReplyPlan | null {
    const found = demoReplyFor({ ...ctx, ...call });
    if (found === null) return null;
    const { content, reasoning, typing } = typeof found === 'string' ? { content: found, reasoning: undefined, typing: false } : found;
    return reply(ctx, content, {
        ...(reasoning ? { reasoning } : {}),
        ...(typing ? { delayMs: wantsStream ? 300 : 900 } : {}),
        ...(typing && wantsStream ? {
            charIntervalMs: TYPING_INTERVAL_MS,
            charsPerPiece: Math.ceil(Array.from(content + (reasoning ?? '')).length / TYPING_MAX_PIECES),
        } : {}),
    });
}

/** demo 只由应用内演示模式传入；带着它时按用途给示例，聊天里的 #fake: 指令不生效。 */
export function planResponse(body: Record<string, unknown>, now = Date.now(), demo?: DemoCall): PlanResult {
    const messages = messagesOf(body);
    const ctx: Ctx = {
        messages,
        requestText: messages.map(m => messageText(m.content)).join('\n'),
        lastUser: lastUserText(messages),
        tools: Array.isArray(body.tools) ? body.tools as Ctx['tools'] : [],
        now,
    };
    const model = typeof body.model === 'string' ? body.model : '';
    const inApp = model === DEMO_MODEL ? demo : undefined;
    const example = inApp && demoPlan(ctx, inApp, body.stream === true);
    if (example) return { plan: { ...example, model }, scenario: `demo:${inApp.purpose}`, requestKind: 'main' };

    const fromModel = model.startsWith(MODEL_PREFIX) ? model.slice(MODEL_PREFIX.length) : DEFAULT_SCENARIO;
    const requested = (inApp ? null : inlineDirective(messages)) ?? fromModel;
    const [scenarioName, target] = requested.split('@');

    const auxKind = detectAuxKind(ctx.requestText, messages);
    const requestKind = auxKind ?? 'main';
    // 场景默认只作用在主回复上；写了 @kind 就只作用在那类辅助请求上。
    const applies = target ? target === requestKind : requestKind === 'main';

    let plan: Plan;
    let scenario: string;
    if (requestKind === 'main' && isFollowUpRound(messages)) {
        // 工具结果回来的那一轮：不管场景是什么都给收尾正文。场景常常是写在第一轮用户消息里的
        // #fake: 指令，这一轮的最后一条 user 已经换成了工具结果，读不到它了。
        scenario = 'follow-up';
        plan = reply(ctx, model === DEMO_MODEL ? DEMO_FOLLOW_UP : followUpText(ctx));
    } else if (applies) {
        const found = resolveScenario(scenarioName);
        scenario = found ? scenarioName : `unknown:${scenarioName}`;
        plan = found
            ? found.def.build(ctx, found.param)
            : reply(ctx, `假模型不认识场景「${scenarioName}」。可用场景见 GET /v1/models。`);
    } else if (auxKind) {
        scenario = `default@${auxKind}`;
        plan = reply(ctx, AUX_KINDS[auxKind].reply(ctx.requestText, ctx.lastUser, model === DEMO_MODEL));
    } else {
        scenario = DEFAULT_SCENARIO;
        plan = SCENARIOS.basic.build(ctx);
    }
    if (plan.type === 'reply') plan.model = model || MODEL_PREFIX + DEFAULT_SCENARIO;
    return { plan, scenario, requestKind };
}
