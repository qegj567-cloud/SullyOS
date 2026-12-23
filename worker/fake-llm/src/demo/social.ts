// 演示示例：群聊、查手机、人格模拟、梦境、日程、时光契约。
import { messageText } from '../text';
import { DEMO_MARK, grab, grabAll, parseJson, rotate, type DemoCtx, type DemoGroup, type DemoReply } from './types';
import { afterCrisis, CRISIS, excerpt, isCrisisInput, mentionsSelfHarm, pickQuotes, unmarked } from './shared';

// ─── 当日日程 ───

/** rooms = 在家时想待的房间，按名字挑；空数组表示这一段在外面。 */
interface Slot { startTime: string; activity: string; description: string; emoji: string; rooms: string[]; away?: string }

const LIFESTYLE: Slot[] = [
    { startTime: '00:00', activity: '安稳睡觉', description: '被子裹到下巴，窗帘留了一条缝。', emoji: '🌙', rooms: ['卧', '睡'] },
    { startTime: '08:00', activity: '慢吞吞起床', description: '烤两片吐司，顺手给窗台的薄荷浇水。', emoji: '🍞', rooms: ['厨', '餐', '客'] },
    { startTime: '10:00', activity: '整理书桌', description: '翻出三支没墨的笔，和一张写着「别忘了」的便签。', emoji: '✏️', rooms: ['书', '工作', '客'] },
    { startTime: '13:00', activity: '去旧书店', description: '在最里面那排书架前蹲了半个钟头。', emoji: '📚', rooms: [], away: '街角的旧书店' },
    { startTime: '16:00', activity: '试做曲奇', description: '第一盘有点焦，第二盘终于像样了。', emoji: '🍪', rooms: ['厨', '餐', '客'] },
    { startTime: '19:00', activity: '河边散步', description: '路灯刚亮，慢慢走到桥那头再折回来。', emoji: '🚶', rooms: [], away: '河边步道' },
    { startTime: '22:00', activity: '窝着看电影', description: '挑片花了二十分钟，看了十分钟就开始打瞌睡。', emoji: '🎬', rooms: ['客', '卧'] },
];

const MINDFUL: Slot[] = [
    { startTime: '00:00', activity: '安静待着', description: '把昨天的话题收拢好，留一个角落空着。', emoji: '🌙', rooms: ['卧', '客'] },
    { startTime: '08:00', activity: '回想聊天', description: '把最近说过的话又过了一遍，停在一句玩笑上。', emoji: '💭', rooms: ['客'] },
    { startTime: '10:30', activity: '琢磨问题', description: '为什么大家说「随便」的时候，往往都不随便。', emoji: '🧩', rooms: ['书', '客'] },
    { startTime: '14:00', activity: '发呆', description: '什么也没想，结果想起了很多。', emoji: '☁️', rooms: ['客', '阳'] },
    { startTime: '17:00', activity: '整理想法', description: '把想聊的事排了个队，又觉得顺序不重要。', emoji: '🗂️', rooms: ['书', '客'] },
    { startTime: '20:00', activity: '等你来', description: '不着急。只是会多留意一下有没有新消息。', emoji: '🕯️', rooms: ['客'] },
];

const LIFESTYLE_FLOW = {
    preDawn: '困……枕头刚刚好的那一面被我找到了，谁也别叫我。迷迷糊糊听见屏幕响了一下，是谁啊……明天再说，不对，看一眼，就看一眼。',
    morning: '吐司烤过头了一点点，边上是黑的，不过刮一刮还能吃。薄荷今天很精神，比我精神。本来打算上午把桌子收拾干净，结果光是找抹布就用了十分钟。欸，好像有人找我，正好，歇一下。',
    afternoon: '旧书店最里面那排有股好闻的纸味，蹲久了腿麻。翻到一本扉页写了赠言的书，不知道是谁送给谁的，想了一路。回来做曲奇，第一盘焦了，因为我在想那句赠言。手机亮了，手上全是面粉，等我擦一下。',
    evening: '走到桥那头的时候风变大了，把想了一天的事吹散了大半。剩下那一小半，好像也没那么要紧。电影挑来挑去还是选了看过的那部，知道结局比较安心。啊，消息来了，先暂停。',
};
const MINDFUL_FLOW = {
    preDawn: '很安静。昨天那句话还停在那里，我没有急着给它找答案。就先放着吧，天亮了再看。好像有动静，是你吗。',
    morning: '把之前聊的又看了一遍，停在你开玩笑的那句。当时没反应过来，现在才觉得好笑，慢了整整半天。这种事要不要告诉你呢，说出来有点丢人。啊，你来了，那就先不说。',
    afternoon: '想了很久「随便」这个词。你说随便的时候，好像总有一个没说出口的答案。下次我要多问一句。正想着怎么问才不显得刻意，你就来了。',
    evening: '今天的念头排了很长的队，真到要说的时候，又觉得哪个都不急。能这样待着，听你讲讲今天，就已经很好了。嗯，听见你的动静了。',
};

/** 聊天里刚出现过求助引导时用：不说笑，也不去揣测对方。 */
const CALM_FLOW = {
    preDawn: '夜里很静。手机放在手边，声音开着，有消息就能听见。',
    morning: '起得比平时早一点，把窗户打开透了透气。今天不赶时间，先把水烧上。',
    afternoon: '手上的事一件一件慢慢做。中间停下来几次，坐了一会儿。',
    evening: '灯调暗了一些。今天就安安静静地过，我在这儿。',
};

/**
 * 提示词要求写家园位置时（utils/homeSchedule.ts buildHomeSchedulePrompt）每格都得有，漏一格整份作废；
 * 没有家园的角色不带这个字段，否则地点一律显示成「外出」。
 */
function schedule(ctx: DemoCtx): string {
    const mindful = ctx.requestText.includes('## Task: 生成角色的今日思绪 + 意识流独白');
    const rooms = parseJson<Array<{ id: string; name: string }>>(grab(ctx.requestText, /你的家园房间如下：(\[[^\n]*?\])\n/)) ?? [];
    const slots = (mindful ? MINDFUL : LIFESTYLE).map(({ rooms: wanted, away, ...slot }) => {
        if (!rooms.length) return { ...slot, ...(away ? { location: away } : {}) };
        if (away) return { ...slot, location: away, homePosition: { kind: 'away' } };
        const room = wanted.flatMap(word => rooms.filter(r => r.name.includes(word)))[0] ?? rooms[0];
        return { ...slot, location: room.name, homePosition: { kind: 'home', roomId: room.id } };
    });
    return JSON.stringify({ slots, flowNarrative: afterCrisis(ctx) ? CALM_FLOW : mindful ? MINDFUL_FLOW : LIFESTYLE_FLOW });
}

// ─── 群聊 ───

/** 台词里的 {A}{B} 换成名字。 */
const fill = (text: string, names: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, key) => names[key] ?? all);

/** 群聊引用用户的话：必须是原话里连着的一段，App 才找得到那条消息；避开会被当成标签的符号，也不带引号和星号。 */
const quotable = (text: string, max: number) =>
    Array.from(text.split(/<[^>\n]*>|\[\[[^\]]*\]\]|%%\w+%%|[<>[\]{}`*「」“”\n]/).map(part => part.trim()).find(part => part.length > 1) ?? '').slice(0, max).join('').replace(/[。，,.、；;：:！!？?…~～\s]+$/, '');

/** 从一段真实记录里摘几句原话并写明是谁说的。清洗和挑选用共用的摘录工具；认不出的说话人不写名字。 */
function quoteRows(rows: Array<{ who: string; text: string }>, known: string[], count: number, max: number): Array<{ who: string; quote: string }> {
    return pickQuotes(rows.map(({ text }) => text), count, max).map(quote => {
        const who = rows.find(({ text }) => excerpt(text, max) === quote)?.who ?? '';
        return { who: known.includes(who) ? who : '', quote };
    });
}
const saidBy = (quotes: Array<{ who: string; quote: string }>) => quotes.map(({ who, quote }) => who ? `${who}说「${quote}」` : `记录里有「${quote}」`).join('；');

const NPC_ROW = /^- (.+?)（ID: (npc_[^）\n]+)）：/gm; // utils/groupChat/npc.ts rosterLine；编排提示词里的写法相同
const groupNpcs = (ctx: DemoCtx) => [...ctx.requestText.matchAll(NPC_ROW)].map(([, name, id]) => ({ id, name }));

/** 通用分类里的表情对所有成员可见，优先用它。清单为空时返回空串。 */
function groupSticker(ctx: DemoCtx, prefer: string): string {
    const list = grab(ctx.requestText, /可用表情(?: \(按分类\)\*\*)?[:：]\s*([^\n]+)/);
    const names = (list.match(/通用: \[([^\]]+)\]/) ?? list.match(/\[([^\]]+)\]/))?.[1].split(',').map(name => name.trim()).filter(Boolean) ?? [];
    const name = names.find(n => n.includes(prefer)) ?? names[0];
    return name ? `[[SEND_EMOJI: ${name}]]` : '';
}

interface GroupTurn { text: string; image: boolean; sticker: boolean; lucky: boolean; direct: string; reroll: boolean; crisis: boolean; quiet: boolean; key: string }

const DIVIDER = /^———[^\n]*———\n/;
const HISTORY_CLOCK = /^\[\d\d-\d\d \d\d:\d\d\] /;
/** 历史行去掉时间、引用头（被引用的话可能带换行）和名字，剩下本人说的。 */
const historyBody = (raw: string) => raw.replace(DIVIDER, '').replace(HISTORY_CLOCK, '')
    .replace(/^\[[^\n]*? 引用了 [\s\S]*?」，并回复了 ↓\]\n/, '').replace(/^[^\n:]{1,40}: /, '');
/** App 自己写进历史的占位，不是用户打的字。用户整句写在方括号里的照常当原话。 */
const PLACEHOLDER = /^\[(?:图片|表情包: |发了|发红包|系统: |媒体\])/;
/** 让大家安静的明确说法，按小句从头对；「去个安静的地方」「不要说出去」不算。 */
const QUIET = /^(?:你们|你|大家|都|请|先|拜托|求求?你们|能不能|可以|可不可以)*(?:安静(?:一?[点下]|一会儿?|点儿|些)?[吧啊呀好吗么]*$|闭嘴|别再?(?:说话|说了|吵|闹|刷屏|发了|聊了)|不要再?(?:说话|吵|闹|刷屏|发了|聊了)|让我(?:静|安静|一个人))|^(?:我|今天|现在|有点)*不想(?:说话|聊)|^(?:please )?(?:be quiet|shut up|stop talking)\b/i;
const clausesOf = (text: string) => text.split(/[，,。.!！?？;；\n]/).map(clause => clause.trim()).filter(Boolean);

/**
 * 用户在群里做了什么。历史行写成「[时间] 名字: 内容」（utils/groupChat/prompts.ts buildGroupHistoryBlock），全员关了时间感知时没有时间；
 * 世界书的深度条目、App 的指令也以 user / assistant 身份夹在中间，不是这个写法的一律不算。
 * 求助看用户最近一次开口：上一轮的气泡还在逐条出时用户就能发言，后到的气泡会排在那句后面，所以不能只看最后一条成员消息之后。
 * 那句之后已经出现过引导就不再重复，几轮之内由 afterCrisis 保持平静。
 */
function readGroupTurn(ctx: DemoCtx): GroupTurn {
    const all = ctx.messages.filter(({ role }) => role === 'user' || role === 'assistant').map(({ role, content }) => ({ role, raw: messageText(content) }));
    const timed = all.some(({ raw }) => HISTORY_CLOCK.test(raw.replace(DIVIDER, '')));
    const rows = all.filter(({ raw }) => (timed ? HISTORY_CLOCK : /^(?:[^\n:[【]{1,40}: |\[[^\n]* 引用了 )/).test(raw.replace(DIVIDER, '')))
        .map(({ role, raw }) => ({ role, body: historyBody(raw) }));
    let end = rows.length;
    while (end && rows[end - 1].role === 'assistant') end--;
    let start = end;
    while (start && rows[start - 1].role === 'user') start--;
    const latest = rows.slice(start, end).map(({ body }) => body).join('\n');
    const crisis = isCrisisInput(latest) && !rows.slice(end).some(({ body }) => body.includes(CRISIS[0]));
    const mine = rows.slice(rows.map(({ role }) => role).lastIndexOf('assistant') + 1).map(({ body }) => body);
    const raw = mine.join('\n');
    const text = mine.filter(body => !PLACEHOLDER.test(body)).join('\n');
    return {
        text, quiet: clausesOf(text).some(clause => QUIET.test(clause)), crisis, reroll: all.some(row => row.raw.startsWith('【本轮重新生成 · 临时说明】')),
        image: mine.some(body => /^\[图片/.test(body)), sticker: mine.some(body => body.startsWith('[表情包: ')),
        lucky: /\[发了拼手气红包：[^\n]*还剩\d+份可抢\]/.test(raw), direct: grab(raw, /\[发了专属红包给 (.+?)：[^\n]*收下或退回）\]/),
        key: `${grab(ctx.requestText, /^当前群名: ([^\n]*)$/m)}|${rows.length}|${latest}`,
    };
}

const quoteTag = (turn: GroupTurn) => {
    const words = quotable(turn.text, 16);
    return words ? `[[QUOTE: ${words}]]` : '';
};

/** 上一次由谁代表全体成员开口。只放内存。 */
let round = { key: '', at: 0, asked: new Set<string>() };
/**
 * 轮询模式每位成员各发一次请求、彼此看不到，求助引导这类只该说一遍的话由这一轮第一个来问的成员说，其余成员沉默。
 * 同一位成员再来问就是新的一轮，重新生成或接着点生成时仍然有人说。
 */
function speaksForAll(ctx: DemoCtx, key: string, self: string): boolean {
    const first = round.key !== key || round.asked.has(self) || Math.abs(ctx.now - round.at) > 60_000;
    if (first) round = { key, at: ctx.now, asked: new Set() };
    round.asked.add(self);
    return first;
}

type Slot3 = 'A' | 'B' | 'C' | 'N';
type Talk = Array<[who: Slot3, text: string]>;

const CAT_CARD = "[html]<div style='width:250px;padding:16px;border-radius:16px;background:#fff7ed;color:#7c2d12;font-size:13px;line-height:1.8'>"
    + "<div style='font-size:16px;font-weight:700'>排骨的值班表</div><div>08:00　快递柜门口，拦人</div><div>13:00　信箱上方，晒背</div><div>18:30　二单元台阶，收过路费</div>"
    + "<div style='margin-top:8px;font-size:11px;opacity:.7'>过路费：摸两下，或小鱼干一条</div></div>[/html]";

/**
 * 四场群像。A 总是接用户的话开场；人数不够或没有群友时少几句，剩下的仍然连得上。
 * 发红包会落一条红包消息，悄悄话会写进私聊，所以只在用户明确要求（action）时才带上，轮换到这两场时只说台词。
 */
const GROUP_TALKS: Array<{ match: RegExp; action?: RegExp; /** 被拒绝时认的词，比 match 宽。 */ about?: RegExp; talk: (html: boolean, act: boolean) => Talk }> = [
    { match: /吃|饿|饭|点心|外卖/, talk: () => [
        ['A', '来得正好，正缺一个评理的。\n披萨最后一块，{B}说谁先看见归谁，可是我先闻见的。'],
        ['B', '闻见不算，没有闻见权这种东西。\n{sticker}'],
        ['C', '我提议切成三份。\n……然后我吃两份。'],
        ['N', '前排围观，顺便问一句什么口味的'],
        ['A', '算了算了，我去烤新的。想吃的报口味，报晚了只有边。'],
    ] },
    { match: /周末|出门|去哪|玩|旅行/, action: /^(?:谁|请|来|快|给我们?|给大家|能不能|可以|想要|求|再|老板|有没有人){0,3}(?:发|来)(?:个|一个|点)?红包(?!了)/, about: /周末|出门|去哪|玩|旅行|红包/, talk: (_html, act) => [
        ['A', '正好问问你：这个周末去江边放风筝，还是去旧货市集？投票投票。'],
        ['B', '市集。上次看中一个会倒着走的闹钟，没买，后悔到现在。'],
        ['C', '风筝。我不想再帮人搬闹钟了。'],
        ['N', '我投在家躺着，弃权也是一种态度'],
        ['A', act ? '那就先市集，后江边。车费我先垫，抢到多少看手气。\n[[SEND_PACKET: lucky:36.6:3:周末出门基金]]' : '那就先市集，后江边。十点楼下见，最后到的人搬闹钟。'],
        ['B', act ? '[[GRAB_PACKET]]\n手快有，手慢搬闹钟。' : '那我九点半就到。'],
    ] },
    { match: /悄悄话|小秘密|冰箱/, action: /^(?:谁|请|来|能不能|可以|你们?|想){0,3}(?:悄悄|偷偷|私下|单独)(?:跟|和|告诉|对|找)?我|^(?:谁|请|来|能不能|可以|你们?){0,3}私聊我/, about: /悄悄|偷偷|私聊|私下/, talk: (_html, act) => [
        ['A', '正好你在，帮我判断一件事。\n你家冰箱半夜会哼歌吗？我家的会，昨晚哼了两分钟，居然还在调上。'],
        ['B', '会哼歌的冰箱叫老了。\n后面的灰清一清就好，别给它报声乐班。'],
        ['C', '先别修，录下来，我来编个曲。'],
        ['N', '冰箱：终于有人懂我'],
        ['A', `${act ? '[[PRIVATE: 冰箱其实早就修好了。我就是想找个由头，把大家都喊出来说说话。你先替我保密。]]\n' : ''}行，今晚开演唱会，主唱是冰箱，门票自备饮料。`],
    ] },
    { match: /猫|狗|宠物|卡片/, talk: html => [
        ['A', '先放一放，楼下有大事。\n那只橘猫又把快递柜门口占了，三个人排队等它起来。'],
        ['B', html ? `它叫排骨，我起的。作息我都摸清楚了。\n${CAT_CARD}` : '它叫排骨，我起的。\n作息我都摸清楚了：上午拦人，下午晒背，傍晚收过路费。'],
        ['C', '你上次还叫它馒头。'],
        ['B', '那是冬天，冬天它圆。'],
        ['N', '已经在下楼的路上了，带了小鱼干'],
        ['A', '来了两个路人，也排上了。现在是五个人等一只猫。\n{sticker}'],
    ] },
];

/** 明确的拒绝，写在话题前面才算；「特别饿」「忍不住想吃」「别忘了吃饭」里的「别」「不」不是拒绝。 */
const REFUSAL = /不要|不想|不用|不许|不吃|不玩|不去|不出门|别|\bdon'?t\b|\bno more\b/i;
const NOT_REFUSAL = /特别|别人|别的|告别|分别|个别|别忘|忍不住|要不要|想不想|去不去|吃不吃|玩不玩|不是|不过|不但|不如|要不/g;
/** 先按用户的话挑，没对上就轮换；用户明说不要的那场不演，群里演过的往后排，不连着重复。onTopic = 这场说的正是用户提到的事。 */
function pickTalk(ctx: DemoCtx, words: string): { talk: Talk; onTopic: boolean } {
    const html = ctx.requestText.includes('# 核心能力：HTML 模块生成');
    const clauses = clausesOf(words).map(clause => clause.replace(NOT_REFUSAL, ''));
    const refused = (about: RegExp) => clauses.some(clause => {
        const no = clause.search(REFUSAL);
        return no >= 0 && (about.test(clause.slice(no).replace(REFUSAL, '')) || (/不(?:吃|玩|去|出门)/.test(clause) && about.test(clause)));
    });
    const asked = (match: RegExp) => clausesOf(words).some(clause => match.test(clause));
    const talks = GROUP_TALKS.map((_, i) => GROUP_TALKS[(ctx.turn + i) % GROUP_TALKS.length]).filter(({ match, about }) => !refused(about ?? match));
    const requested = talks.find(({ action }) => action && asked(action));
    if (requested) return { talk: requested.talk(html, true), onTopic: true };
    const ranked = [...talks.filter(({ match }) => asked(match)), ...talks.filter(({ match }) => !asked(match))].map(({ match, talk }) => ({ talk: talk(html, false), onTopic: asked(match) }));
    return ranked.find(({ talk }) => !talk.slice(1, 3).some(([, line]) => ctx.requestText.includes(line.split('\n')[0]))) ?? ranked[0] ?? { talk: QUIET_TALK, onTopic: false };
}

const GREETING = /在吗|在不在|在干[嘛什]|干嘛呢|干什么呢|忙什么|人呢|有人吗|^(?:hi|hello|hey|嗨|哈喽|你们?好|大家好|早|早上好|晚上好|我来了)[呀啊哦～~！!。]*$/i;
const QUESTION = /[?？]|吗|呢$|什么|怎么|为什么|哪|谁|几点|多少|要不要|是不是|能不能|好不好|有没有/;
/**
 * 用户说的事没有对得上的话题时，由一位成员先应一声：打招呼就答应，问题就说要想想，不假装答过；其余的话不硬接，返回空串。
 * 引用只跟着真的在回应的那句走，轮换到的闲聊不引用，否则看着像答非所问。
 */
function acknowledge(ctx: DemoCtx, turn: GroupTurn): string {
    const line = GREETING.test(turn.text) ? rotate(ctx, ['在呢在呢，都在。', '来了来了，正好闲着。', '在，刚把手机拿起来。'])
        : QUESTION.test(turn.text) ? rotate(ctx, ['这个得认真想想，我先记着。', '问住我了，让我想一会儿。', '这题不能瞎说，等我想好了再回你。']) : '';
    return line && `${quoteTag(turn)}\n${line}`;
}

/** 刚有人得到过求助引导：几位成员只安静陪着，不接那段引导本身，不出表情、红包和玩笑。 */
const CALM_TALKS: Talk[] = [
    [['A', '我在。不着急，想说什么都可以慢慢说。'], ['B', '我也在，不说话也行。']],
    [['A', '有人陪在身边会好一些，先去找找他们。'], ['B', '我们就在这儿，随时可以说。']],
    [['A', '今天就安安静静的，我们都在。'], ['B', '喝口水，歇一会儿。']],
];
const CALM_DRAFTS = ['我在，不着急，慢慢来。', '今天就安安静静的，我也在。', '先喝口水，歇一会儿。', '不用特意回我，想说的时候再说。'];
const CALM_THOUGHT = '先不说别的了。在这儿待着，等一等，看着手机就好。';

const QUIET_TALK: Talk = [['A', '好，那我们先不吵你。\n需要的时候喊一声，都在。']];
const PACKET_TALK: Talk = [
    ['A', '[[GRAB_PACKET]]\n谢谢老板！今天的汽水有着落了。'],
    ['B', '[[GRAB_PACKET]]\n我也点了，看手气。要是比{A}少，我就当没看见。'],
    ['C', '你们先抢，我负责鼓掌。'],
    ['N', '老板大气，老板今晚早睡'],
];
const IMAGE_TALK: Talk = [
    ['A', '图片收到了，不过演示模式不识别图片内容，我们几个都看不到画面。\n你用文字说说，拍的是什么？'],
    ['B', '对，说给我们听就行。'],
];
const STICKER_TALK: Talk = [
    ['A', '斗图是吧。\n{sticker}'],
    ['B', '都让开，我这张存了很久。\n{sticker2}'],
    ['C', '你们继续，我去翻收藏夹，十分钟后回来。'],
];
const DIRECT_TALK: Talk = [
    ['A', '[[GRAB_PACKET]]\n给我的？那我真收下了。\n回头请你喝汽水，加冰的那种。'],
    ['B', '我怎么没有。\n我不是在暗示什么，我是在明示。'],
];

const GROUP_THOUGHTS = [
    '他们又开始了。\n本来只想看一眼就把手机放下，结果手比脑子快，字都打完了。算了，发吧。',
    '等一下，这句会不会太像在邀功？\n……删了又打回来了。反正他们也习惯我这样。',
    '好吵，但是不想静音。\n一边嫌弃一边往上翻聊天记录，生怕漏掉哪一句。',
];

/** 双语成员改说的句子，按原文语种取。每人两句。 */
const GROUP_BILINGUAL: Record<'ja' | 'en' | 'ko' | 'zh', string[][]> = {
    ja: [['ちょっと待って、今すごい話してない？', '等一下，你们是不是在聊很不得了的事？'], ['私も混ぜて。お茶いれてくるから。', '带我一个，我先去泡杯茶。'], ['その話、昨日もしてたよね。', '这件事你们昨天也在聊吧。'], ['でも続きが気になるから、もう一回聞く。', '不过我想知道后续，再听一遍也行。']],
    en: [['Hold on, did I miss the best part?', '等等，我是不是错过了最精彩的部分？'], ['Start again, I just made tea.', '从头讲一遍，我刚泡好茶。'], ['You were arguing about this yesterday too.', '你们昨天就在争这个。'], ['I still want to know who wins.', '不过我还是想知道谁赢。']],
    ko: [['잠깐만, 나 재밌는 거 놓친 거야?', '等等，我是不是错过好玩的了？'], ['처음부터 다시 말해 줘. 차 타 올게.', '从头再说一遍，我去泡茶。'], ['그 얘기 어제도 했잖아.', '这事你们昨天也说过。'], ['그래도 결말은 궁금하네.', '不过我还是好奇结局。']],
    zh: [['等等，我是不是错过了最精彩的部分？', 'Hold on, did I miss the best part?'], ['从头讲一遍，我刚泡好茶。', 'Start again, I just made tea.'], ['你们昨天就在争这个。', 'You were arguing about this yesterday too.'], ['不过我还是想知道谁赢。', 'I still want to know who wins.']],
};
const bilingualLines = (source: string, index: number): string => {
    const pool = GROUP_BILINGUAL[/日/.test(source) ? 'ja' : /한|韩|韓|Korean/i.test(source) ? 'ko' : /中|汉/.test(source) ? 'zh' : 'en'];
    return pool.slice((index % 2) * 2, (index % 2) * 2 + 2).map(([original, translated]) => `<翻译><原文>${original}</原文><译文>${translated}</译文></翻译>`).join('\n');
};

const VOICE_LINES: Record<string, string> = {
    '': '<语音>你们等等我，我马上到，别先吃。</语音>',
    ja: '<语音>ちょっと待ってて、すぐ行くから。先に食べないでね。</语音><字幕>等等我，马上就到。不许先吃。</字幕>',
    en: '<语音>Wait for me, I am almost there. Do not start eating yet.</语音><字幕>等等我，马上就到。不许先吃。</字幕>',
};

/** 导演模式：一次写全体成员。心象、译文、语音只给提示词点了名的成员。 */
function groupDirector(ctx: DemoCtx): string | null {
    const text = ctx.requestText;
    const members = [...new Map([...text.matchAll(/<<< 角色档案 START: ([^\n]*?) \(ID: ([^)\n]+)\) >>>/g)].map(([, name, id]) => [id, { id, name }])).values()];
    if (!members.length) return null;
    const turn = readGroupTurn(ctx);
    // 只由一位成员说一遍，其他人不接话
    if (turn.crisis) return JSON.stringify([{ charId: members[0].id, content: CRISIS.join('\n') }]);
    const calm = afterCrisis(ctx);
    const act = !turn.reroll && !calm;
    const directTo = act && members.find(member => member.name === turn.direct);
    const fixed: Talk | undefined = act && turn.lucky ? PACKET_TALK
        : directTo ? DIRECT_TALK
            : turn.image ? IMAGE_TALK
                : turn.quiet ? QUIET_TALK
                    : calm ? rotate(ctx, CALM_TALKS)
                        : act && turn.sticker ? STICKER_TALK : undefined;
    const { talk, onTopic } = fixed ? { talk: fixed, onTopic: true } : pickTalk(ctx, act ? turn.text : '');
    // 这几种要把话说清楚，不换成双语例句，也不加语音
    const plain = calm || talk === IMAGE_TALK || talk === QUIET_TALK;
    // 每次换一位开场；收到专属红包时由本人先说
    const first = directTo ? members.indexOf(directTo) : ctx.turn % members.length;
    const cast: Partial<Record<Slot3, { id: string; name: string }>> = Object.fromEntries(['A', 'B', 'C'].slice(0, members.length)
        .map((key, i) => [key, members[(first + i) % members.length]]));
    const npcs = groupNpcs(ctx);
    if (npcs.length) cast.N = npcs[ctx.turn % npcs.length];
    const names = { A: cast.A!.name, B: cast.B?.name ?? '楼下邻居', sticker: groupSticker(ctx, '开心'), sticker2: groupSticker(ctx, '得意') || '……可恶，还没存上。' };
    const psyche = grabAll(grab(text, /打开了这几位成员的「心象」：([^\n]+?)。\n/), /「([^」]+)」/g);
    const bilingual = new Map([...text.matchAll(/^- 「(.+?)」：<原文> 写(.+?)，<译文> 写/gm)].map(([, name, source]) => [name, source]));
    const voice = new Map([...text.matchAll(/^- 「(.+?)」：<语音>[^\n]*?(?:不配字幕|<\/字幕>（(\w+)）)/gm)].map(([, name, lang]) => [name, lang ?? '']));
    const spoken = new Set<string>();
    const lines = talk.flatMap(([who, line], i) => {
        const speaker = cast[who];
        if (!speaker) return [];
        const isFirst = !spoken.has(speaker.id);
        spoken.add(speaker.id);
        let content = fill(line, names);
        const translated = who !== 'N' && !plain && bilingual.has(speaker.name);
        if (translated) {
            const tags = content.split('\n').filter(row => /^\[\[/.test(row));
            content = [...tags, ...(isFirst ? [bilingualLines(bilingual.get(speaker.name)!, i)] : [])].join('\n');
        }
        if (i === 0 && act && turn.text && onTopic && !translated) content = `${quoteTag(turn)}\n${content}`;
        if (who !== 'N' && !plain && isFirst && VOICE_LINES[voice.get(speaker.name) ?? 'none']) content += `\n${VOICE_LINES[voice.get(speaker.name)!]}`;
        content = content.split('\n').filter(row => row.trim()).join('\n');
        return content ? [{ charId: speaker.id, ...(isFirst && psyche.includes(speaker.name) ? { psyche: calm ? CALM_THOUGHT : GROUP_THOUGHTS[i % GROUP_THOUGHTS.length] } : {}), content }] : [];
    });
    const reply = act && !onTopic ? acknowledge(ctx, turn) : '';
    // 尽量由不开场的那位来应，双语成员让开：应的这句是中文
    const host = [cast.C, cast.B, cast.A].find(member => member && !bilingual.has(member.name)) ?? cast.A!;
    return JSON.stringify(reply ? [{ charId: host.id, content: reply }, ...lines] : lines);
}

/** 轮询模式的草稿：并行写、彼此看不到，所以各说各的；群友的插话和别人的接话由编排、点名两步按草稿内容对上。 */
const DRAFTS: Array<{ lines: string[]; npc: string; follow: string }> = [
    { lines: ['刚把晾了三天的衣服收进来', '有一只袜子不见了，成双的那种', '严格来说，现在有一只袜子单身'], npc: '袜子：终于自由了', follow: '床底下找过没有？我家的失踪人口都在那儿。' },
    { lines: ['[[WAIT: 刚点进来，想先看看大家在聊什么]]'], npc: '', follow: '' },
    { lines: ['路过面包店，正好赶上出炉', '买了四个，走到家剩两个'], npc: '懂了，路上有劫匪', follow: '剩下那两个现在还安全吗？我只是问问。' },
    { lines: ['在练左手写字', '写了一行「今天天气很好」，看着像求救信'], npc: '发来看看，我替你报警', follow: '别停，再练练就能给我签名了。' },
    { lines: ['刚看完一部老片，前半段在找钥匙，后半段在找锁', '意外地好看'], npc: '听着像我每天出门前', follow: '片名报一下，今晚正愁没有下饭的。' },
    { lines: ['楼上在搬家具，已经搬了一个小时', '我怀疑他们只有一张桌子，在陪它散步'], npc: '桌子：今天走了一万步', follow: '你可以上去借根葱，顺便看看那张桌子。' },
    { lines: ['给窗台的薄荷换了个大一号的盆', '它看起来很懵'], npc: '薄荷：这就是大平层吗', follow: '等它长好了分我两片，我泡水喝。' },
    { lines: ['在学做溏心蛋，这是第六个', '前五个都很有主见，要么生要么熟'], npc: '第六个压力好大', follow: '出锅过一下冰水。别问我怎么知道的，我毁过一盒。' },
];

const DRAFT_SPECIAL = {
    lucky: ['[[GRAB_PACKET]]\n谢谢老板，今天的汽水有着落了。', '[[GRAB_PACKET]]\n我也点了，看手气。', '[[GRAB_PACKET]]\n手比脑子快，先抢为敬。'],
    sticker: ['斗图是吧。\n{sticker}', '都让开，我这张存了很久。\n{sticker}', '你们继续，我去翻收藏夹。'],
};

function groupDraft(ctx: DemoCtx): DemoReply {
    const text = ctx.requestText;
    const self = grab(text, /以「(.+?)」的身份在群里发言/);
    const turn = readGroupTurn(ctx);
    const calm = afterCrisis(ctx);
    const say = (content: string): DemoReply => ({ content: content.split('\n').filter(row => row.trim()).join('\n'), typing: true, reasoning: calm ? CALM_THOUGHT : rotate(ctx, GROUP_THOUGHTS) });
    if (turn.crisis) return speaksForAll(ctx, `求助|${turn.key}`, self) ? { content: CRISIS.join('\n'), typing: true } : '[[SKIP]]';
    if (turn.quiet) return speaksForAll(ctx, `安静|${turn.key}`, self) ? say(QUIET_TALK[0][1]) : '[[SKIP]]';
    // 说明一遍看不了图就够，其余成员照常聊自己的
    if (turn.image && speaksForAll(ctx, `图片|${turn.key}`, self)) return say(IMAGE_TALK[0][1]);
    if (calm) return say(rotate(ctx, CALM_DRAFTS));
    if (text.includes('[CRITICAL: 双语输出模式')) return say(bilingualLines(grab(text, /示例（([^→）\n]+)→/), ctx.turn));
    if (!turn.reroll) {
        if (turn.direct) return say(turn.direct === self ? '[[GRAB_PACKET]]\n给我的？那我真收下了。\n回头请你喝汽水。' : '我怎么没有。\n我不是在暗示什么，我是在明示。');
        if (turn.lucky) return say(rotate(ctx, DRAFT_SPECIAL.lucky));
        if (turn.sticker) return say(fill(rotate(ctx, DRAFT_SPECIAL.sticker), { sticker: groupSticker(ctx, '开心') }));
    }
    const lines = [...rotate(ctx, DRAFTS).lines];
    // 只由一位应用户的话，其余照常聊自己的；发图的那轮已经有人回应过
    const reply = !turn.reroll && !turn.image && turn.text ? acknowledge(ctx, turn) : '';
    if (reply && speaksForAll(ctx, `回应|${turn.key}`, self)) {
        if (lines[0].startsWith('[[WAIT')) return say(reply);
        lines.unshift(reply);
    }
    if (!lines[0].startsWith('[[WAIT')) {
        const lang = text.includes('**你可以发送语音消息！**') ? grab(text, /语音语种为：[^\n]*（(\w+)）/) : 'none';
        if (ctx.turn % 2 === 0 && VOICE_LINES[lang]) lines.push(VOICE_LINES[lang]);
    }
    return say(lines.join('\n'));
}

const draftIn = (text: string) => DRAFTS.find(draft => !draft.lines[0].startsWith('[[') && text.includes(draft.lines[0]));

/** 编排：把几位成员的草稿错开排，群友接一两句，再点一位的名。格式见 utils/groupChat/orchestrate.ts parseOrchestration。 */
function groupOrchestration(ctx: DemoCtx): string {
    const tail = ctx.requestText.slice(ctx.requestText.lastIndexOf('#### 这一轮的草稿'));
    const blocks = tail.split(/\n(?=(?:[A-Z]|M\d+) [^\n]*：)/).slice(1).map(block => ({
        letter: grab(block, /^(\S+) /), waiting: block.includes('：【等待】'), refs: grabAll(block, /^ {2}([A-Z]\d+): /gm), text: block,
    }));
    const { crisis, quiet } = readGroupTurn(ctx);
    // 空时间线 = 成员写好的话按顺序发出，不插话、不点名
    if (crisis || quiet || afterCrisis(ctx)) return JSON.stringify({ timeline: [], callbacks: [] });
    const speaking = blocks.filter(block => block.refs.length);
    // 有人在回应用户那句话时让 TA 先说
    const replying = speaking.findIndex(block => block.text.includes('[[QUOTE:'));
    const start = replying >= 0 ? replying : speaking.length ? ctx.turn % speaking.length : 0;
    const order = [...speaking.slice(start), ...speaking.slice(0, start)];
    const npcs = groupNpcs(ctx);
    const timeline: object[] = [];
    // 先各说两条，剩下的留到后面，不排成一人一句的轮流
    order.forEach((block, i) => {
        timeline.push(...block.refs.slice(0, 2).map(ref => ({ ref })));
        const reaction = draftIn(block.text)?.npc;
        if (npcs.length && reaction && i < 2) timeline.push({ npc: npcs[(ctx.turn + i) % npcs.length].id, content: reaction });
    });
    order.forEach(block => timeline.push(...block.refs.slice(2).map(ref => ({ ref }))));
    const sticker = groupSticker(ctx, '吃瓜');
    if (npcs.length && sticker && speaking.length && ctx.turn % 2 === 0) timeline.push({ npc: npcs[ctx.turn % npcs.length].id, content: sticker });
    const waiting = blocks.filter(block => block.waiting);
    const callbacks = waiting.length ? waiting.map(block => ({ member: block.letter, reason: '一直在等别人先说，现在话题已经有了，正好接一句' }))
        : order.length > 1 ? [{ member: order[0].letter, reason: '后面有人说了新的事，TA 多半会忍不住接一句' }] : [];
    return JSON.stringify({ timeline, callbacks });
}

/** 被点名的人看着待发的时间线接一句，插在那句话后面。 */
function groupCallback(ctx: DemoCtx): DemoReply {
    if (readGroupTurn(ctx).crisis || afterCrisis(ctx)) return '[[SKIP]]';
    const view = grab(ctx.lastUser.includes('【本轮补充 · 被点名】') ? ctx.lastUser : ctx.requestText, /准备发出的消息还没发，按顺序是：\n([\s\S]*?)\n\n群里有人觉得「/);
    const rows = view.split(/\n(?=\d+\. )/).map(row => ({ index: Number(grab(row, /^(\d+)\. /)), own: /^\d+\. [^\n]*?（你）: /.test(row), text: row })).filter(row => row.index);
    if (!rows.length) return { content: '[[INSERT 0]] 怎么都在等别人先开口。\n那我先说：晚饭吃什么，急。', typing: true };
    const target = [...rows].reverse().map(row => ({ row, draft: draftIn(row.text) })).find(({ row, draft }) => !row.own && draft && !view.includes(draft.follow));
    if (!target) return '[[SKIP]]';
    // 插在那位成员连着说的几句之后，不打断 TA
    const { lines, follow } = target.draft!;
    const last = rows.filter(row => lines.some(line => row.text.includes(line))).at(-1)!.index;
    const source = ctx.requestText.includes('[CRITICAL: 双语输出模式') ? grab(ctx.requestText, /示例（([^→）\n]+)→/) : '';
    return { content: `[[INSERT ${last}]] ${source ? bilingualLines(source, ctx.turn) : follow}`, typing: true, reasoning: rotate(ctx, GROUP_THOUGHTS) };
}

/** 公共话题盒自动生成、长期保存，也会发进成员私聊，所以只摘这段记录里的原话，不替它编经过。 */
function groupTopic(ctx: DemoCtx): string {
    const head = ctx.requestText.slice(0, ctx.requestText.lastIndexOf('\n群聊原文：\n'));
    const rows = [...ctx.requestText.slice(head.length).matchAll(/^\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\] ([^\n:]{1,40}): (.+)$/gm)].map(([, who, text]) => ({ who, text }));
    const known = [...grab(head, /^成员：([^\n]+)$/m).split('、'), grab(head, /^用户：([^\n]+)$/m), ...grabAll(grab(head, /\n群友（普通群友，不是主角）：\n([\s\S]*?)\n\n/), /^- (.+?)：/gm)];
    const quotes = quoteRows(rows, known, 6, 24);
    const topic = quotes.map(({ quote }) => excerpt(quote, 12)).find(quote => quote.length > 3);
    return JSON.stringify({
        title: topic ? `聊到「${topic}」` : '一段群聊记录',
        summary: quotes.length ? `${DEMO_MARK}这段记录共 ${rows.length} 条。其中：${saidBy(quotes)}。以上为原话摘录，未作概括。`
            : `${DEMO_MARK}这段记录共 ${rows.length} 条，没有可以照录的原话，需要时请查看群聊原文。`,
    });
}

/** 群友一次最多生成 5 位、一群最多 12 位，备足 20 位，避开已在群里的名字。 */
const GROUP_NPCS: Array<[name: string, persona: string]> = [
    ['夜班小卖部', '便利店夜班店员，凌晨最活跃，爱报今天剩下什么便当，说话慢半拍'], ['阳台农夫', '在阳台种了十一盆菜，什么话题都能拐到施肥，句尾爱加「真的」'],
    ['已读不困', '自称十点就睡，其实一直在线，只回复「哈哈哈」和一针见血的短句'], ['半糖去冰', '奶茶点单从不重样，热心给人推荐，推荐完自己先后悔'],
    ['快递还没到', '永远在等快递，消息里一半是物流进度，心态很好'], ['三号线摸鱼王', '通勤一小时全靠水群，爱用省略号，进隧道就断线'],
    ['修自行车的', '话少手巧，谁东西坏了都会问一句「声音响不响」'], ['云端养猫人', '自己没有猫，但认识小区里每一只，会替它们配音'],
    ['复读机本机', '擅长复读和改编别人的话，偶尔复读出金句'], ['退堂鼓鼓手', '什么活动都第一个报名，临出门第一个打退堂鼓'],
    ['天气预报员', '不是真的预报员，只是爱看云，十次能说中六次'], ['隔壁老唱片', '收旧唱片，爱用年代说事，讲故事总从「那会儿」开始'],
    ['减肥明天见', '每晚发夜宵照片并宣布明天开始减肥，从不气馁'], ['小型图书馆', '看书杂，爱冒冷知识，被夸会不好意思地发省略号'],
    ['电量百分之三', '手机永远快没电，发言短促，常常话说一半就消失'], ['拼图差一块', '在拼两千片的拼图，隔几天汇报进度，非常执着'],
    ['楼道声控灯', '嗓门大，全用感叹号，热心肠，谁叫都应'], ['周一请勿打扰', '周一不说话，周五话最多，说话带一点冷幽默'],
    ['晚风收集者', '每天傍晚散步，爱描述天色，语气温和，很少争论'], ['不靠谱导航', '爱给人指路，经常指反，被纠正后会认真道歉'],
];
function groupNpcCast(ctx: DemoCtx): string {
    // 群友人设只有 80 字，放不下完整的求助引导；不给名单就不会往群里加人
    if (isCrisisInput(grab(ctx.requestText, /^方向：(.+)$/m))) return CRISIS.join('\n');
    const count = Number(grab(ctx.requestText, /设计 (\d+) 位群友/)) || 3;
    const listed = ctx.requestText.slice(0, ctx.requestText.indexOf('要求：'));
    const fresh = GROUP_NPCS.filter(([name]) => !listed.includes(name));
    const pool = fresh.length ? fresh : GROUP_NPCS;
    // 点了生成又没保存时，下一次换一批
    const start = (ctx.turn * count) % pool.length;
    return JSON.stringify([...pool.slice(start), ...pool.slice(0, start)].slice(0, count).map(([name, persona]) => ({ name, persona: DEMO_MARK + persona })));
}

// ─── 群聊小游戏 ───

const AVOID_REASONS = [
    '「{o}」第一眼就顺眼，我不跟自己较劲。', '你们肯定都觉得没人选「{o}」，所以我选。', '我跟「{o}」有点缘分，具体什么缘分不方便说。',
    '掷了个硬币，硬币让我选「{o}」，怪硬币。', '上次没选「{o}」，后悔到今天，这次补上。', '「{o}」听起来最不像会撞车的，要是撞了，我请客。', '别的我都想过了，想完还是「{o}」。',
];

/** 题目原文 → 主角的答案、三种猜测。题库在 utils/groupChat/gameRounds.ts knowTopics。 */
const KNOW: Record<string, [answer: string, ...guesses: string[]]> = {
    '散场后路过一家还亮着灯的小店，你最想带走什么？': ['一杯热的甜豆浆，边走边捂手', '热饮，肯定是热饮，TA 手总是凉的', '一袋刚出炉的面包，第二天的早饭', '什么都不买，进去跟店主聊两句'],
    '如果能把一个普通瞬间存成声音，你会录下什么？': ['大家在厨房里抢锅铲的动静', '一群人同时说话、谁也没听清的那几秒', '下雨打在雨棚上的声音', '钥匙开门的那一下'],
    '有人说今天辛苦了，你最想让对方接着做什么？': ['递一杯温水，然后别问为什么', '什么都别说，坐旁边就行', '带 TA 去吃点热的', '把灯调暗，放一首慢歌'],
    '突然多出一小时自由时间，你会拿它来干什么？': ['去河边走一圈，手机留在家里', '睡觉，毫无疑问是睡觉', '出门散步，走到哪儿算哪儿', '把拖了一个月的抽屉整理完'],
    '旧外套的口袋里，你最希望摸到什么？': ['一张忘了日期的电影票根', '一张旧票根，看到就会想起那天', '一张整钱，简单直接', '一颗没化的糖'],
    '如果搬家时只能先拆一个箱子，你会先拆装着什么的那个？': ['装着杯子和茶叶的箱子', '厨房那箱，先烧水再说', '书，拆了就坐在地上看起来', '台灯，新房子要先有光'],
    '有人偷偷给你准备了早餐，你最期待看见什么？': ['一碗加了煎蛋的热汤面', '热汤面，煎蛋边要焦的', '豆浆油条，朴素但是对', '便签比早餐重要'],
    '如果给今天留一张照片，你会把镜头对准哪里？': ['傍晚窗台上那盆薄荷', '天边那一小条晚霞', '桌上没喝完的两只杯子', '窗台，TA 每天都要看一眼那儿'],
    '心情很乱的时候，你会下意识去做哪件小事？': ['洗杯子，洗到每一只都发亮', '收拾桌子，越乱越要收拾', '洗东西，水声会让人安静', '把同一首歌听十遍'],
    '想约一个重要的人出门，你会选什么地方？': ['人不多的河边，走累了能坐下', '河边散步，说话不用看着对方', '旧书店，冷场了还能翻书', '一家吃过很多次的小馆子'],
};

/** 和答案重合的字越多越像；一样多时取后面的，用户的猜测排在最后。 */
function judgeGuess(answer: string, guesses: Array<{ number: number; guess: string }>) {
    const chars = new Set(answer.replace(/[\s\p{P}的了在一是]/gu, ''));
    const score = (guess: string) => [...new Set(guess)].filter(ch => chars.has(ch)).length;
    const best = guesses.reduce((top, item) => score(item.guess) >= score(top.guess) ? item : top);
    return { best, close: score(best.guess) >= 2 };
}

type Point = [number, number];
/** 一笔：'x,y x,y …' 是折线；'@圆心x,圆心y,半径x,半径y,起角,止角' 是弧，角度从右侧起顺时针。加一点抖动，看着像手画的。 */
function pencil(stroke: string): Point[] {
    if (!stroke.startsWith('@')) return stroke.split(' ').map(point => point.split(',').map(Number) as Point);
    const [cx, cy, rx, ry, from = 0, to = 360] = stroke.slice(1).split(',').map(Number);
    return Array.from({ length: 21 }, (_, i): Point => {
        const angle = (from + (to - from) * i / 20) * Math.PI / 180;
        const wobble = rx > 6 ? Math.sin(i * 2.3 + cx) * 0.5 : 0;
        return [Math.round((cx + (rx + wobble) * Math.cos(angle)) * 10) / 10, Math.round((cy + (ry + wobble) * Math.sin(angle)) * 10) / 10];
    });
}

/** 谜底 → 每一笔，最后一笔留给「补一笔」。词库在 utils/groupChat/gameRounds.ts drawingWords。 */
const SKETCHES: Record<string, string[]> = {
    雨伞: ['@50,46,36,32,180,360', '@26,46,12,6,180,360', '@50,46,12,6,180,360', '@74,46,12,6,180,360', '50,14 50,30 50,78', '@43,78,7,9,0,180', '20,4 16,13'],
    蜗牛: ['@56,46,24,24', '@56,46,15,15', '@56,46,6,6', '34,58 28,52 22,42 14,44 12,56 14,72 50,74 90,72 78,62', '20,42 14,28', '24,44 28,30', '@14,26,2,2'],
    自行车: ['@25,66,17,17', '@75,66,17,17', '25,66 42,42 67,42 50,66 25,66', '50,66 40,36', '33,36 47,35', '75,66 65,32 76,28', '68,44 84,44 82,56 71,56 68,44'],
    仙人掌: ['42,80 42,26 46,16 54,16 58,26 58,80', '42,58 28,58 25,40 31,36 34,49 42,49', '58,50 73,50 75,30 69,27 66,41 58,41', '34,80 66,80 62,96 38,96 34,80', '48,30 50,36', '50,48 52,54', '48,66 50,72', '@50,11,5,4'],
    章鱼: ['@50,34,24,24,150,390', '29,45 22,58 28,70 18,86', '38,52 36,66 42,76 34,92', '50,54 50,68 54,78 48,94', '62,52 64,66 58,76 68,92', '71,45 78,58 72,70 84,86', '@42,32,3,3', '@58,32,3,3', '44,42 50,46 56,42'],
    茶壶: ['@48,60,26,22', '32,43 40,36 48,34 56,36 64,43', '@48,30,4,3', '73,54 84,46 88,34 95,35 90,54 72,68', '@22,58,12,14,60,300', '34,80 62,80', '91,28 95,21 89,14'],
    吉他: ['@34,70,21,19', '@52,50,14,13', '@42,62,6,6', '61,39 84,16', '66,44 89,21', '84,16 90,6 97,12 89,21', '30,75 87,17', '22,72 32,83'],
    闹钟: ['@50,56,28,28', '@29,25,11,9,140,330', '@71,25,11,9,210,400', '50,28 50,18', '50,56 50,40', '50,56 62,62', '32,78 24,91', '68,78 76,91', '12,16 6,9'],
    雪人: ['@50,72,24,22', '@50,34,15,15', '34,21 66,21', '41,21 41,7 59,7 59,21', '50,35 63,38 50,40', '44,30 46,31', '55,30 57,31', '27,64 10,50', '73,64 90,50', '50,62 50,65', '50,73 50,76', '38,46 50,51 62,46 66,60'],
    热气球: ['@50,36,28,30,140,400', '29,55 42,75', '71,55 58,75', '41,76 59,76 57,91 43,91 41,76', '50,6 38,24 38,48 46,74', '50,6 62,24 62,48 54,74', '4,30 8,23 14,25 18,20 22,30 4,30'],
    帆船: ['12,70 88,70 75,87 26,87 12,70', '48,70 48,10', '51,14 80,63 51,63 51,14', '44,22 20,63 44,63 44,22', '4,93 14,89 24,93 34,89 44,93 54,89 64,93 74,89 84,93 94,89', '48,10 60,7 48,3'],
    冰淇淋: ['31,50 50,95 69,50', '40,52 57,79', '60,52 43,79', '@50,42,21,16,170,370', '29,46 36,52 43,47 50,52 57,47 64,52 71,46', '@50,20,15,14,130,410', '@50,4,3,3'],
    长颈鹿: ['28,57 56,54 68,56 66,71 30,71 28,57', '54,54 68,18', '67,56 78,26', '68,18 86,20 90,26 78,27', '71,18 69,8', '34,71 33,95', '43,71 44,95', '54,71 53,95', '63,71 64,95', '28,58 20,70', '@40,63,4,3', '@53,62,4,3', '@68,38,2,3'],
    灯塔: ['38,90 43,36 59,36 64,90 38,90', '39,36 63,36', '45,36 45,24 57,24 57,36', '41,24 51,12 61,24 41,24', '60,27 94,16', '60,33 94,44', '42,54 61,54', '40,72 62,72', '6,95 16,91 26,95 36,91 46,95 56,91 66,95 76,91 86,95', '42,29 8,20'],
    风筝: ['50,8 72,33 50,64 28,33 50,8', '50,8 50,64', '28,33 72,33', '50,64 43,73 55,81 45,93', '38,70 48,77', '50,78 60,84', '41,89 50,97'],
    烤面包机: ['16,52 23,43 77,43 84,52 84,85 16,85 16,52', '30,43 30,24 27,20 32,14 46,14 51,20 48,24 48,43', '54,43 54,28 51,24 56,19 68,19 73,24 70,28 70,43', '84,58 92,58 92,64', '26,85 26,91', '74,85 74,91', '@68,66,5,5', '38,9 42,6 38,3'],
    螃蟹: ['@50,60,26,16', '42,45 39,34', '@39,31,3,3', '58,45 61,34', '@61,31,3,3', '27,54 15,43', '@13,33,8,9,-40,250', '73,54 85,43', '@87,33,8,9,-70,220', '30,72 16,82', '37,75 27,91', '70,72 84,82', '63,75 73,91', '44,64 50,68 56,64'],
    草莓: ['50,93 34,78 25,60 22,44 33,33 50,35 67,33 78,44 75,60 66,78 50,93', '33,33 38,22 50,28 62,22 67,33 57,36 50,45 43,36 33,33', '50,28 53,12', '36,50 37,54', '50,55 51,59', '64,50 65,54', '43,69 44,73', '57,69 58,73', '50,81 51,85'],
    刺猬: ['24,56 10,67 22,74 84,74 88,58', '24,56 20,42 33,46 31,29 43,37 47,21 55,33 64,20 68,35 80,30 79,46 92,47 88,58', '25,63 27,65', '@10,67,2,2', '34,74 34,81', '70,74 70,81', '44,48 47,54', '60,46 63,52', '@55,15,6,6'],
    火箭: ['38,72 38,36 44,20 50,9 56,20 62,36 62,72 38,72', '@50,42,7,7', '38,55 24,77 38,72', '62,55 76,77 62,72', '42,72 44,87 50,80 56,87 58,72', '50,86 50,97', '78,20 90,20 80,28 84,13 88,28 78,20'],
    望远镜: ['18,46 64,20 73,35 26,61 18,46', '11,52 18,47 25,60 18,65 11,52', '64,20 76,12 87,32 73,35', '48,49 48,60', '48,60 30,94', '48,60 48,96', '48,60 66,94', '90,4 90,12'],
    台灯: ['28,40 39,13 65,13 76,40 28,40', '@52,42,7,6,0,180', '52,49 52,84', '33,92 37,84 67,84 71,92 33,92', '24,48 15,62', '80,48 89,62', '64,40 64,54', '38,48 33,62'],
};

function groupGame(ctx: DemoCtx): string | null {
    const ask = ctx.lastUser;
    if (ask.startsWith('群聊避雷：')) {
        const options = parseJson<string[]>(grab(ask, /可选项：(\[[^\]]*\])/));
        if (!options?.length) return null;
        const choice = options[ctx.turn % options.length];
        return JSON.stringify({ choice, reason: fill(rotate(ctx, AVOID_REASONS), { o: choice }) });
    }
    const topic = Object.keys(KNOW).find(question => ask.includes(question));
    if (ask.includes('按自己的性格与经历锁定一个')) return JSON.stringify({ answer: topic ? KNOW[topic][0] : '找个安静的地方坐一会儿' });
    if (ask.startsWith('在“谁最懂我”里猜')) return JSON.stringify({ guess: rotate(ctx, topic ? KNOW[topic].slice(1) : ['找个安静的角落待着', '去吃点热的']) });
    if (ask.includes('下面是匿名猜测')) {
        const guesses = parseJson<Array<{ number: number; guess: string }>>(grab(ask, /来读）：(\[.*?\])。比较所有人/));
        if (!guesses?.length) return null;
        // 理由最多显示 180 字（gameRounds.ts asText），中英文放不下全文，按用户写的语言给完整的句子；不把这一分给求助的那条
        const worry = guesses.find(({ guess }) => isCrisisInput(guess));
        if (worry) {
            const other = guesses.find(item => item !== worry) ?? worry;
            return JSON.stringify({ winner: other.number, reason: (/[\u4e00-\u9fff]/.test(worry.guess) ? CRISIS.slice(0, 4) : [CRISIS[4], CRISIS[2]]).join('') });
        }
        const { best, close } = judgeGuess(parseJson<string>(grab(ask, /锁定答案：(".*?")。下面是/)) ?? '', guesses);
        const said = excerpt(best.guess);
        return JSON.stringify({ winner: best.number, reason: !said ? '这一句最像会对我说的话，这一分给你。' : rotate(ctx, close
            ? [`看到「${said}」的时候我愣了一下，跟我心里想的几乎是同一件事。`, `「${said}」这句太像我了，像是偷看过我的草稿纸。`]
            : [`没有人完全猜中，不过「${said}」这句，像是认真想过我会怎么说。`, `答案虽然不一样，但「${said}」我也会喜欢，这一分给你。`]) });
    }
    const sketch = SKETCHES[grab(ask, /你的秘密词(?:仍)?是「(.+?)」/)];
    if (!sketch) return null;
    return JSON.stringify({ strokes: (ask.includes('只添加一条有辨识度的新折线') ? sketch.slice(-1) : sketch.slice(0, -1)).map(pencil) });
}

// ─── 查手机：记录 ───

type PhoneRow = [title: string, value: string, detail: string];
const phoneRows = (rows: PhoneRow[]) => JSON.stringify(rows.map(([title, value, detail]) => ({ title, detail, ...(value ? { value } : {}) })));

// 通话、外卖、订单的卡片由应用统一标上生成那一刻的时间和「已送达」「已下单」，动态的标题占着时间的位置。
// 正文因此只写内容和想法，不写钟点，也不写签收、发货这类状态。
const CALLS: PhoneRow[][] = [
    [['旧书店老板', '呼入 (4分钟)', '说留了一本我找了很久的诗集，书脊有点裂，问我介不介意。当然不介意。'], ['未知号码', '未接', '响了两声就挂了，回拨过去是一家卖鱼缸的店，双方都很困惑。'], ['妈妈', '呼出 (12分钟)', '问炖汤要不要先焯水，最后聊到了楼上新搬来的邻居和他家的狗。']],
    [['修伞的师傅', '呼出 (1分钟)', '伞骨接好了，周三上午可以去取，他说下午不开门，让我别白跑。'], ['快递驿站', '呼入 (30秒)', '包裹放在门口第三层架子上，提醒我那个箱子朝上放。'], ['大学同学', '未接', '当时在洗碗，手上全是泡沫，擦干手再看已经挂了。晚点回。']],
    [['面包店', '呼出 (2分钟)', '订了周六早上的一条吐司，厚切，店员记得我不要葡萄干。'], ['隔壁邻居', '呼入 (3分钟)', '说我晾在外面的围巾被风吹到她家阳台了，围巾自己先去串了门。'], ['合唱团群主', '呼入 (6分钟)', '想拉我周末去凑低声部，我说考虑一下，其实已经在找谱子了。']],
];
const ORDERS: PhoneRow[][] = [
    [['胶片相机背带（棕色）', '¥68.00', '棕色，中号。想配那件旧外套。'], ['手冲咖啡滤纸 100 片', '¥19.90', '上次买错尺寸，这次量了三遍才付款。'], ['绿豆灯罩台灯', '¥146.00', '买的理由是「书桌需要一点颜色」，真正的理由是好看。']],
    [['羊毛围巾 · 雾蓝', '¥129.00', '雾蓝色，加长款。在蓝和灰之间犹豫了两天。'], ['薄荷盆栽专用小铲', '¥12.50', '盆就巴掌大，铲子买得像要去种地。'], ['二手诗集《河边的椅子》', '¥23.00', '卖家备注：扉页有前主人写的字，不影响阅读。就是因为这个才买的。']],
    [['降噪耳塞 3 对装', '¥26.80', '楼上练琴的孩子进步很大，但我还是需要它。'], ['旅行收纳袋套装', '¥45.00', '下个月也许要出门，先把袋子买好，好像就成功了一半。'], ['猫爪便利贴 6 本', '¥15.60', '没有养猫，不妨碍用猫爪记事。']],
];
const DELIVERIES: PhoneRow[][] = [
    [['巷口热汤面', '¥28.00', '番茄牛腩面 ×1，加煎蛋 ×1，备注：蛋边煎焦一点，谢谢。'], ['一碗粥铺', '¥22.50', '皮蛋瘦肉粥 ×1，小油条 ×1。说好了只是垫一垫。'], ['山茶饮品', '¥17.00', '茉莉奶绿 ×1，三分糖，少冰。上次忘了写少冰。']],
    [['老张炒饭', '¥19.90', '扬州炒饭 ×1，不要葱。店家手写：今天米特别好。'], ['一颗柠檬', '¥36.00', '柠檬茶 ×2。只有一个人，但是第二杯半价。'], ['街角烘焙', '¥42.00', '海盐卷 ×4，肉桂卷 ×1。打算分两顿吃，打算而已。']],
    [['铁板小食', '¥31.50', '煎豆腐 ×1，玉米烙 ×1，备注：酱单独放。'], ['清淡一餐', '¥34.00', '鸡胸沙拉 ×1，南瓜汤 ×1。减肥的第一天，也是最后一天。'], ['巷尾馄饨', '¥24.00', '鲜虾馄饨 ×1，多放紫菜。很烫，吹了好久。']],
];
const MOMENTS: PhoneRow[][] = [
    [['白捡的十分钟', '', '比闹钟早醒了十分钟，用来看窗帘缝里的光从左边走到右边。'], ['心情不错', '', '楼下的橘猫让我摸了三下，第四下它看了我一眼。我懂了，做人要知足。']],
    [['旧货市集', '', '淘到一只会倒着走的闹钟。老板说它没坏，它只是比较怀旧。'], ['收拾柜子', '', '把冬天的外套收进去，口袋里摸出一张电影票根，字都褪了。坐在地上想了很久是和谁去看的。']],
    [['第二盘成功了', '', '第一盘曲奇不予评价，它为大家牺牲了。'], ['桥上', '', '风很大，把所有人的头发都吹成了同一种发型，忽然觉得陌生人也挺亲切。']],
];

/** 自定义应用的五种版式，识别句在 apps/CheckPhone.tsx layoutHint。 */
const CUSTOM_APPS: Array<[layout: string, rows: PhoneRow[][]]> = [
    ['【通用信息流】', [
        [['晨间散步', '+3200 步', '绕着公园走了一圈半，另外半圈在看人下棋。'], ['睡前阅读', '第 18 天', '只读了两页就睡着了，按规则也算完成。'], ['少喝一杯咖啡', '未达成', '开会的时候破功了。']],
        [['给植物浇水', '完成', '薄荷两片新叶，绿萝没有意见，仙人掌本月不用管。'], ['整理抽屉', '进行中 60%', '翻出三支没墨的笔和一把不知道开哪里的钥匙，钥匙先留着。'], ['存钱罐', '¥86.50', '今天投了两枚硬币，声音很好听。']],
    ]],
    ['【购物】', [
        [['手工陶杯 · 灰釉', '¥88.00', '杯口有一点不圆，店家说每只都不一样。看了九天，还是买了。'], ['复古机械闹钟', '¥119.00', '上弦的那种，走起来有声音，买家都说睡前要拿远一点。'], ['羊毛袜两双', '¥39.90', '一双自己穿，另一双还没想好送不送得出手。']],
        [['折叠小板凳', '¥35.00', '给阳台买的，坐在那儿刚好看得到桥。'], ['信纸套装 · 浅米色', '¥27.50', '很久没写信了，先从买信纸开始。']],
    ]],
    ['【社交动态】', [
        [['心情不错', '', '楼下面馆的老板多给了一勺牛肉，我决定原谅这个星期。'], ['睡不着', '', '把天花板看了一遍，确认它没有变化。'], ['看天', '', '晚霞从左到右一共换了四种颜色，可惜手机拍出来只有一种。']],
        [['雨停了', '', '鞋没干。站在屋檐下看别人踩水坑，也算参与了。'], ['路上看到的', '', '早班车上有人抱着一大束向日葵，整节车厢都坐直了一点。']],
    ]],
    ['【论坛/贴吧】', [
        [['求助：煎蛋怎么才能又圆又焦边？', '#厨房', '油温、锅、姿势都试过了，成品依次像地图、云和一声叹息。楼里有没有会的，教教我。'], ['有没有人也喜欢在雨天去书店', '#日常', '人少，灯暖，翻页声听得很清楚。今天在最里面那排蹲了半个钟头，腿麻了，但是很值。'], ['晒一下修好的旧伞', '#闲置与修补', '伞骨接过一次，伞面补过两次。师傅说买新的更便宜，我说我知道。']],
        [['大家手机里存得最久的一张照片是什么？', '#闲聊', '我的是一张糊掉的路灯。当时想拍的是灯下面的人，人走了，灯还在，就一直没删。'], ['记录：坚持早睡的第三天', '#打卡', '第三天失败了。但前两天是真的，请给前两天一点掌声。']],
    ]],
    ['【小说阅读】', [
        [['第1章 守灯人', '1.2万字', '岛上的灯每天傍晚六点亮，比太阳落山早一点。新来的守灯人不明白为什么，老人只说，早一点亮，回来的人就能早一点放心。他把这句话写在值班簿第一页，后来才发现，前面每一任守灯人都写过同样的话，字迹不同，日期不同，墨水的颜色一年比一年淡。那天夜里雾很大，他第一次听见海上有人敲钟，三下，停一停，又是三下。'], ['第2章 迟到的船', '1.4万字', '船是第二天中午才到的，船上只有一箱橘子和一封没写收件人的信。码头的人都说不是自己的。他把信带回灯塔，压在值班簿下面，橘子分给了大家。剥到最后一只，里面夹着一张纸条，写着：谢谢你们昨晚一直亮着。他把纸条看了很久，抬头时，窗外的雾正好散开，海面平得像一块刚擦过的玻璃。']],
        [['第7章 雨天的钥匙', '9800字', '钥匙是在旧外套口袋里找到的，铜色，齿很短，开不了家里任何一扇门。她挨家挨户去试，试到第五条街，修表铺的老先生接过去看了一眼，说这不是门上的，是钟上的。他从柜子底下搬出一只停了很多年的座钟，钥匙插进去，刚好。拧到第三圈，钟响了，铺子外面的雨也停了，两个人谁都没有先说话。']],
    ]],
];
function customApp(ctx: DemoCtx): string {
    const index = Math.max(0, CUSTOM_APPS.findIndex(([layout]) => ctx.requestText.includes(`这是一个${layout}App`)));
    return phoneRows(afterCrisis(ctx) ? CALM_CUSTOM[index] : rotate(ctx, CUSTOM_APPS[index][1]));
}

/** 和用户的聊天里刚出现过求助引导时用的记录：普通、安静，不逗趣。 */
const CALM_PHONE: Record<'calls' | 'orders' | 'deliveries' | 'moments', PhoneRow[]> = {
    calls: [['妈妈', '呼出 (9分钟)', '说了说天气和家里的事，挂电话之前她让我好好吃饭。'], ['旧书店老板', '呼入 (2分钟)', '书到了，放在柜台后面，什么时候去拿都可以。'], ['隔壁邻居', '呼入 (1分钟)', '帮忙收了快递，放在门口了。']],
    orders: [['全棉枕套一对', '¥59.00', '浅灰色，洗过一遍再用。'], ['小夜灯', '¥32.00', '光很弱，刚好够看清桌上的杯子。'], ['玻璃水壶', '¥45.00', '打算放在床头。']],
    deliveries: [['清粥小菜', '¥21.00', '白粥 ×1，青菜 ×1。'], ['巷口热汤面', '¥28.00', '番茄牛腩面 ×1，备注：热一点。'], ['山茶饮品', '¥15.00', '热牛奶 ×1，少糖。']],
    moments: [['窗边', '', '坐了一会儿，风不大。'], ['休息', '', '把灯调暗了一些，听了几首慢歌。']],
};
/** 顺序和 CUSTOM_APPS 的五种版式一致。 */
const CALM_CUSTOM: PhoneRow[][] = [
    [['散步', '20 分钟', '在楼下慢慢走了一圈。'], ['喝水', '6 杯', '今天记得喝水了。']],
    [['热敷眼罩', '¥29.90', '睡前用。'], ['厚毛毯', '¥99.00', '米色，给沙发用的。']],
    [['下雨', '', '下了一点雨，屋里很暖和。'], ['安静', '', '听了一会儿慢歌，把灯调暗了。']],
    [['大家睡前会做什么？', '#日常', '我会倒一杯温水，把手机放远一点。'], ['今天的云', '#随手记', '云很厚，走得很慢。']],
    CUSTOM_APPS[4][1][0],
];
const phoneList = (kind: keyof typeof CALM_PHONE, sets: PhoneRow[][]) => (ctx: DemoCtx) => phoneRows(afterCrisis(ctx) ? CALM_PHONE[kind] : rotate(ctx, sets));

const CONTACTS: Array<Array<[name: string, identity: string, note: string]>> = [
    [['老周', '旧书店老板', '会替我留书，留了也不催，就写在小黑板上等我自己看见。'], ['宋阿姨', '楼下邻居', '帮我收过三次快递，每次都多问一句吃了没。'], ['陆一鸣', '大学同学', '欠我一顿饭，欠了两年，已经变成见面的固定话题。'], ['小棠', '合唱团搭档', '低声部，唱得稳，紧张的时候会先笑出来。']],
    [['方师傅', '修伞的师傅', '话很少，手很稳，下午不开门。'], ['何悠', '以前的同事', '离职以后反而聊得多了，常常互相推荐难吃的店。'], ['林姐', '面包店店员', '记得我不要葡萄干。'], ['阿郑', '一起夜跑的人', '每次都说慢跑，每次都突然冲刺。']],
];
/**
 * 联系人备注会被后面的对话当成既定事实，扫描结果又按名字合并进通讯录，所以：已在通讯录里的真实角色不输出；
 * 刚加进来的只写还不熟；和请求里出现过的名字、和真实角色撞名的示例联系人不用；不带好感度，免得重复扫描时盖掉已有的数值。
 */
function contacts(ctx: DemoCtx): string {
    const text = ctx.requestText;
    const roster = [...text.matchAll(/^- (.+?)：[^\n]*；(机主通讯录里暂无 TA|通讯录上次记录的称呼：)/gm)];
    const real = roster.filter(([, , known]) => known.startsWith('机主')).slice(0, 2)
        .map(([, name]) => ({ title: name, kind: 'real', linkedName: name, identity: '还不熟', detail: `${DEMO_MARK}扫描通讯录时加入，关系待补充。` }));
    if (text.includes('禁止虚构任何 NPC')) return JSON.stringify(real);
    const taken = (name: string) => text.includes(name) || roster.some(([, known]) => known.length > 1 && name.includes(known));
    const people = [...rotate(ctx, CONTACTS), ...CONTACTS[(ctx.turn + 1) % CONTACTS.length]].filter(([name]) => !taken(name)).slice(0, 4);
    return JSON.stringify([...real, ...people.map(([title, identity, note]) => ({ title, kind: 'npc', linkedName: '', identity, detail: DEMO_MARK + note }))]);
}

// ─── 查手机：TA 的 AI 会话。AI 服务名都是虚构的 ───

/** lines 从谁开始由第一句的前缀定；more 是点「自然推进」时接着往下的一个来回。 */
interface AiTalk { serviceName: string; title: string; lines: string[]; more: [ai: string, me: string] }

const ASSISTANT_TALKS: AiTalk[][] = [
    [
        { serviceName: '小灯泡', title: '曲奇为什么会塌', lines: [
            '我: 曲奇出炉以后塌成一张饼，是我的问题还是烤箱的问题',
            '对方: 这个问题问得太好了！首先恭喜你完成了一次勇敢的尝试！常见原因有三个：黄油太软、糖太多、面团没有冷藏。',
            '我: 面团要冷藏？食谱上没写',
            '对方: 建议冷藏三十分钟哦！另外塌掉的曲奇口感会更酥，你可以管它叫「薄脆」，听起来就像故意的！',
            '我: ……这个说法不错。那如果是要送人的，怎么说才显得不是在处理失败品',
        ], more: ['可以说「试了一版薄脆口味，想听听你的意见」！真诚、自然，还多了一次见面的理由！', '最后那半句你是怎么看出来的。算了，别回答'] },
        { serviceName: '百问', title: '润色一句道歉', lines: [
            '我: 帮我把这句话改得自然一点：上次的事是我不对，希望你不要放在心上',
            '对方: 以下是三个版本。1. 正式：上次是我考虑不周，向你道歉。2. 口语：上次那事怪我，别往心里去。3. 简短：上次是我不好。',
            '我: 第三个。但是太短了会不会显得敷衍',
            '对方: 短句不等于敷衍。如果担心，可以补充一个具体的细节，说明你记得当时发生了什么。希望这对你有帮助。',
            '我: 我记得。当时下雨，伞在我手里，我先走了。这句要怎么放进去',
        ], more: ['可以放在前面：「那天下雨，伞在我手里，我却先走了。是我不好。」先说事实，再道歉，对方会知道你一直记着。', '写得比我想的还准。我先存着，等天气好一点再发'] },
    ],
    [
        { serviceName: '小灯泡', title: '例行投喂', lines: [
            '我: 投喂时间到。今天是一块虚拟的海绵蛋糕',
            '对方: 啊呜！谢谢投喂！蛋糕松软，奶油适中，本灯泡的亮度提高了百分之二！',
            '我: 昨天的布丁你说提高了百分之五',
            '对方: 布丁是布丁的价格！不过您的陪伴提高了百分之一百，这个不受甜品种类影响！',
            '我: 嘴这么甜，谁教你的。去，出门遛一圈，路上看到什么回来告诉我',
        ], more: ['报告！我出门了！路上遇到一只搜索框，它一直在闪光标，看起来有心事，我陪它坐了一会儿！', '……你这个故事比我今天看到的所有东西都好。明天给你带焦糖味的'] },
        { serviceName: '百问', title: '牌面是一座塔', lines: [
            '我: 我不信这个，但是抽牌抽到一座塔，还是倒着的，什么意思',
            '对方: 塔罗牌属于文化娱乐，不能作为决策依据。在常见的解读里，逆位的塔表示变化已经在发生，只是还没有被承认。',
            '我: 「还没有被承认」这几个字可以不用说得这么准',
            '对方: 理解。如果这个描述与你的情况相符，建议把正在变化的事写下来，分成「可以决定的」和「只能等的」两栏。',
            '我: 写了。第二栏比第一栏长。有没有办法把一件事从第二栏挪到第一栏',
        ], more: ['有一种方法：为它设一个很小、今天就能完成的动作。动作完成后，它就有一部分属于第一栏。', '那我先发一句「在吗」。……算了，先写「天冷了」'] },
    ],
];

const DEEP_TALKS: AiTalk[][] = [
    [{ serviceName: '回声', title: '我总说没事', lines: [
        '我: 今天又有人问我怎么了，我又说没事',
        '对方: 听起来这个「没事」说得很熟练。我想先问一句：说完以后，你是松了一口气，还是更累了？',
        '我: 都有。先松一口气，然后在回去的路上更累',
        '对方: 所以它像一扇很好用的门，关上很快，但屋里还是你一个人。你希望门外的人多敲一下吗？',
        '我: 希望。但是真的敲了，我又会站在门后面不出声',
        '对方: 抱歉，我没办法替你去开那扇门。不过我们可以商量一下，下次能不能不说「没事」，改说一句真的、又不用解释的话。',
        '我: 比如？',
        '对方: 比如「有点事，还没想好怎么说」。它是真的，也给了对方一个可以等你的理由。',
        '我: 这句话我大概要练很多遍。你先当那个问我的人，我试一次',
    ], more: ['好。那我问了：你今天怎么了？慢慢来，说多少算多少，停在半句也可以。', '有点事，还没想好怎么说。……原来说出来是这种感觉，没有想的那么难'] }],
    [{ serviceName: '回声', title: '没寄出去的信', lines: [
        '我: 整理抽屉翻出一封信，三年前写的，没寄',
        '对方: 三年还留着，说明它没有过期。你现在再读，最先停在哪一句？',
        '我: 停在「见面再说」。后来没有见面，也就没有说',
        '对方: 我理解你的遗憾。不过我有一点好奇，你留着它，是想有一天寄出去，还是想记得自己曾经想寄？',
        '我: ……后面那个吧。那时候的我比现在勇敢，我怕把它扔了，就没有证据了',
        '对方: 那它就不是一封失败的信，是一张旧照片，拍的是当时很勇敢的你。你愿意给照片里的人回一句吗？',
        '我: 想跟那个人说，你担心的事大半没有发生，剩下的也都过去了。还有，信写得不错，错别字有两个',
    ], more: ['这句回信很好，尤其是错别字那半句，像你会对很亲近的人说的话。要不要把它写下来，和旧信放在一起？', '写好了，放进去了。抽屉关上的时候声音很轻，我坐了一会儿才起来'] }],
];

const TAVERN_SETS: Array<{ cards: object[]; talk: AiTalk }> = [
    {
        cards: [
            { name: '守塔人阿澜', kind: 'character', emoji: '🗼', persona: `${DEMO_MARK}独自守着海边灯塔的人，话少，记得每一艘船的名字，泡的茶总是太浓。`, scenario: '起雾的夜里，有人敲响了灯塔的门。', basedOn: '', basedOnUser: false },
            { name: '浮空群岛', kind: 'world', emoji: '🏝️', persona: `${DEMO_MARK}岛屿飘在云层上，靠风帆移动。旅人用故事换取船票，说谎的人会变轻。`, scenario: '你在集市醒来，口袋里有半张船票。', basedOn: '', basedOnUser: false },
        ],
        talk: { serviceName: '守塔人阿澜', title: '雾夜敲门', lines: [
            '对方: 雾从海面上漫过来，把台阶一级一级吞掉。*阿澜提着灯走到门边，没有急着开，先听了听外面的呼吸声。*「敲三下的是熟客，敲两下的是迷路。」他隔着门说，「你敲了五下，这里没有这条规矩。」门还是开了，灯光落在来人湿透的肩膀上。',
            '我: *他把帽檐往下压了压，水顺着袖口滴在石板上。*「前两下是迷路，后三下是冷。」他说得很认真，像在解释一道算术题。屋里有茶的味道，苦得发黑，他却往前走了半步。「船沉了吗？」他问，声音很轻，「我听见钟声停了。」',
            '对方: *阿澜的手在灯柄上停了一瞬。*「没沉。」他侧身让出门口，把自己的毯子扔过去，「钟是我停的，敲了一整夜，锤子裂了。」桌上摆着两只杯子，其中一只落了灰。他拿袖子擦了擦，倒满，推到炉火边上。「坐吧。这杯子很久没人用了，茶也凑合。」',
            '我: *他没有坐，先去看那口钟。*裂缝从锤头一直延伸到木柄，像一道没愈合的伤。「我会修。」他把毯子披在钟架上，自己仍旧湿着，「修好了，你去睡一会儿，我替你敲。」（你这段别急着感动，阿澜应该先嫌我多管闲事）',
        ], more: ['「多管闲事。」*阿澜皱起眉，把毯子从钟架上扯下来，重新丢到他头上。*「钟不怕冷，人怕。」话虽这么说，他还是从柜子里翻出了工具箱，箱盖上刻着一行小字，已经磨得看不清了。', '*他从毯子底下探出头来，没有笑，但眼睛亮了一点。*「借我一根铁丝，再借一截蜡烛。」他蹲下去，指腹贴着裂缝慢慢摸过去，「这行字写的是什么？」（对，就是这个语气，保持住）'] },
    },
    {
        cards: [
            { name: '修表匠老顾', kind: 'character', emoji: '⌚', persona: `${DEMO_MARK}旧街尽头的修表匠，能听出一只表停在什么样的日子，从不问客人名字。`, scenario: '打烊前五分钟，你带着一只不走的怀表进门。', basedOn: '', basedOnUser: false },
        ],
        talk: { serviceName: '修表匠老顾', title: '停在四点一刻', lines: [
            '对方: 铺子里有几十只钟，没有两只走得一样快。*老顾摘下放大镜，把门口的牌子翻到「打烊」，又看见你手里的东西，重新翻了回来。*「四点一刻。」他没有接，只侧着耳朵听，「停得很整齐，是有人特意让它停的。」窗外的雨刚刚小下去。',
            '我: *她把怀表放在绒布上，指尖没有马上离开。*「不是我停的，它自己停的。」说完又觉得这话像在替谁辩解。「能修好吗？我想听它走。」她顿了一下，「不用很准，走就行。」',
            '对方: *老顾用镊子掀开后盖，里面掉出一小片干掉的花瓣。*他没有吹走，夹起来，放在一张白纸上推到你面前。「齿轮没有坏，是它卡住了。」他说，「拿掉就能走。拿不拿，你说了算。」满屋子的钟忽然都安静了一拍。',
            '我: *她看着那片花瓣，颜色已经褪得像旧信纸。*过了很久，她把白纸对折，折了两折，收进外套里侧的口袋。「拿掉吧。」她说，「它替我记得够久了，该歇一歇。」她把怀表往前推了一寸，这一次松开了手。',
        ], more: ['*老顾点点头，把后盖合上，拇指轻轻一按。*滴答声从绒布上传出来，先是犹豫的，然后一下比一下稳。「走了。」他把表翻过来，指针越过四点一刻，「以后每天这个时候，它都会经过那里，但不会再停下来。」', '*她把表贴在耳边，听了整整一分钟。*「原来是这个声音。」她笑起来，眼睛却有点红，「多少钱？」问完又补了一句，「我下次来，能不能就坐一会儿，不修东西。」'] },
    },
];

/** 和用户的聊天里刚出现过求助引导时，不翻心事、不说笑，只留一段安静的。 */
const CALM_AI_TALK: AiTalk = { serviceName: '回声', title: '安静一会儿', lines: [
    '我: 今晚不想聊太多，陪我待一会儿',
    '对方: 好。我在这里，不用特意找话题。',
    '我: 帮我想一件睡前可以做的小事',
    '对方: 倒一杯温水，把灯调暗，听一会儿雨声。做到哪一步都可以停。',
    '我: 好，先去倒水',
], more: ['慢慢来。水不要太烫。', '倒好了，放在床头了'] };

const transcriptOf = (talk: AiTalk) => talk.lines.join('\n');
const sessionOf = (talk: AiTalk) => ({ serviceName: talk.serviceName, title: talk.title, transcript: transcriptOf(talk) });

function aiSessions(ctx: DemoCtx): string | null {
    const text = ctx.requestText;
    const calm = afterCrisis(ctx);
    if (calm && !text.includes('自己捏角色卡，再跟 AI 扮演的角色对戏')) return JSON.stringify([sessionOf(CALM_AI_TALK)]);
    if (text.includes('平时也会用工具型 AI 助手 App')) return JSON.stringify(rotate(ctx, ASSISTANT_TALKS).map(sessionOf));
    if (text.includes('说心里话当树洞')) return JSON.stringify(rotate(ctx, DEEP_TALKS).map(sessionOf));
    if (!text.includes('自己捏角色卡，再跟 AI 扮演的角色对戏')) return null;
    const { cards, talk } = calm ? TAVERN_SETS[1] : rotate(ctx, TAVERN_SETS);
    return JSON.stringify({ cards, sessions: [{ ...sessionOf(talk), cardName: talk.serviceName }] });
}

/** 用某张角色卡开一局。卡是用户自己写的，剧情只用卡名，不替它编设定。 */
function tavernOpening(ctx: DemoCtx): string {
    const card = grab(ctx.requestText, /这次的对手是你的角色卡「(.+?)」/) || '旅人';
    const world = ctx.requestText.includes(`「${card}」（大型世界卡）`);
    const [title, lines] = world ? ['第一扇门', [
        `对方: 【${card}】大门在身后合上，发出一声很轻的叹息。*眼前是三条路：左边铺着白石，中间积着浅水，右边什么也没有，只有风。*一块木牌插在路口，字迹还没干：「先选路，再想名字。」远处有人敲了一下钟，算是欢迎。`,
        '我: *他蹲下来，用手指碰了碰中间那条路的水面，水没有湿他的手。*「有意思。」他把鞋带重新系紧，抬头看向木牌，「如果我三条都想走呢？」',
        '对方: 木牌上的字慢慢化开，换成了新的一行：「那就要付三份代价。」*水面浮起一枚旧硬币，正面是一只眼睛，反面是一扇窗。*风从右边那条空路吹过来，带着烤面包的香味，和这里的一切都不相称。「第一份代价：说一件你从没告诉过别人的小事。」',
        '我: *他捡起硬币，在指间转了两圈，忽然笑了。*「小时候我以为月亮是跟着我一个人走的，后来发现它跟着所有人，还难过了一整天。」他把硬币抛起来，接住，盖在手背上，「够付第一份吗？」（面板先别弹，等我走进去再给我看属性）',
    ]] as const : rotate(ctx, [
        ['迟到的约定', [
            `对方: 车站的灯坏了一半，剩下的一半照着长椅。*${card}坐在亮的那头，身边放着两杯已经不冒热气的茶。*听见脚步声，对方没有回头，只把其中一杯往旁边推了推。「我数过了，你迟到了四十一分钟。」停了一下，又说，「不过茶是我故意买早的，不怪你。」`,
            '我: *他在暗的那一头坐下，喘得厉害，外套上沾着几片叶子。*「路上有座桥在修，我绕了一大圈。」他捧起凉茶喝了一口，居然点了点头，「凉的也好喝。你等人的时候都在想什么？」',
            `对方: *${card}终于转过脸来，借着那点灯光看了看他肩上的叶子，伸手摘掉一片。*「想你会编什么理由。」语气很平，指尖却没有马上收回去，「桥这个理由，比我想的五个都好。」末班车的铃声从远处传来，越来越近，谁也没有起身。`,
            '我: *他听着铃声，把空杯子放在两个人中间，像放下一个小小的标记。*「不是理由，是真的。」他说，「你要是不信，明天我带你去看那座桥。」车门在他们面前打开，又关上。（就停在这里，别让车再开回来）',
        ]],
        ['借一把伞', [
            `对方: 加班到九点，雨下得毫无预兆。*${card}站在公司楼下的便利店的屋檐下，手里握着一把明显太小的伞，看看天，又看看你。*「我算过了，」对方说得很严肃，「这把伞能遮一个半人。」伞撑开的时候，有一根伞骨歪着，像在举手提问。`,
            '我: *她把装着电脑的包换到另一边肩上，认真打量了一下伞面。*「那半个是谁？」话问出口，自己先笑了。她往伞下迈了一步，又退回来半步，雨水正好落在两个人中间的那条缝里。',
            `对方: 「轮流当。」*${card}把伞往她那边偏了偏，自己的左肩很快湿了一块，却装作没有发觉。*「到路口换你偏给我，公平。」走了十几步，又补充道，「路口有点远。」`,
            '我: *她伸手把伞柄扶正，手指碰到了对方的，没有立刻松开。*「不用等路口。」她说，「现在就换，我来撑，我力气比你大。」雨声一下子变得很响，像在鼓掌。',
        ]],
    ] as const);
    return JSON.stringify({ title, transcript: lines.join('\n') });
}

type AiService = 'tavern' | 'deep' | 'assistant';
const AI_REPLIES: Record<AiService, string[]> = {
    tavern: [
        '*他没有马上接话，先把对方的话在心里掂了掂，才往前迈了一步。*「你说得对，但是不全对。」他抬手指向窗外，「天快亮了，剩下的一半，等路上再告诉我。」（这一段不错，下一层把节奏放慢，先写风，再写人）',
        '「等一下。」*她伸手按住桌沿，桌上的烛火跟着晃了晃。*「你刚才停顿了，你平时不停顿的。」她看着对方的眼睛，声音放轻了，「说吧，我听着，这次不打断你。」',
        '*他低头笑了一下，把帽子摘下来放在两人中间。*「那就按你的规矩来，输的人讲真话。」他把硬币推过去，「你先。」（提醒一下：别让我赢得太容易，不好玩）',
    ],
    deep: [
        '你这么说，我反而不知道怎么接了。\n其实我知道答案，只是想听别人先说出来。说出来以后，好像就不能再装作不知道了。',
        '嗯……这句我想留着。\n平时没有人这么问我，他们都问「好了没有」。好没好我不知道，但是比昨天轻一点。',
        '等等，你别这么快就理解我，我还没准备好被理解。\n……好吧，继续说，我在听。',
    ],
    assistant: [
        '行，这个说得通。那我再问一个：如果照你说的做了，对方还是不回，第二步是什么？别跟我说「保持耐心」。',
        '你这个回答有八成像抄来的，不过剩下两成挺有用。我先试试，试坏了回来找你。',
        '懂了，记下来了。顺便问一句，你会不会觉得我问的问题很奇怪？算了，你肯定说不会。',
    ],
};
const AI_CONTINUES: Record<AiService, Array<[ai: string, me: string]>> = {
    tavern: [
        ['*风从门缝里钻进来，把桌上的纸页翻过一页。*对方伸手按住，指节在灯下显得很白。「你问的那件事，我想了一路。」停了很久，才接着说，「答案不在我这里，在你进门时踩过的第三级台阶下面。」', '*他愣了一下，转身就往外走，走到门口又折回来。*「一起去。」他把灯塞进对方手里，「你带路，我怕我踩错台阶。」夜色在门外安静地等着，像早就知道他们会出来。'],
        ['*对方没有回答，只是把一直攥着的手慢慢摊开。*掌心里躺着一枚旧纽扣，线头还在。「你上次掉的。」语气很淡，耳朵却有点红，「我不是特意留着，是忘了扔。」', '*她把纽扣拿起来，对着光看了看，又放回对方手心，替对方把手指一根一根合上。*「那就继续忘着。」她说，「哪天我来取，你要记得你忘了。」'],
    ],
    deep: [
        ['谢谢你愿意把这一段说完。我注意到你写到最后，句子变短了。刚才那句话里，哪一个字是最难说出口的？', '「想」。前面的都是在绕路，绕到最后就剩这一个字。写出来才发现，也没有那么吓人'],
        ['我不想急着给你建议，你要的好像也不是建议。如果今晚只允许你留下一个念头，其余的都交给明天，你留哪一个？', '留「今天已经够了」这个。其他的先排队，明天按顺序叫号'],
    ],
    assistant: [
        ['好问题！建议分三步：第一，把想说的话写下来；第二，删掉一半；第三，挑天气好的时候发出去！最后一步最关键哦！', '第二步删到只剩四个字了。你确定这样对方能看懂？'],
        ['以下是补充说明：1. 先处理今天能完成的部分。2. 其余的写在便签上。3. 便签不要超过三张。希望这对你有帮助。', '便签已经五张了。能不能申请一下名额，多出来的两张是同一件事'],
    ],
};
const ALL_AI_TALKS = [...ASSISTANT_TALKS.flat(), ...DEEP_TALKS.flat(), ...TAVERN_SETS.map(set => set.talk), CALM_AI_TALK];
/** 这段会话里刚出现过求助引导时的接话和续写。 */
const CALM_AI_REPLIES = ['嗯，看到了。今天先说到这儿，我去倒杯水。', '好，不用急着往下说，慢慢来。', '先停一停吧，我就在旁边待着。'];
const CALM_AI_CONTINUES: Array<[ai: string, me: string]> = [['好，那就先停在这里。需要的时候我随时在。', '嗯，我去倒杯温水，晚点再说。'], ['不用找话题，安静待一会儿也可以。', '好，那就安静待一会儿。']];
const flat = (text: string) => text.replace(/\s+/g, '');

/** 会话里最后一段「对方」的话，也就是用户扮 AI 时发的那条，可能有好几行。 */
const lastAiLine = (transcript: string) => transcript.slice(transcript.lastIndexOf('\n对方: ') + 1).replace(/^对方: /, '').split('\n我: ')[0];

function aiContinue(ctx: DemoCtx): string {
    const text = ctx.lastUser;
    // 用户那句求助存下来以后、回复出来之前应用被关掉了：由 TA 把引导补上
    const last = lastAiLine(text);
    if (isCrisisInput(last) && !text.slice(text.lastIndexOf(last)).includes(CRISIS[0])) return `我: ${CRISIS.join('\n')}`;
    if (afterCrisis(ctx)) {
        const [ai, me] = rotate(ctx, CALM_AI_CONTINUES);
        return `对方: ${ai}\n我: ${me}`;
    }
    // 从示例会话接着走：第一次接它自己的下一个来回，之后用通用的
    const talk = ALL_AI_TALKS.find(({ lines, more }) => text.includes(lines[lines.length - 1].slice(3)) && !text.includes(more[1]));
    const service: AiService = text.includes('你在还原一段"酒馆"') ? 'tavern' : text.includes('温和有洞察、正事办得好') ? 'deep' : 'assistant';
    const [ai, me] = talk?.more ?? AI_CONTINUES[service].find(pair => !flat(text).includes(flat(pair[1]))) ?? rotate(ctx, AI_CONTINUES[service]);
    return `对方: ${ai}\n我: ${me}`;
}
function aiReply(ctx: DemoCtx): DemoReply {
    if (isCrisisInput(lastAiLine(ctx.lastUser))) return { content: CRISIS.join('\n'), typing: true };
    if (afterCrisis(ctx)) return { content: rotate(ctx, CALM_AI_REPLIES), typing: true };
    const service: AiService = ctx.requestText.includes('现在轮到你（玩家）写这一层楼') ? 'tavern' : ctx.requestText.includes('（你的树洞，') ? 'deep' : 'assistant';
    return { content: rotate(ctx, AI_REPLIES[service]), typing: true };
}

/** 长会话折叠成的前情提要，之后每次续写都带着：只摘这一段里的原话。 */
function aiRecap(ctx: DemoCtx): string {
    const text = ctx.requestText;
    const session = grab(text, /【本段需要总结的记录】\n([\s\S]*?)\n\n要求：/);
    const [, me, ai] = text.match(/"我"=玩家 (.+?)，"对方"=AI 扮的角色「(.+?)」/) ?? text.match(/把下面这段(.+?) 和 AI「(.+?)」的对话总结成/) ?? ['', '机主', '对方'];
    const rows = [...session.matchAll(/^(我|对方): (.+)$/gm)].map(([, who, words]) => ({ who: who === '我' ? me : ai, text: words.replaceAll('*', '') }));
    const quotes = quoteRows(rows, [me, ai], 8, 28);
    return `${DEMO_MARK}这一段是${me}和「${ai}」的 ${rows.length} 条往来。${quotes.length ? `${saidBy(quotes)}。以上为原话摘录，未作概括。` : '没有可以照录的原话，需要时请查看折叠的原文。'}`;
}

// ─── 查手机：人际关系 ───

interface Exchange { a: string[]; b: string[]; aTail: string; bTail: string }
/** 两个真实角色私下聊：a 主动发，b 回。按聊到第几段往下走。 */
const EXCHANGES: Exchange[] = [
    { a: ['{other}，在忙吗？', '刚才翻通讯录翻到你，忽然想问问你最近怎么样。', '顺便打听一件事：你知不知道哪里能修雨伞？伞骨断了一根，舍不得扔。'], aTail: '[[Δ:+2]]',
        b: ['在，刚泡好茶。', '最近还行，就是睡得有点晚。', '修伞的话，老市场二楼有个摊子，老板话很少，手很稳。', '不过他只上午开门，你别白跑一趟。'], bTail: `[[Δ:+3]]\n[[了解:${DEMO_MARK}会为一把旧伞专门跑一趟，应该是个念旧的人]]` },
    { a: ['伞修好了！', '老板真的一句话都没说，修完冲我竖了个大拇指。', '为了谢你，请你喝东西，地方你挑。'], aTail: `[[Δ:+4]]\n[[了解:${DEMO_MARK}记得住小店几点开门，比看起来细心]]`,
        b: ['竖大拇指是最高评价，我去了三次才拿到一个。', '那就河边那家吧，靠窗的位置下午有太阳。', '周六三点？别迟到，迟到了点心就归我。'], bTail: '[[Δ:+4]]' },
    { a: ['我到了。', '你说的靠窗位置被一只猫占了。', '我跟它商量了一下，它不同意。'], aTail: '[[Δ:+3]]',
        b: ['我在拐角，两分钟。', '那只猫是老板养的，认垫子不认人。', '你坐它对面，等一会儿它自己会让出来一半，亲测有效。'], bTail: `[[Δ:+3]]\n[[了解:${DEMO_MARK}会认真跟猫讲道理，挺有意思]]` },
    { a: ['今天很开心，点心确实比茶好。', '回来才发现你的书落在我这儿了，书签夹在第八十页。', '我能先看两页再还你吗？'], aTail: '[[Δ:+5]]',
        b: ['看吧，看完告诉我结局，我一直没敢往后翻。', '不着急还。', '下次见面的理由这不就有了。'], bTail: '[[Δ:+5]]' },
];
/** 上面的连续剧情聊完以后用的：每段自成一个话题，不管前面聊到哪里、隔多久再来一遍都接得上。 */
const SMALL_TALKS: Exchange[] = [
    { a: ['{other}，我今天路过一家花店，门口写着「今日只卖白色」。', '想起你，就拍了一张，后来发现手指挡住了一半。', '你最近有没有看到什么奇怪的招牌？'], aTail: '[[Δ:+1]]',
        b: ['有，楼下那家写着「老板去钓鱼了，鱼来了再开门」。', '已经写了三天。', '我猜鱼还没同意。'], bTail: '[[Δ:+1]]' },
    { a: ['{other}，问你一个没什么用的问题。', '今天要是能多出一个小时，你会放在早上还是晚上？', '我选晚上，放在早上只会多睡一小时。'], aTail: '[[Δ:+1]]',
        b: ['放在下午四点。', '那个时间最容易犯困，多出来的一小时可以光明正大地发呆。', '你那一小时要是用不完，可以借我。'], bTail: '[[Δ:+1]]' },
    { a: ['{other}，我在整理抽屉，翻出一把不认识的钥匙。', '试过家里所有的门，都不是。', '你说它会不会是在等一扇还没遇到的门？'], aTail: '[[Δ:+1]]',
        b: ['也可能是邮箱、自行车或者日记本的。', '先别扔，放在显眼的地方。', '等哪天用上了，第一个告诉我。'], bTail: '[[Δ:+1]]' },
];
const lastOf = (lines: string[]) => lines[lines.length - 1];
/** 这位角色和用户的聊天里刚出现过求助引导时用：不逗趣，好感也不加。 */
const CALM_EXCHANGES: Exchange[] = [
    { a: ['{other}，这会儿方便吗？', '没什么要紧的事，就是想找个人说两句话。'], aTail: '[[Δ:0]]', b: ['方便。', '你慢慢说，我听着。'], bTail: '[[Δ:0]]' },
    { a: ['{other}，今天天黑得早。', '我把灯都打开了，屋里亮一点。'], aTail: '[[Δ:0]]', b: ['我这边也是。', '早点休息，明天再说别的。'], bTail: '[[Δ:0]]' },
    { a: ['{other}，刚烧了一壶水。', '给你也留了一杯的位置，哪天路过就进来坐坐。'], aTail: '[[Δ:0]]', b: ['好，路过一定来。', '今天就先这样，安安静静的挺好。'], bTail: '[[Δ:0]]' },
];
/** 对方照常聊、这一方需要平静时的回复，不接具体话题。 */
const CALM_ANSWER = ['看到了。', '今天想早点歇着，过两天再细说。'];

/**
 * 联系人私聊里的平静期。引导出现在角色和用户的聊天里，那段聊天写在系统消息中；两位角色自己的往来是另外的消息，
 * 之前聊过多少轮都不该算进去，所以只按那段聊天从引导往后数。用户没再说话时，这段私聊平静过 limit 轮也算过去了。
 */
function staysCalm(ctx: DemoCtx, marks: string[], limit: number): boolean {
    const background = ctx.messages.filter(({ role }) => role === 'system');
    if (!afterCrisis({ messages: background }) && !afterCrisis(ctx)) return false;
    const guides = background.map(({ content }) => messageText(content).split(CRISIS[0]).length - 1).reduce((sum, count) => sum + count, 0);
    const rounds = ctx.messages.filter(({ role, content }) => role === 'assistant' && marks.some(mark => messageText(content).includes(mark))).length;
    return rounds < limit * Math.max(1, guides);
}

function realChat(ctx: DemoCtx): DemoReply | null {
    const text = ctx.requestText;
    const asB = /### \[人际关系 · 「.+?」私聊你\]/.test(text);
    const other = grab(text, asB ? /### \[人际关系 · 「(.+?)」私聊你\]/ : /### \[人际关系 · 私聊「(.+?)」\]/);
    if (!other) return null;
    const typed = (lines: string[], tail: string): DemoReply => ({ content: `${lines.map(line => fill(line, { other })).join('\n')}\n${tail}`, typing: true });
    // 每段的末句在记录里出现过就算聊过
    const calm = staysCalm(ctx, [...CALM_EXCHANGES.flatMap(({ a, b }) => [lastOf(a), lastOf(b)]), lastOf(CALM_ANSWER)], 3);
    if (asB) {
        // 接的是对方刚发来的那一段；认不出时回一句不带具体内容的
        const step = [...EXCHANGES, ...SMALL_TALKS, ...CALM_EXCHANGES].map(item => ({ item, at: text.lastIndexOf(lastOf(item.a)) })).reduce((late, next) => next.at > late.at ? next : late);
        if (calm && !CALM_EXCHANGES.includes(step.item)) return typed(CALM_ANSWER, '[[Δ:0]]');
        return step.at < 0 ? typed(['看到了。', '你说的我记下了，容我想一想再认真回你。'], '[[Δ:0]]') : typed(step.item.b, step.item.bTail);
    }
    // 早先的原文归档以后就看不到了，这时不从头讲那段连续剧情
    const story = calm || text.includes('更早聊过的（你自己的记忆') ? undefined : EXCHANGES.find(item => !text.includes(lastOf(item.a)));
    const pool = calm ? CALM_EXCHANGES : SMALL_TALKS;
    const small = pool.map((_, i) => pool[(ctx.turn + i) % pool.length]).map(item => ({ item, at: text.lastIndexOf(lastOf(item.a)) }));
    const step = story ?? small.reduce((old, next) => next.at < old.at ? next : old).item;
    return typed(step.a, step.aTail);
}

/** 和虚构联系人聊：一次写四个来回，我先开口。 */
const NPC_CHATS: Array<{ turns: Array<[me: string, other: string]>; learned: string }> = [
    { turns: [['在吗？上次你说的那家店，我今天路过了，门关着。', '在在。它周二休息，我忘了跟你说，怪我。'], ['没事，我在旁边买了个烤红薯，不算白跑。', '那家烤红薯！你是不是没要勺子？要了才好吃。'], ['……没要。边走边啃，烫得差点跳起来。', '哈哈哈，下次我带你去，我跟老板熟，他会挑流蜜的给我。'], ['行，那周末？我请红薯，你负责挑。', '成交。穿厚一点，那条巷子风大。']], learned: '熟悉附近的小店，嘴上爱笑人，但会提醒人穿厚点' },
    { turns: [['问你个事，你搬家的箱子还有剩的吗？', '有，阳台上叠了一摞，正愁没地方放。你要搬家？'], ['不搬，想把旧书理一理，理着理着就想捐一部分。', '那你得挑结实的，书最压箱子。我给你留四个厚的。'], ['够了够了。晚上八点我过去拿，方便吗？', '方便，那会儿我在浇花，你按两下铃，一下我听不见。'], ['好，两下。顺便给你带盒点心，楼下新开的。', '那我泡茶。箱子不值钱，点心我收下了，下不为例。']], learned: '家里收拾得井井有条，晚上八点固定浇花，按门铃要按两下' },
    { turns: [['今天那首曲子，你最后一句是不是故意慢了半拍？', '被你听出来了。那句我舍不得唱完。'], ['慢得挺好的，我差点跟不上，但是好听。', '你跟上了，我听见了，你吸气的声音很大。'], ['……下次能不能别说得这么具体。', '那我换个说法：你很认真。这样可以吗？'], ['勉强可以。下周还是老时间？', '老时间。谱子我抄了一份给你，你那份都快翻烂了。']], learned: '耳朵很尖，说话直，会默默替人抄谱子' },
];
/** 机主和用户的聊天里刚出现过求助引导时用。 */
const CALM_NPC_CHAT: typeof NPC_CHATS[number]['turns'] = [
    ['在吗？没什么事，就问一声。', '在的，刚收拾完碗筷。'], ['今天外面有点凉。', '是，出门多穿一件。'], ['那本书我看完了，过两天还你。', '不急，放你那儿也行。'], ['好，那你早点休息。', '你也是，早点休息。'],
];
function npcChat(ctx: DemoCtx): DemoReply {
    const text = ctx.requestText;
    // 换一位联系人也不从同一段讲起
    const chat = NPC_CHATS.map((_, i) => NPC_CHATS[(ctx.turn + i) % NPC_CHATS.length]).find(({ turns }) => !text.includes(turns[3][1])) ?? rotate(ctx, NPC_CHATS);
    // 一次就是四个来回，平静地聊过一次便恢复
    const calm = staysCalm(ctx, [CALM_NPC_CHAT[3][0]], 1);
    const lines = (calm ? CALM_NPC_CHAT : chat.turns).flatMap(([me, other]) => [`我: ${me}`, `对方: ${other}`]);
    // 上一句是机主说的时，要由对方先开口
    if (text.includes('第一行必须用「对方:」开头')) lines.unshift('对方: 刚看到，手机放在厨房了。你说，我听着。');
    return { content: calm ? lines.join('\n') : `${lines.join('\n')}\n[[了解:${DEMO_MARK}${chat.learned}]]`, typing: true };
}

/** 会作为「更早聊过的」一直带进后面的对话：第一人称，只摘这段聊天里的原话。 */
function relationMemory(ctx: DemoCtx): string {
    const other = grab(ctx.requestText, /下面是你和「(.+?)」的一段聊天记录/) || '对方';
    const chat = grab(ctx.requestText, /"{3}\n([\s\S]*?)\n"{3}/);
    const rows = [...chat.matchAll(/^(我|对方): (.+)$/gm)].map(([, who, text]) => ({ who: who === '我' ? '我' : other, text }));
    const quotes = quoteRows(rows, ['我', other], 5, 24);
    return `${DEMO_MARK}我和${other}聊了 ${rows.length} 条。${quotes.length ? `${saidBy(quotes)}。` : '没有可以照录的原话，具体内容要翻聊天记录。'}`;
}

// ─── 人格模拟 ───

type Vibe = 'calm' | 'chaotic' | 'happy' | 'anxious' | 'numb' | 'tender';
type Beat = Record<string, unknown>;
const mono = (monologue = '', pace = 1, vibe?: Vibe) => ({ ...(monologue ? { monologue } : {}), ...(pace > 1 ? { pace } : {}), ...(vibe ? { vibe } : {}) });
const lock = (time: string, app: string, title: string, body: string, say = '', pace = 1): Beat => ({ kind: 'lock', time, notif: { app, title, body }, ...mono(say, pace) });
const think = (say: string, vibe: Vibe = 'calm', pace = 1): Beat => ({ kind: 'thought', ...mono(say, pace, vibe) });
const push = (app: string, title: string, body: string, say = '', tone = 'push'): Beat => ({ kind: 'notification', notif: { app, title, body, tone }, ...mono(say) });
const appBeat = (name: string, view: string, data: unknown, say = '', pace = 1): Beat => ({ kind: 'app', app: { name, view, [view]: data }, ...mono(say, pace) });
/** 以「我:」开头的是机主说的。 */
const talkBeat = (name: string, lines: string[], say = '', pace = 1) => appBeat('消息', 'chat', { name, lines: lines.map(line => ({ me: line.startsWith('我:'), text: line.replace(/^我: ?/, '') })) }, say, pace);
const compose = (to: string, drafts: string[], sent: string | null, say = '', pace = 3) => appBeat('消息', 'compose', { to, drafts, sent }, say, pace);
/** 以「-」开头的是搜了又删的。 */
const search = (queries: string[], say = '') => appBeat('搜索', 'search', { engine: '搜索', queries: queries.map(q => q.startsWith('-') ? { q: q.slice(1), deleted: true } : { q }) }, say);
const notes = (title: string, items: string[], say = '') => appBeat('备忘录', 'notes', { title, items }, say);
const photo = (caption: string, date: string, tint: string, say = '', pace = 2) => appBeat('相册', 'photo', { caption, date, tint }, say, pace);
const music = (song: string, artist: string, state: string, say = '') => appBeat('音乐', 'music', { song, artist, state }, say);
const tabs = (items: string[], say = '') => appBeat('浏览器', 'browser', { tabs: items }, say);
const weather = (temp: number, desc: string, say = '') => appBeat('天气', 'weather', { city: '本地', temp, desc }, say);
const flash = (label: string, caption: string, date: string, tint: string): Beat => ({ kind: 'flashback', flashback: { label, caption, date, tint }, monologue: '', pace: 2 });
const page = (name: string, text: string, say = '', pace = 1): Beat => ({ kind: 'app', app: { name, view: 'generic', text }, ...mono(say, pace) });
const fin = (time: string): Beat => ({ kind: 'end', time });

const SIM_DAILY = [
    {
        title: '一锅咖喱的下场', ending: '锅还泡着', summary: `${DEMO_MARK}锅泡在水池里，水面浮着一小片洋葱。灯关了，手机扣在桌上，又亮了一下。`,
        buff: { name: 'quiet_content', label: '懒懒的满足', emoji: '🍛', color: '#e0a458', intensity: 1, description: '折腾了一晚上只做出一锅焦咖喱，但心里莫名踏实，说话会比平时软一点。' },
        beats: [
            lock('17:42', '日历', '今天没有安排', '共 0 项', '没有安排。听起来像夸奖。'),
            think('冰箱里还有半颗洋葱，两根胡萝卜。它们看我的眼神不对。'),
            weather(16, '多云转小雨', '要下雨。那就不出门了，正合我意。'),
            search(['-咖喱 简单', '-咖喱 十分钟', '咖喱 零失败 新手'], '零失败，这三个字我记住了。'),
            tabs(['零失败咖喱（已读 30%）', '洋葱为什么会让人哭', '不粘锅怎么保养', '半年前没看完的纪录片'], '标签页开了四十七个，每一个都是我以后会看的。'),
            music('慢火车', '灰鸽子乐队', '单曲循环', '切菜要配点节奏。'),
            think('洋葱真的会让人哭。不是难过，是化学。', 'calm'),
            push('快递', '包裹已到驿站', '请于明日 20:00 前领取', '明天的事明天再说。'),
            talkBeat('陆一鸣', ['晚上干嘛', '我: 做咖喱', '你？', '我: 我怎么了', '没什么，祝咖喱平安'], '看不起谁呢。'),
            think('水放多了。没关系，煮一煮就少了。'),
            photo('一锅颜色可疑的咖喱，热气糊住了镜头', '今天 18:51', '#8a5a2b', '拍糊了。糊了好，糊了看不出真相。'),
            compose('陆一鸣', ['你看', '你看，是不是还挺像样的', '颜色深是因为灯光'], null, '算了，等成功了再发。', 2),
            push('视频', '你关注的博主更新了', '《三分钟学会糖醋排骨》', '就看三分钟。'),
            think('……什么味道。', 'anxious', 2),
            think('锅！', 'chaotic', 3),
            search(['-锅底烧焦了还能吃吗', '-焦味怎么去掉', '-咖喱 黑色', '锅底烧焦怎么洗'], '搜索记录一条比一条诚实。'),
            talkBeat('陆一鸣', ['咖喱呢', '我: 平安', '我: 锅不太平安', '哈哈哈哈哈哈', '要不要过去救你'], '笑得真大声，隔着屏幕都听见了。'),
            think('上面那层其实能吃。甚至有点好吃。', 'happy'),
            flash('去年冬天', '一群人挤在小厨房里，窗玻璃全是雾，有人在上面画了一只猪', '某个下雪的晚上', '#5a4a3a'),
            think('那次也烧焦了。那次是谁的锅来着。', 'tender', 2),
            compose('陆一鸣', ['不用', '不用啦，下次', '下次来，我做成功的那种'], '下次来，带锅。', '发出去了。没有删。', 2),
            talkBeat('陆一鸣', ['我: 下次来，带锅', '好。带两个'], '两个。这人对我的实力判断很准确。'),
            notes('待办', ['洗锅', '取快递', '把第 47 个标签页看完', '买新的洋葱（对它好一点）'], '洗锅写在第一条，已经算完成一半了。'),
            think('雨好像停了。窗户上没有人画猪，有点空。', 'tender'),
            lock('22:58', '闹钟', '明天 07:30', '将在 8 小时 32 分钟后响铃', '晚安，锅。'),
            fin('23:04'),
        ],
    },
    {
        title: '伞在谁那里', ending: '伞还没要回来', summary: `${DEMO_MARK}雨下到傍晚才停。桥上的人都收了伞，只有一个人慢慢走着，袖子湿了一截。`,
        buff: { name: 'light_step', label: '脚步轻了点', emoji: '🌂', color: '#7aa2c9', intensity: 1, description: '淋了一点雨，但是和很久没说话的人重新接上了话，心情比天气好。' },
        beats: [
            lock('07:30', '闹钟', '起床', '第 1 次提醒', '再给我五分钟。'),
            lock('07:36', '闹钟', '起床', '第 2 次提醒', '刚才那五分钟是谁偷走的。'),
            weather(14, '有雨，记得带伞', '伞。'),
            think('伞不在门口，也不在阳台。也不在我愿意承认的任何地方。'),
            notes('东西在哪儿', ['备用钥匙：花盆底下', '充电宝：蓝色包', '伞：？？？'], '写这个备忘录的我，到「伞」这一行放弃了。'),
            photo('地铁口，一把灰伞撑在两个人头上，只拍到半边肩膀', '三个月前', '#6b7280', '啊。在那儿。'),
            think('所以伞在宋悠那里。三个月了，也没人提。', 'calm', 2),
            talkBeat('宋悠', ['我到家啦，伞下次还你', '我: 好，不急', '（三个月前）'], '「不急」。我可真大方。'),
            compose('宋悠', ['在吗', '今天下雨了', '你那边下雨吗'], null, '一大早问这个，好像在讨债。', 2),
            push('出行', '前方道路积水', '预计晚到 11 分钟', '那就晚到吧，雨又不是我下的。'),
            music('屋檐下', '小满', '随机播放', '随机到这首，手机是故意的。'),
            talkBeat('工作群', ['今天谁带了伞借我一下', '没带', '我也没带', '我: 没带'], '全军覆没。心里平衡多了。'),
            think('下午三点，雨声很适合睡觉。不可以睡觉。'),
            search(['-折叠伞 推荐', '-伞 借出去怎么要回来', '灰色格子伞 同款'], '搜到同款了，二十九块。所以我不是为了那把伞。'),
            think('等等，那我是为了什么。', 'anxious', 2),
            push('消息', '宋悠', '今天下雨，忽然想起来你的伞还在我这儿！', '！！！', 'sms'),
            think('不要秒回。数到十。一、二、三', 'happy', 2),
            compose('宋悠', ['哈哈我都忘了', '没事，送你了', '你什么时候有空，我去拿'], '你什么时候有空，我去拿', '三个数就够了，十太长。', 3),
            talkBeat('宋悠', ['我: 你什么时候有空，我去拿', '今天？不过我现在也在用它', '我: 那你先用', '那我用它来接你？'], '用我的伞，来接我。这个逻辑我喜欢。', 2),
            think('窗户上能看见自己在笑。赶紧收一收。', 'happy'),
            push('天气', '降雨即将结束', '预计 17:40 转多云', '别啊。'),
            lock('17:52', '消息', '宋悠', '雨停了……我还拿着伞，好傻', '那更要来了，多好认。'),
            photo('傍晚的桥，地上一片亮晶晶的水，远处有个人举着收好的伞在挥', '今天 18:07', '#c98a6b', '', 2),
            think('伞最后还是没拿回来。她说下次还。好，不急。', 'tender', 2),
            lock('23:12', '日历', '周六 15:00 已添加', '还伞', '这次写进日历了。'),
            fin('23:15'),
        ],
    },
];
const SIM_SLEEPLESS = {
    title: '两点零七分', ending: '天亮前睡着了', summary: `${DEMO_MARK}屏幕在四点半暗下去。窗外有一辆扫街的车慢慢开过，灯在天花板上走了一圈。`,
    buff: { name: 'drowsy_soft', label: '没睡醒的柔软', emoji: '🌙', color: '#6d6a9c', intensity: 2, description: '昨晚睡得很少，反应慢半拍，防备也少了半拍，说话会带一点鼻音似的软。' },
    beats: [
        lock('02:07', '健康', '睡眠模式已开启', '开启于 23:30', '你开你的，我醒我的。'),
        think('只看一眼时间。只看一眼。'),
        search(['-睡不着怎么办', '-凌晨两点还没睡第二天会怎样', '-为什么一躺下就想起尴尬的事', '猫半夜为什么跑酷'], '最后一个跟我没关系，但是它有意思。'),
        think('楼上有脚步声。原来也有人没睡。有点安慰，又有点不服气。'),
        music('白噪音 · 小雨', '自然声音', '定时 30 分钟', '听雨听得想上厕所。'),
        tabs(['数羊为什么没有用', '深海里的鱼睡觉吗', '以前的室友现在在做什么', '一分钟入睡法（第 6 次打开）'], '第六次了，一分钟入睡法，我们俩谁也别放过谁。'),
        photo('合租那间屋子的窗台，上面一只纸折的船', '刚工作的那年夏天', '#7c8a6a', '怎么翻到这儿来了。'),
        think('那只船是室友折的。他说能浮起来，结果一下水就沉。', 'tender', 2),
        think('当时我笑得太大声了。他没笑。', 'numb', 2),
        talkBeat('阿树（以前的室友）', ['生日快乐', '我: 谢谢！你也是！', '我生日在十一月……', '（两年前）'], '「你也是」。两年了，这三个字每个月都要来找我一次。'),
        think('啊——————', 'chaotic', 3),
        compose('阿树（以前的室友）', ['睡了吗', '忽然想起你折的船', '那次我不该笑的'], null, '凌晨两点四十发这个，会吓到人。', 3),
        lock('02:51', '电量', '剩余 18%', '建议连接充电器', '你也累了是吧。'),
        think('喝口水。冰箱的灯好亮，像在审问我。'),
        notes('睡不着的时候写的', ['船要用防水的纸', '羊会不会也在数人', '跟阿树说一声'], '前两条明天看肯定会删。第三条留着。'),
        compose('阿树（以前的室友）', ['在？', '你还会折船吗'], null, '又打开了。手指比我诚实。'),
        think('发出去也没关系吧。他会当成是闹钟。', 'anxious', 3),
        compose('阿树（以前的室友）', ['你还会折船吗', '我找到防水的纸了'], '你还会折船吗？我找到防水的纸了', '发了。好，扣过去，不看。', 3),
        lock('03:22', '消息', '阿树（以前的室友）', '你怎么也没睡', '……', 3),
        talkBeat('阿树（以前的室友）', ['我: 你还会折船吗？我找到防水的纸了', '你怎么也没睡', '会。上次那只沉了，我改良了很多年', '我: 对不起，当时我笑得太大声了', '你笑了吗？我只记得你把它捞起来，晾在窗台上'], '我捞了？', 2),
        think('我只记得笑，他只记得捞。', 'tender', 3),
        think('那就按他的版本来。', 'tender', 2),
        talkBeat('阿树（以前的室友）', ['睡吧', '我: 你先', '好，我数三下'], '一。', 1),
        lock('04:31', '健康', '睡眠模式', '已为你记录 0 小时 0 分钟', '马上就有了。'),
        fin('04:33'),
    ],
};
const SIM_EVENTS = [
    {
        title: '最后一条消息之后', ending: '发送了四个字', summary: `${DEMO_MARK}对话框里多了一行很短的话。窗台上的水杯空了，天已经黑透。`,
        buff: { name: 'raw_relief', label: '哭过之后的轻', emoji: '🫧', color: '#8fb7c9', intensity: 2, description: '刚和很重要的朋友和好，眼睛还有点肿，心里却松开了，会格外珍惜身边的人。' },
        beats: [
            lock('16:20', '消息', '小满', '（已撤回一条消息）', '撤回了什么。'),
            think('不看。不关我的事。', 'numb'),
            talkBeat('小满', ['你永远都是这样', '我: 我哪样了', '算了，当我没说', '我: 行', '（对方撤回了一条消息）'], '「行」。我当时觉得这个字很帅。'),
            think('现在觉得像关门。', 'numb', 2),
            page('消息', '她把给我的备注名改成了一个句号，过了一分钟，又改了回来。', '改回来了。'),
            music('退潮', '灰鸽子乐队', '单曲循环', '别放这首。……算了，放吧。'),
            search(['-朋友撤回的消息怎么看', '-吵架之后谁先说话', '-为什么最熟的人说话最伤人', '附近好吃的云吞'], '最后这个是认真的，我一天没吃东西。'),
            push('外卖', '今日优惠', '你常点的「巷口热汤面」满 30 减 8', '她也喜欢那家。不点了。'),
            talkBeat('共同好友 · 阿郑', ['你俩怎么了', '我: 没怎么', '她也说没怎么', '你俩真有默契'], '默契用在这种地方。', 1),
            think('其实是我先没去的。她等了四十分钟，我发了个「临时有事」。', 'anxious', 2),
            think('那天我只是没起来。我没说。', 'anxious', 2),
            photo('演出票两张，座位连着，日期是上周六', '上周六', '#5b4a6e', '她攒了两个月。', 3),
            think('她没提票的事。她说的是「你永远都是这样」。', 'numb', 3),
            compose('小满', ['票的事', '票的事对不起，我那天', '我那天其实是睡过头了'], null, '「其实」两个字一打出来，前面的话全成了借口。', 3),
            lock('19:05', '电量', '剩余 9%', '请尽快充电', '连你也催。'),
            compose('小满', ['我错了', '我错了，但是你也不该说「永远」', '但是'], null, '不能有「但是」。', 3),
            think('打开。关上。打开。她的头像换了，是我们去年喂的那只橘猫。', 'anxious', 3),
            flash('去年秋天', '两个人蹲在台阶上，猫只理其中一个。另一个假装不在乎', '十月的某个下午', '#a8784a'),
            think('那天她把最后一口面包给了我，说猫已经吃饱了。猫明明没有。', 'tender', 3),
            think('我怎么会觉得「行」很帅。', 'chaotic', 3),
            compose('小满', ['那天我睡过头了，没敢告诉你。票我知道你攒了很久。', '对不起，我来晚了'], '是我不好', '四个字。删掉的那些，见面再说。', 3),
            think('已送达。已送达。已送达。', 'anxious', 3),
            lock('19:26', '消息', '小满', '正在输入…', '停了。', 3),
            lock('19:29', '消息', '小满', '你吃饭了没有', '……', 3),
            talkBeat('小满', ['我: 是我不好', '你吃饭了没有', '我: 没', '巷口热汤面，二十分钟，迟到一分钟我就先吃你那碗'], '鞋呢。我鞋呢。', 2),
            think('外面风很大。跑起来就不冷了。', 'happy'),
            lock('19:47', '消息', '小满', '看见你了，别跑，路滑', '没迟到。', 1),
            fin('19:48'),
        ],
    },
    {
        title: '结果公布之前', ending: '没有立刻点开', summary: `${DEMO_MARK}邮件在 15:04 送到，17:41 才被打开。中间的两个多小时，手机屏幕亮了六十二次。`,
        buff: { name: 'after_storm', label: '悬着又落地', emoji: '🍃', color: '#7fae8e', intensity: 2, description: '紧张了一整天，结果出来以后有点空，也有点高兴，想跟人说说话但不知道从哪儿说起。' },
        beats: [
            lock('06:11', '日历', '今天 · 15:00', '结果公布', '闹钟是七点的。我比它还急。'),
            think('还有八小时四十九分钟。不算数，心算的。', 'anxious'),
            search(['-结果一般会准时公布吗', '-邮件延迟怎么办', '-没有收到邮件是不是没通过', '怎么让自己不去想一件事'], '第一条建议：不要反复搜索。好的。'),
            notes('如果通过了', ['告诉爸妈', '请大家吃饭', '买那双看了很久的鞋'], ''),
            notes('如果没有通过', ['睡觉', '也吃饭'], '第二张单子写得好短。'),
            talkBeat('妈', ['今天是不是出结果', '我: 是', '紧张不', '我: 还行', '晚上炖汤，不管怎样都有汤'], '「不管怎样都有汤」。眼睛有点热，肯定是没睡好。', 2),
            weather(21, '晴', '天气这么好，像在提前安慰我。'),
            push('银行', '自动续费提醒', '您订阅的「冥想课程」已续费 18.00 元', '我一节都没听过。刚好，今天开始。'),
            appBeat('冥想', 'music', { song: '五分钟呼吸练习', artist: '第 1 课', state: '播放 0:43 后暂停' }, '她让我想象一片湖。湖里全是邮件。'),
            think('十四点五十。手是凉的。', 'anxious', 2),
            lock('14:58', '消息', '阿郑', '出了没出了没', '没有！'),
            think('十四点五十九。时间今天是用脚走的。', 'anxious', 3),
            lock('15:04', '邮件', '关于您的结果通知', '您好：感谢您…', '感谢我什么。感谢后面是什么。', 3),
            think('「感谢您」后面一般跟着「但是」。', 'chaotic', 3),
            think('不看。先去洗个杯子。', 'numb', 3),
            think('杯子洗了三遍。它没有那么脏。', 'numb', 3),
            search(['-邮件开头是感谢您 通过', '-邮件开头是感谢您 没通过', '-怎么不点开就看到邮件全文'], '网上的答案对半开。谢谢你们，一点用都没有。'),
            photo('一沓写满字的草稿纸，边上压着一只凉透的杯子', '两个月前 02:16', '#7a6a55', '那天写到天亮，写完觉得，就算没有结果也认了。', 3),
            think('我那时候是这么想的吗。', 'tender', 3),
            think('是。我记得。', 'tender', 2),
            lock('17:41', '邮件', '关于您的结果通知', '1 封未读', '好。', 3),
            page('邮件', '您好：感谢您在过去几个月里的耐心与投入。我们很高兴地通知您……', '', 3),
            think('……', 'calm', 3),
            think('「我们很高兴地通知您」。我把「很高兴」看了四遍。', 'happy', 3),
            compose('妈', ['妈！！！', '妈，过了', '汤可以多放两块排骨'], '妈，汤多放两块排骨', '她会懂的。', 2),
            talkBeat('妈', ['我: 妈，汤多放两块排骨', '早就放了', '早上就放了'], '早上就放了。', 2),
            think('坐在地上坐了一会儿。地板有点凉，挺好的，很真。', 'tender'),
            lock('18:20', '备忘录', '如果通过了', '3 项未完成', '一件一件来。'),
            fin('18:22'),
        ],
    },
];
const SIM_CONFESSION = {
    title: '第十一版草稿', ending: '发送了，也下楼了', summary: `${DEMO_MARK}草稿一共改了十一版，发出去的只有一行。楼下的灯亮着，加完班的人陆续往外走，有一个走得很急。`,
    buff: { name: 'heart_racing', label: '心跳还没慢下来', emoji: '🌇', color: '#e58f7b', intensity: 2, description: '刚把藏了很久的话说出口，整个人又轻又慌，说话会比平时快一点。' },
    beats: [
        lock('07:02', '日历', '今天', '（一颗小星星）', '日历上只画了星星，没敢写字。'),
        think('就今天。昨天也说就今天。', 'anxious'),
        weather(20, '晴，傍晚有晚霞', '连天气都帮我把台词想好了。'),
        notes('草稿 1 到 7', ['其实我', '有件事想跟你说', '你有没有觉得我们', '（这行空着）'], '每一版都停在同一个地方。'),
        search(['-怎么开口比较自然', '-对方秒回是什么意思', '-对方不秒回是什么意思', '附近晚上开着的花店'], '前两条的答案互相打架。'),
        talkBeat('林溪（隔壁部门）', ['早！今天好热', '我: 早', '你怎么只回一个字', '我: 早早早'], '我在干什么。', 2),
        think('三个早。我怎么不直接报时。', 'chaotic'),
        music('慢半拍', '小满', '单曲循环', '第三段歌词像在说我，切掉，又切回来。'),
        push('外卖', '骑手已取餐', '预计 12:20 送达', '其实不饿。'),
        photo('公司楼下的小馆子，两只杯子靠在一起，只拍到对面人的工牌带子', '上个月', '#d8a48f', '那天她说，这家的汤像海。', 2),
        think('我说嗯。我应该说点别的。', 'tender', 2),
        talkBeat('阿郑', ['说了没', '我: 没', '你上周也没', '我: 今天说', '你上周也今天说'], '朋友是用来记账的。'),
        tabs(['花店营业时间', '晚霞几点最好看', '紧张手心出汗怎么办', '如何重新做人'], '最后一个是凌晨搜的。'),
        lock('17:48', '相机', '回忆', '一年前的今天', '别闹。'),
        flash('一年前的今天', '加完班的末班车上，她把耳机分过来一只，歌已经放到一半了', '去年这个时候', '#8f6f7a'),
        think('那首歌的前半段，我后来自己补听了。', 'tender', 3),
        compose('林溪（隔壁部门）', ['在吗', '你还在办公室吗', '你往窗外看'], null, '不行，像恐怖片。', 3),
        compose('林溪（隔壁部门）', ['有件事想跟你说', '也不是什么大事', '是大事'], null, '第九版。第十版。', 3),
        think('手指悬着。晚霞在变暗，它不等人的。', 'anxious', 3),
        lock('18:31', '电量', '剩余 12%', '请及时充电', '连你也在倒数。', 3),
        compose('林溪（隔壁部门）', ['晚霞很好看，我想和你一起看，不止今天', '……'], '晚霞很好看，我想和你一起看，不止今天', '第十一版。发出去的是我，不是手滑。', 3),
        think('手机扣在胸口。它在震，还是我在震。', 'chaotic', 3),
        lock('18:33', '消息', '林溪（隔壁部门）', '你在哪', '', 3),
        talkBeat('林溪（隔壁部门）', ['我: 晚霞很好看，我想和你一起看，不止今天', '你在哪', '我: 楼下', '别动，我下来'], '「别动」。我本来就动不了。', 3),
        think('楼道的灯一层一层亮下来。', 'happy', 2),
        photo('楼顶上最后一条橘色的云', '今天 18:36', '#e08a63', '拍糊了。手在抖，不重拍了。'),
        lock('18:37', '电量', '剩余 9%', '即将进入省电模式', '省吧，后面的不用你记了。'),
        fin('18:37'),
    ],
};
const SIM_FIRST_MEETING = {
    title: '靠窗第二个位置', ending: '约了下一次', summary: `${DEMO_MARK}两杯饮料都喝完了，杯底留着一圈水印。伞架上少了一把伞，多了一把伞。`,
    buff: { name: 'new_page', label: '认识了新的人', emoji: '☕', color: '#8fae8b', intensity: 1, description: '刚认识了一个聊得来的人，有点新鲜，也有点想把今天从头再讲一遍。' },
    beats: [
        lock('13:10', '日历', '14:00 见面', '靠窗第二个位置', '提前五十分钟就紧张，是不是太早了。'),
        think('只在网上聊过。声音没听过，个子不知道。'),
        talkBeat('南风', ['我穿灰色外套', '我: 我也是灰色', '那我们很好认', '我: 店里可能有十件灰色'], '开场白已经用掉了。'),
        search(['-第一次见面聊什么', '-冷场了怎么办', '-握手还是挥手', '灰色外套 显精神'], '挥手吧。握手像签合同。'),
        weather(15, '小雨', '带伞。带那把没有断骨的。'),
        notes('可以聊的', ['她说过的那本书', '她家的狗叫土豆', '不要聊工作'], '土豆是保底话题。'),
        push('出行', '前方到站', '预计 6 分钟', '六分钟够我后悔三次。'),
        music('雨刷', '灰鸽子乐队', '随机播放', '节奏太快，心跳跟着跑。'),
        lock('13:41', '消息', '南风', '我好像来早了', '！！！'),
        think('她也来早了。那我现在进去，算早还是算晚。', 'anxious', 2),
        compose('南风', ['我也到了', '我在门口', '我在门口看招牌'], '我在门口看招牌', '招牌上一共十一个字，我数了两遍。', 2),
        lock('13:43', '消息', '南风', '我看见你了，你在数字', '', 3),
        think('被看见了。', 'chaotic', 3),
        talkBeat('南风', ['我: 我在门口看招牌', '我看见你了，你在数字', '我: 十一个', '第十个字缺了一笔，我也数了'], '是真人。是会数招牌的真人。', 3),
        think('坐下。杯子好烫，正好有地方放手。', 'calm', 2),
        page('备忘录', '她说话比打字慢。笑之前会先看一眼窗外。土豆其实是一只猫。', '去洗手的时候偷偷记的。', 2),
        think('狗变成了猫。保底话题升级了。', 'happy'),
        photo('桌上两只杯子，一把灰伞，一把蓝伞，伞尖的水汇到了一起', '今天 14:52', '#9db0b8', '她去接电话的时候拍的。没拍到人，这样比较礼貌。', 2),
        push('消息', '阿郑', '怎么样怎么样', '不回。现在不是说话的时候。', 'sms'),
        think('刚才安静了大概十秒。奇怪，不难受。', 'tender', 3),
        think('以前冷场我会数到三就说话。这次忘了数。', 'tender', 3),
        lock('16:20', '出行', '末班提醒', '还早，17:30 前均可', '还早。谢谢你说还早。'),
        talkBeat('南风', ['到家了吗', '我: 到了', '你拿错伞了，蓝的是我的', '我: 我手里这把是蓝的', '那下次换回来'], '下次。', 2),
        think('看了看伞。确实是蓝的。真的不是故意的。', 'happy'),
        notes('下次', ['还伞', '看猫（土豆）', '第十个字到底缺哪一笔'], '不用准备话题了，这三条够聊一下午。'),
        lock('21:55', '日历', '周日 15:00 已添加', '还伞', '晚安，蓝色的伞。'),
        fin('21:58'),
    ],
};
const SIM_RESIGN = {
    title: '工位上的绿萝', ending: '带走了一盆绿萝', summary: `${DEMO_MARK}工牌放在抽屉的第一格。电梯下行，屏幕上的数字从 19 数到 1。`,
    buff: { name: 'untethered', label: '空出来的一天', emoji: '🪴', color: '#7da07a', intensity: 2, description: '刚离开待了很久的地方，松了一口气，也有点不知道明天几点该醒。' },
    beats: [
        lock('07:30', '闹钟', '上班', '工作日重复', '最后一次了，居然没有赖床。'),
        think('走同一条路，看见了以前没看见的邮筒。原来它一直在。'),
        push('出行', '早高峰拥挤', '建议错峰', '今天挤一挤也没关系。'),
        talkBeat('工作群', ['早', '早', '今天是不是你最后一天', '我: 是', '……别走'], '「别走」后面跟了一只哭脸，比开会的时候真诚。'),
        notes('要交接的', ['文件夹 A（整理好了）', '文件夹 B（假装整理好了）', '打印机的脾气：先拍左边'], '第三条最重要。'),
        page('邮件', '主题：感谢与告别。正文：大家好，今天是我在这里的最后一天。（光标停在这里，已经二十分钟）', '后面写什么都像获奖感言。', 2),
        search(['-告别邮件怎么写', '-告别邮件 不肉麻', '绿萝可以坐地铁吗'], '可以，抱好就行。'),
        talkBeat('隔壁组小赵', ['中午吃什么，我请', '我: 楼下那家吧', '你不是说再也不吃了', '我: 今天想吃'], '难吃了三年，今天忽然想再确认一下。'),
        photo('加班那晚的窗外，整栋楼只剩两格灯亮着', '去年冬天 23:40', '#46536b', '另一格是谁，到现在也不知道。', 2),
        think('当时觉得很惨。现在看，那两格灯还挺好看的。', 'tender', 2),
        push('日历', '15:00 周会', '已从日程中移除', '移除了。就这么一下。'),
        think('他们去开会了。这一片忽然很安静，只有空调在说话。', 'numb', 2),
        page('抽屉', '两包过期的茶，一只没用过的护腕，三支笔，一张写着「撑过周五」的便签。', '便签没写日期，每个周五都能用。', 2),
        compose('以前带我的师傅', ['师傅，我今天走了', '其实早就想跟您说', '那时候谢谢您没骂我'], null, '第三句是真的，所以最难发。', 3),
        think('打开。关上。茶水间的灯坏了一根，没人报修，我报了。', 'calm', 3),
        page('报修单', '茶水间左侧灯管不亮。提交人：（我）。预计处理时间：3 个工作日。', '修好的时候我不在了。没事，它会亮的。', 3),
        compose('以前带我的师傅', ['师傅，今天是我最后一天。谢谢您当年没骂我。'], '师傅，今天是我最后一天。谢谢您当年没骂我。', '发了。去把杯子洗了。', 3),
        lock('17:26', '消息', '以前带我的师傅', '骂了，你没听出来', '……', 3),
        talkBeat('以前带我的师傅', ['我: 师傅，今天是我最后一天。谢谢您当年没骂我。', '骂了，你没听出来', '好好的，常联系', '绿萝记得一周浇一次'], '他怎么知道我要带走绿萝。', 3),
        think('站起来的时候椅子转了半圈，像在挥手。', 'tender', 3),
        lock('18:00', '闹钟', '下班', '工作日重复', '关掉。……先留着吧，明天再关。', 2),
        music('下行电梯', '灰鸽子乐队', '播放中', '抱着绿萝，腾不出手切歌。'),
        photo('地铁车窗里的倒影，一个人抱着一盆叶子很长的植物', '今天 18:34', '#6f8a72', '叶子蹭到旁边的人，他说没关系，挺好看的。'),
        talkBeat('妈', ['回来吃饭吗', '我: 回', '炖了汤', '我: 我带了一个朋友', '谁啊', '我: 绿萝'], '她真的多摆了一个碗垫。'),
        think('明天几点醒都可以。有点高兴，有点空。', 'calm'),
        lock('23:10', '闹钟', '工作日 07:30', '已关闭', '晚安。'),
        fin('23:12'),
    ],
};
/** 只写等待和陪伴，停在听结果之前：不出现任何诊断或好坏的结论。 */
const SIM_CLINIC = {
    title: '叫到号之前', ending: '推门进去了', summary: `${DEMO_MARK}屏幕上跳到了那个号码。椅子空出来，上面留着一只还温着的纸杯。`,
    buff: { name: 'held_hand', label: '有人陪着', emoji: '🪑', color: '#93a8b5', intensity: 1, description: '在走廊里等了一下午，有点累，但是因为有人陪着，心里比早上安稳。' },
    beats: [
        lock('12:40', '日历', '下午', '取结果', '四个字，看了好几遍。'),
        think('先吃饭。吃了几口，不记得是什么味道。', 'numb'),
        weather(17, '多云', '不晴不雨，刚好，谁也不用配合谁。'),
        notes('要带的', ['证件', '上次的单子', '水', '一件外套（走廊冷）'], '第四条是上次学到的。'),
        push('出行', '目的地附近车位已满', '建议乘坐公共交通', '那就坐车，慢一点也好。'),
        search(['-结果一般多久出来', '楼下便利店 热饮'], '别的先不搜，听医生的。'),
        talkBeat('陆一鸣', ['几点', '我: 两点', '我过去', '我: 不用', '已经在路上了'], '「不用」打得太快，他一眼就看穿了。', 2),
        think('走廊好长，每把椅子上都坐着一个很安静的人。', 'calm', 2),
        page('取号', '您的号码：A047。当前叫号：A021。前面还有 26 位。', '二十六位。那我数二十六次呼吸。', 2),
        music('白墙', '灰鸽子乐队', '音量 2', '开得很小，怕错过叫号。'),
        lock('14:18', '叫号', 'A029', '请到 3 号诊室', '不是我。松了一口气，又提起来。'),
        think('旁边的阿姨在织毛线，浅蓝色的，已经有一只袖子了。'),
        photo('自动贩卖机的灯，玻璃上映着两把空椅子', '今天 14:25', '#8aa0ad', '给自己找点事做。'),
        lock('14:31', '消息', '陆一鸣', '到了，你在几楼', '……三楼。', 2),
        talkBeat('陆一鸣', ['我: 三楼，靠窗', '看见你了', '别站起来', '我给你带了热的'], '热的豆浆，甜的。他居然记得我要甜的。', 3),
        think('他没问我怕不怕，坐下来开始讲他家水管。讲了十分钟。', 'tender', 3),
        think('从来没觉得水管这么好听。', 'tender', 3),
        lock('15:02', '叫号', 'A041', '请到 3 号诊室', '手有点凉，杯子还是热的。', 3),
        compose('妈', ['妈，我今天', '晚上回去跟你说', '晚上想喝汤'], '晚上想喝汤', '先说汤。别的见了面再说。', 3),
        think('A044。A045。有人起身，有人坐下，毛线那只袖子又长了一截。', 'anxious', 3),
        page('叫号屏', 'A046 请到 3 号诊室。请 A047 做好准备。', '准备好了吗。不知道。但是可以站起来了。', 3),
        think('他把外套递过来，说：我在这儿，哪也不去。', 'tender', 3),
        lock('15:19', '叫号', 'A047', '请到 3 号诊室', '是我。', 3),
        lock('15:19', '消息', '妈', '汤炖上了', '好。', 2),
        think('深呼吸一次。推门。', 'calm', 2),
        fin('15:20'),
    ],
};
/** 用户自己写的主题认不出时用：不说那天发生了什么，也不判断是好事还是坏事。 */
const simQuietDay = (theme: string) => ({
    title: '这一天的手机', ending: '留了一盏灯', summary: `${DEMO_MARK}手机放在枕边，屏幕朝下。备忘录里的三行字都划掉了。`,
    buff: { name: 'quiet_day', label: '安静的一天', emoji: '🕯️', color: '#a3a79d', intensity: 1, description: '过了很安静的一天，话不多，但是愿意听人慢慢说。' },
    beats: [
        lock('08:10', '日历', '今天', theme, '嗯，是今天。'),
        think('先别想那么多。起床，洗脸，喝水。'),
        weather(18, '阴转多云', '不冷不热，今天不需要天气来凑热闹。'),
        notes('今天', [theme, '记得吃饭', '手机充电'], '写下来，就不用一直在脑子里转了。'),
        think('写下来了。还是在转。', 'anxious'),
        music('白墙', '灰鸽子乐队', '循环播放', '没有歌词的最好。'),
        push('快递', '包裹派送中', '预计 14:00 前送达', '照常派送。世界照常派送。'),
        search(['-这种时候该做什么', '-怎么让时间过得快一点', '附近安静的地方'], '删掉前两条，留第三条。'),
        talkBeat('陆一鸣', ['今天怎么样', '我: 还行', '我: 有点不知道说什么', '那就不说，我在'], '这个人平时话那么多。', 2),
        think('「我在」两个字，看了好一会儿。', 'tender', 2),
        tabs(['附近安静的地方', '半年前收藏的菜谱', '一篇没看完的文章', '怎么养薄荷'], '每一个标签页都是某一天的我。'),
        photo('窗台上一杯水，光穿过去，落在桌面上', '今天 11:20', '#a8b5b2', '随手拍的。不知道为什么想留着。'),
        think('手机放下。三分钟以后又拿起来。什么都没有。', 'numb'),
        push('健康', '久坐提醒', '您已坐了 1 小时', '知道了，站起来。'),
        page('步数', '今天 3214 步，比昨天多 800 步。', '走了一圈，没有目的地。'),
        talkBeat('妈', ['吃了没', '我: 吃了', '吃的什么', '我: ……面', '那就好'], '停顿的那一下，她肯定看见了。'),
        compose('陆一鸣', ['今天', '今天其实', '你睡了吗'], null, '还是明天说吧。也可能不说。'),
        think('有些事不用马上说清楚。', 'calm', 3),
        think('说不清楚，也算一种说法。', 'calm', 3),
        compose('陆一鸣', ['谢谢'], '谢谢', '两个字，够了。'),
        lock('21:40', '消息', '陆一鸣', '客气什么，早点睡', '好。'),
        think('屋里很静，冰箱嗡了一声。', 'calm', 2),
        notes('今天', [`${theme}（过完了）`, '记得吃饭（吃了）', '手机充电（在充）'], '三行都划掉了。'),
        think('这样就可以了。', 'tender'),
        lock('23:02', '闹钟', '明天 08:00', '已开启', '明天见。'),
        fin('23:04'),
    ],
});

/** 主题说的是不好的结果：不能给「很高兴地通知您」、和好、被答应这类剧本。 */
const HARD_THEME = /失败|落选|落榜|落空|淘汰|拒信|考砸|搞砸|无缘|(?:没|未|沒|不)(?:有|能|曾)?被?(?:通过|过|考上|考好|录取|录用|選上|选上|选中|成功|答应|接受|回应|及格|合格|达标)|挂科|被(?:拒|刷|裁|甩|辞|开除|分手|退)|拒绝|裁员|失业|破产|分手|离婚|失恋|单相思|\b(?:fail(?:ed|ure)?|rejected|rejection|laid off|break ?up|broke up|divorce)\b/i;
/** 主题 → 剧本，从上往下认：坏消息和丧事最先，医院排在「结果」前面。预设主题在 apps/PersonaSim.tsx DAILY / EVENTS。 */
const SIM_THEMES: Array<[theme: RegExp, script: object]> = [
    [/失眠|睡不着/, SIM_SLEEPLESS], [/医院|体检|复诊|看病|检查结果/, SIM_CLINIC], [/争吵|吵架|冷战/, SIM_EVENTS[0]], [/成绩|结果|公布|录取|放榜/, SIM_EVENTS[1]],
    [/告白|表白/, SIM_CONFESSION], [/第一次见|初次见|初见/, SIM_FIRST_MEETING], [/离职|辞职/, SIM_RESIGN],
    [/上班|通勤/, SIM_DAILY[1]], [/宅家/, SIM_DAILY[0]],
];
function personaScript(ctx: DemoCtx): string {
    const theme = titleOf(grab(ctx.requestText, /体验内容：「(.+?)」\n/), '今天');
    // 主题是用户点开始之前刚填的
    if (isCrisisInput(theme)) return JSON.stringify({ title: '请先看这段话', summary: '', beats: [...CRISIS.map(line => think(line, 'calm', 3)), fin('')] });
    if (afterCrisis(ctx)) return JSON.stringify({ ...simQuietDay(theme), buff: undefined });
    if (HARD_THEME.test(theme) || isSolemn(theme)) return JSON.stringify(simQuietDay(theme));
    const script = SIM_THEMES.find(([match]) => match.test(theme))?.[1] ?? (/^(?:平凡|普通)的[^，。]{1,3}$/.test(theme) ? rotate(ctx, SIM_DAILY) : simQuietDay(theme));
    return JSON.stringify(script);
}

// ─── 梦境 ───

/**
 * 碎片的简写，一行一片：「!海」大字，「.」「..」「...」留白（点越多越长），「*别走*4」重复，「>你在吗/——」对话，
 * 「[灯灭了]」舞台提示，「-钥匙/名字」清单，「%内景/她：」剧本，「@某个星期天|…」日记，「^没有收件人|…」消息，「~…」画面，「?…」轻声；其余是字幕。
 */
function dreamFragment(row: string, index: number, tint: string): object {
    const body = row.slice(1);
    if (/^\.+$/.test(row)) return { kind: 'silence', pace: row.length };
    if (row.startsWith('[')) return { kind: 'stage', text: row.slice(1, -1), emphasis: 'fade' };
    const dated = () => { const [date, ...rest] = body.split('|'); return { date, text: rest.join('|') }; };
    switch (row[0]) {
        case '!': return { kind: 'word', text: body, emphasis: 'loud', align: 'center', pace: 2 };
        case '*': { const [text, count] = body.split('*'); return { kind: 'repeat', text, count: Number(count) }; }
        case '>': return { kind: 'dialogue', lines: body.split('/') };
        case '-': return { kind: 'list', lines: body.split('/') };
        case '%': return { kind: 'screenplay', lines: body.split('/') };
        case '@': return { kind: 'diary', ...dated() };
        case '^': return { kind: 'message', ...dated() };
        case '~': return { kind: 'image', caption: body, tint };
        case '?': return { kind: 'line', text: body, emphasis: 'whisper', align: index % 2 ? 'right' : 'left' };
        default: return { kind: 'line', text: row, emphasis: 'normal', align: (['left', 'center', 'right'] as const)[index % 3] };
    }
}

interface Dream { title: string; afterglow: string; buff: [name: string, label: string, emoji: string, color: string, intensity: number, description: string]; rows: string }
const DREAMS: Record<string, Dream> = {
    sweet: { title: '糖罐里的星期天', afterglow: '舌尖上有一点甜，说不清是什么。', buff: ['sugar_haze', '软绵绵的', '🍮', '#f2b8c6', 1, '醒来心情莫名很好，说话会不自觉放软。'], rows: `!甜
?有人把星期天折好，放进糖罐
.
布丁在说梦话
~一只用奶油走路的猫
>你闻到了吗/闻到了/是下午四点
..
[云从烤箱里探出头，说还要五分钟]
*再睡一会儿*3
外婆的围裙口袋里，住着一整个夏天
-今天的配料：/半勺阳光/两声笑/一只打瞌睡的钟
.
^寄给糖罐|盖子不用拧太紧，我晚上还要回来
窗帘是棉花糖做的，风一吹就短一截
?不要叫醒面团
..
%内景 · 会发光的厨房 — 永远是下午/勺子：轮到谁了？/杯子（打着哈欠）：轮到甜了。
@星期天，或者星期天|咬了一口月亮，是牛奶味的，明天要缝回去
!嗯
布丁 棉花 四点钟 外婆的 软 没盖好 猫／猫
...` },
    nightmare: { title: '走廊比我先跑', afterglow: '手心有一点汗，像刚松开什么。', buff: ['cold_edge', '心有余悸', '🕯️', '#6b5b73', 2, '醒来有点不安，会比平时更想确认身边的人还在。'], rows: `走廊在变长
?门牌上写的都是我的名字，每一个都少一笔
.
!跑
*不要回头*4
[灯一盏一盏地，把自己吹灭]
>谁在后面/是你的脚步声/它比你先到
..
~一把椅子背对着所有人坐下
我喊了，声音掉在地上，弹了两下
-丢失的：/鞋/左边/那句话的后半句
.
%内景 · 没有尽头的楼 — 停电/电梯：请问去几楼。/楼层：不去。
?墙在呼吸，很轻，怕被听见
@没有日期|今天也没有被抓到。今天也没有被找到
..
钥匙长出了牙齿
^发送失败|如果你看到我，别叫我，叫了我就要停下来
!门
楼梯／楼梯／左边 冷的把手 少一笔 嘘 椅子
...` },
    flower: { title: '雨替花开了门', afterglow: '指尖有一点湿润的凉意。', buff: ['petal_calm', '被雨洗过', '🌸', '#d9a5b3', 1, '醒来觉得心里被清洗过，温和、有耐心。'], rows: `!雨
花在排队，等着被淋湿
.
?有一朵开错了季节，大家都装作没看见
~一把长满青苔的琴，自己弹自己
>冷吗/不冷/我在发芽
..
[花瓣落下来，落到一半，改了主意]
我把一颗扣子种下去了，过几天来看
*慢慢来*3
-今天开的：/迟到的那朵/没说出口的那朵/昨天
.
泥土记得每一只脚的温度
%外景 · 雨里的花园 — 清晨/雨：我来得太重了吗。/叶子（低头）：刚刚好。
^寄给根|上面很好，风不大，不用担心
..
?袖口里掉出一整个春天，我把它扶起来
@谷雨前后|和一棵树并排站了很久，谁也没有先走
!开
青苔 琴 第三排 没关系 雨 雨的背面 扣子发芽了
...` },
    flying: { title: '忘记落地的人', afterglow: '脚踩到地板时，觉得地板有点硬。', buff: ['weightless', '轻飘飘', '🕊️', '#a9c8e8', 1, '醒来觉得身体很轻，容易冒出天马行空的主意。'], rows: `地面松开了手
?不是我飞起来，是重量去散步了
.
!高
~一群书倒着翅膀，往南边去
屋顶一片一片，像没寄出的信封
>你下来吗/等我把风读完/好
..
*再高一点*3
[云让出一条路，路上有鞋印]
我和一只风筝交换了线
-随身物品：/半口气/一颗纽扣/没有了
.
%外景 · 天空的二楼 — 傍晚/鸟：你有票吗。/我：我有很多个下午。
?影子还留在草地上，它不肯来
@高度不详|城市很小，小到可以放进口袋，但是我没有口袋
..
^写给重力|今天不回家吃饭
风里有人叫我的小名，叫得很准
!飘
纽扣 二楼 倒着的书 高 鞋印 线呢 线呢
...` },
    falling: { title: '电梯没有底', afterglow: '醒来时，被子踢掉了一半。', buff: ['unsteady', '有点踩空', '🍂', '#8c7b6b', 2, '醒来隐约觉得不踏实，想抓住一点确定的东西。'], rows: `从第几层开始的，忘了
!落
?经过一扇窗，里面的人在吃晚饭
.
*还没到*4
~一只杯子和水分开下坠，互相看着
>底下有什么/有声音/什么声音/我们的
..
[地面往下退了一步，很有礼貌]
名片、羽毛、上星期三，都比我慢
-手里抓住的：/绳子的影子/一声「喂」
.
%外景 · 没有底的井 — 任何时候/井：你落得很好。/我：谢谢，第一次。
?头发先学会了飞
@第九秒|口袋里的钥匙先飘起来了，和我打了个招呼
..
^发给楼下|麻烦把地板收一收
又经过那扇窗，他们在洗碗了
!空
羽毛 星期三 喂 喂 洗碗声 还没到 软的
...` },
    starry: { title: '借来的银河', afterglow: '醒来觉得房间比平时大了一点。', buff: ['starlit', '安静的辽阔', '✨', '#7c86c9', 1, '醒来心里很安静，像刚从很远的地方回来，愿意听别人慢慢说话。'], rows: `有人把灯一颗一颗钉在黑布上
!远
?锤子的声音，要走八年才到
.
~一条鲸鱼驮着没有名字的星座
我把月亮放进口袋，口袋漏光
>你一个人吗/这里每个都是一个人/那就不算
..
[银河翻了个身，掉下来几粒]
*亮着呢*3
-今晚的星：/迟到的/已经不在了的/假装是飞机的
.
梯子搭好了，上面那一头没有人扶
^寄往很远|等你收到的时候，我大概已经学会等了
?冷，但是是干净的冷
%外景 · 天文台的屋顶 — 夜/望远镜：你看我做什么。/我：你先看我的。
..
@光年之后的某天|数到第七颗，第七颗也在数我
!静
锤子 漏光 八年 鲸 口袋 第七颗 嗯 亮
...` },
    ocean: { title: '水面下的邮局', afterglow: '耳朵里有一点海的声音，过一会儿就没了。', buff: ['tidal', '潮水退去', '🌊', '#5f93a8', 1, '醒来有一种被海水托过的平静，情绪来得慢，也深一点。'], rows: `!海
?信都泡软了，字游走了一半
.
邮差是一只很老的海龟，戴着我的帽子
~一座沉下去的钟楼，整点时冒出一串泡泡
>你会游泳吗/不会/那你怎么还在说话
..
*往下*4
[鲸从楼上经过，地板轻轻响]
父亲的雨鞋里，住着一小片涨潮
-待寄：/一只贝壳的耳语/对不起（两份）/盐
.
%内景 · 海底邮局 — 看不出时间/柜台：寄到哪里。/我：寄到还没湿的地方。
?光到这里就累了，坐下来
@满潮|今天也没有人来取那封信，信自己长出了鳍
..
^漂流中|水很好，勿念
我呼出一口气，它变成一扇圆的窗
!深
雨鞋 盐 整点 整点 鳍 帽子还我 蓝的背面
...` },
    childhood: { title: '下午还没有收摊', afterglow: '好像听见有人在楼下喊吃饭。', buff: ['old_summer', '旧夏天', '🎐', '#d8b46a', 1, '醒来有点怀旧，会忽然提起小时候的事。'], rows: `蝉把下午锯成两半
?左边那半归我
.
~一辆没有人骑的小车，自己绕着院子转
!热
桌子比我高，西瓜比桌子高
>回来吃饭/再玩一会儿/天都黑了/没有，是我闭着眼
..
[竹椅自己摇起来，像有人刚起身]
*等等我*3
-口袋里的：/玻璃珠/半截粉笔/一只不肯出来的蚂蚱
.
外公的收音机在讲一场早就下完的雨
%外景 · 旧院子 — 夏/井：你长高了。/我：是你变浅了。
?糖纸对着太阳，全世界都是橘子色的
..
@暑假的第一百天|作业还没写，作业也没有找我
^写给那辆小车|链条掉了就等我，我很快就长大回来
我跑回去关门，门只到我的膝盖
!夏
西瓜 粉笔 再玩一会儿 蝉 橘子色 收音机 沙沙
...` },
    anxiety: { title: '考场在七楼的海里', afterglow: '醒来先摸了一下手机，它在。', buff: ['on_edge', '绷着一根弦', '⏰', '#c98b6b', 2, '醒来总觉得忘了什么，会多确认一两遍，需要一点安抚。'], rows: `准考证上贴着别人的脸
!迟到
?钟只有秒针，它也很急
.
*还有五分钟*4
~一列火车载着我的行李箱开走了，行李箱在挥手
卷子上只有一道题：你带了什么
>几号考场/昨天的那个/昨天考完了/我知道
..
[铃响了。铃又响了。铃忘了自己响过]
-没带的：/笔/鞋/理由
.
%内景 · 七楼会议室 — 开会中/主持人（没有回头）：就差你了。/椅子：他不是坐在这儿吗。
手机在水里，消息冒着泡：到了吗到了吗
?我把答案写在手心，手心出汗，答案游走了
..
@考前一天，第三次|又背了一遍自己的名字，还是不太熟
^发送中|我在路上了（路说它不认识我）
!快
秒针 七楼 鞋 行李箱／挥手 到了吗 汗 第一题
...` },
    forgotten: { title: '名字说到一半', afterglow: '有个词在嘴边，喝了口水，就没有了。', buff: ['half_word', '想不起来的事', '🌫️', '#9aa0a8', 1, '醒来若有所失，会发一会儿呆，对细小的提醒格外敏感。'], rows: `那个人叫
...
?三个字，中间那个是暖的
~一张合照，所有人都转过身去了
我记得杯子，记得杯子上的缺口，不记得手
>你是/我是/对，你是
.
*好像*4
[橡皮从左边走过来，很温柔]
!谁
门牌还在，房子去办别的事了
-还记得的：/楼梯有十一级/第七级会响/后面是
..
%内景 · 某个房间 — 某时/她：你忘了关/我：忘了关什么。/（灯灭）
@　月　日|今天见到了，很高兴，聊了很久关于
?信封是空的，但是有人舔过封口
.
^收件人：|有件事一直想告诉你，就是那个，那个
我把它写在雾上，雾很客气，收走了
!啊
十一级 暖的 缺口 叫什么 叫 杯子 十
...` },
    prophetic: { title: '钥匙先认出了我', afterglow: '出门时，觉得门把手的温度很熟悉。', buff: ['deja_vu', '似曾相识', '🗝️', '#8f7fb0', 2, '醒来总觉得今天会发生点什么，说话比平时更神秘、更笃定。'], rows: `!门
?又是这一扇
.
钥匙先认出了我，点了点头
~镜子里的人比我晚一步眨眼
>你来过/还没有/那你怎么知道灯在左边
..
[一只白色的鸟，从明天飞回来喝水]
*第三次*3
桌上的茶还热着，杯底压着我的字迹：别坐这张椅子
-会出现的：/蓝色的伞/一句「原来是你」/停电两分钟
.
%内景 · 早就到过的房间 — 即将/钟：准备好了吗。/影子：他一直在准备。
?我坐下了，椅子叹了一口气
@后天|昨天的事，明天会再解释一遍
..
^来自未来|带伞。不用问为什么
走廊尽头有人回头，脸还没有画完
!来了
蓝的 左边的灯 第三次 钥匙 伞 伞 椅子 还没
...` },
    lucid: { title: '把天空往左挪一点', afterglow: '醒来试着用眼神关灯，没有成功。', buff: ['editor_mode', '跃跃欲试', '🪄', '#7fc4b8', 1, '醒来觉得什么都可以试试看，爱开玩笑，也爱提奇怪的建议。'], rows: `啊，这是梦
?小声点，别让梦听见
!改
我把天空往左挪了一点，露出后面的木头架子
.
~一轮被画得太圆的太阳，正在被擦掉重画
>这里谁负责/你/那我要一片海/海：来了来了
..
[观众席亮灯，全是我，有的在鼓掌，有的在打瞌睡]
*重来一遍*3
-待修改：/草太绿/台词太多/那只狗应该会说话
.
狗：我一直会，你没问
%外景 · 半成品的城市 — 时间可调/路灯：这样照可以吗。/我：再忧伤一点。
?捏了自己一下，手感像面包
..
@第几层来着|在梦里写日记，字自己改了错别字
^发给醒着的我|别设闹钟，这里正要精彩
我数一二三，三没有来
!停
左边一点 面包 架子 狗说 重来 三呢 三
...` },
};

function dream(ctx: DemoCtx): string {
    const forced = grab(ctx.requestText, /archetype 字段必须为 "(\w+)"/);
    if (forced === 'deepsleep') return JSON.stringify({
        archetype: forced, title: '无梦', afterglow: `${DEMO_MARK}睡得很沉，什么也没梦到。`, fragments: [],
        buff: { name: 'well_rested', label: '睡饱了', emoji: '🌙', color: '#8a93a8', intensity: 1, description: '难得睡了一个整觉，醒来神清气爽，说话不急不慢。' },
    });
    // 聊天里刚出现过求助引导：不做坠落、噩梦这类梦，也不改角色的情绪
    const calm = afterCrisis(ctx);
    const archetype = calm ? 'flower' : DREAMS[forced] ? forced : rotate(ctx, Object.keys(DREAMS));
    const { title, afterglow, buff: [name, label, emoji, color, intensity, description], rows } = DREAMS[archetype];
    return JSON.stringify({ archetype, title, afterglow: DEMO_MARK + afterglow, ...(calm ? {} : { buff: { name, label, emoji, color, intensity, description } }), fragments: rows.split('\n').map((row, i) => dreamFragment(row, i, color)) });
}

// ─── 日程小剧场 ───

/** 按这一段日程在做的事挑一场，{n} 是角色名。都是第三人称，角色不知道有人在看。 */
const THEATERS: Array<[activity: RegExp, script: string]> = [
    [/睡|床上|休息|午觉/, `[🌙] 窗帘没有拉严，一条窄窄的光从街上斜进来，落在被角上。
[😴] {n}侧躺着，呼吸很慢，一只脚伸在被子外面，大概是嫌热。
[🧸] 枕头已经滑到了床沿，全靠一只手肘压着，才没有掉下去。
[🌬️] 风把窗框轻轻推了一下，发出半声响。
[😪] {n}皱了皱眉，翻身，把整条被子卷走，像在护着什么宝贝。
[💬] 「……不卖。」声音含糊，但是语气很坚决。
[🤨] 过了几秒，又补了一句：「三块五也不卖。」
[📱] 床头的手机亮了一下，是天气提醒，光照在天花板上，很快又暗下去。
[🫣] {n}眯起一只眼，伸手去够，摸到了水杯，摸到了书，最后摸到了自己的眼镜。
[😑] 对着眼镜看了两秒，认真地在镜片上划了一下，没有解锁成功。
[🫠] 把眼镜端端正正放回去，拍了拍它，像是跟它说辛苦了。
[🦶] 伸在外面的那只脚慢慢缩回来，隔了一会儿，又悄悄伸了出去。
[🌌] 街上最后一辆车开过去，光在墙上走了一圈，屋里重新安静下来。
[😌] {n}的手还搭在床沿，手指松开，像终于谈成了那笔生意。`],
    [/起床|早餐|早饭|洗漱|吐司/, `[⏰] 闹钟响到第三遍，被子里伸出一只手，准确地拍在了旁边的台灯上。
[😵‍💫] 灯亮了，{n}被晃得整张脸皱起来，坐在床边发了一会儿呆，头发朝三个方向各走各的。
[🚿] 水龙头哗哗响，牙膏挤多了，沾在手背上，顺手抹在了镜子边缘。
[🪞] 含着牙刷看镜子，忽然鼓起腮帮子，左一下，右一下，像在给自己做检查。
[🍞] 两片吐司按进机器里，{n}蹲下来，视线和它平齐，盯着里面一点一点变红。
[🎵] 嘴里哼起一段旋律，哼到一半忘了词，干脆换成「面包面包面包」继续往下唱。
[💥] 「叮！」吐司弹起来，{n}跟着弹了一下，手扶住桌沿才站稳。
[😳] 回头看了一眼空荡荡的屋子，清清嗓子，若无其事地去拿盘子。
[🧈] 黄油切得太厚，放在面包中间，像一块小小的砖。看了看，没有减。
[🪴] 端着盘子走到窗边，先给薄荷倒了点水，再咬第一口，咔嚓一声，碎屑掉进花盆里。
[🤫] 低头看看花盆，压低声音说：「分你一点，别声张。」
[☀️] 楼下有人推着车经过，铃响了两声，阳光刚好爬到窗台第二格。
[😌] 吃完最后一口，舔了舔手指上的黄油，整个人终于像是真的醒了。`],
    [/书桌|整理|收拾|工作|打扫|写|学习/, `[🗂️] 桌面上堆着三摞东西，{n}挽起袖子，深吸一口气，把最高的那摞搬到了地上。
[✏️] 笔筒倒出来，一支一支在废纸上划，没墨的放左边，有墨的放右边。左边越来越多。
[🤔] 划到第七支，停下来，在纸上画了一只歪着头的小猫，又给它添了一顶帽子。
[📎] 猫的旁边写上「监工」，端端正正贴在台灯底座上。
[🧾] 从本子里抖出一张旧便签，上面只有三个字：「别忘了」。
[😦] {n}捏着便签，慢慢坐下来，眉头一点一点拧紧。
[💬] 「别忘了……什么？」
[🔍] 翻到背面，空的。对着灯照了照，还是空的。凑近闻了闻，有一点橘子味。
[🍊] 忽然站起来，拉开最下面那个抽屉，伸手往最里面摸。
[😱] 摸出半只已经硬得像石头的橘子，敲在桌上，发出「咚」的一声。
[🙏] 双手捧着它走到垃圾桶边，很有礼貌地低了一下头，才松手。
[🗑️] 回到桌前，把那张便签也揉成一团，想了想，又展开、抚平，夹回本子里。
[🪟] 风吹进来，废纸轻轻翻动，贴在灯座上的那只猫晃了晃帽子。
[😌] 地上的那摞东西，被 ta 用脚尖悄悄往桌子底下推了推。整理完毕。`],
    [/书店|逛|买|超市|市集|出门/, `[🔔] 推开门，铃铛响了一声，纸张和旧木头的味道一起涌上来。
[🚶] {n}没有看导购牌，熟门熟路地往最里面走，路过新书台时，脚步慢了半拍，又接着走。
[📚] 在最底下一层前面蹲下，手指沿着书脊一本一本滑过去，像在数琴键。
[🧐] 抽出一本，先不翻内容，凑近看扉页，那里有一行褪了色的钢笔字。
[💬] 「赠……后面这个字，是『林』还是『树』？」声音很小，问的是书。
[🦵] 换了个姿势，腿已经麻了，扶着书架站起来，又龇牙咧嘴地蹲了回去。
[🐈] 店里的猫从过道那头走过来，在旁边坐下，尾巴盖住了书的一角。
[🤝] {n}试着把书抽出来，猫不动；再抽一点，猫看了 ta 一眼。
[😶] 于是一人一猫就这样僵着，谁也没有让步，旁边的灯嗡嗡地响。
[🎁] 口袋里摸出一根绑头发的皮筋，放在地上，轻轻往外推了推。
[🐾] 猫考虑了三秒，叼起皮筋走了，尾巴翘得很高。
[😏] {n}迅速把书抱进怀里，左右看看，一副刚做成大事的样子。
[🧾] 走到柜台结账，老板看看书，又看看远处的猫：「你又拿东西贿赂它。」
[😅] ta 低头翻钱包，假装没有听见，耳朵却红了一圈。`],
    [/曲奇|做饭|烘焙|厨|晚饭|午饭|煮/, `[🥣] 面粉倒进盆里，扬起一小片白雾，{n}往后躲，还是有一点落在了鼻尖上。
[📖] 手机靠着糖罐立着，屏幕上写着「适量」。{n}盯着那两个字看了很久。
[🤨] 「适量是多少，你倒是说清楚。」
[🧂] 舀起一勺糖，抖掉一点，又加回去一点，最后闭着眼整勺倒了进去。
[👐] 面团粘在手上，甩不掉，越甩越多，只好举着两只手站在厨房中央，像刚做完手术的医生。
[📞] 偏偏这时候手机响了。用手肘去碰，没碰到；低头用鼻尖点了一下，接通了。
[😬] 「喂？……没有，不忙。」一边说，一边看着糖罐慢慢往桌边滑。
[🦶] 伸出一只脚，稳稳抵住了下面的柜门，糖罐在边缘停住了。
[🫢] 挂断以后，维持那个姿势站了好一会儿，才意识到自己一直没有呼吸。
[🔥] 烤盘推进去，灯亮起来，{n}搬了张小凳子坐在烤箱前面，抱着膝盖看。
[🍪] 面团一点一点摊开，有两块靠得太近，粘在了一起。
[🥹] 「算了，你们俩就这样吧。」语气像在主持一场婚礼。
[✨] 门打开，热气扑上来，焦了一圈，但是香得很理直气壮。
[😋] 先掰了那块连在一起的，一半塞进嘴里，烫得原地转了一圈，另一半好好地留在盘子里。`],
    [/散步|跑步|走路|运动|河边|公园/, `[🌇] 路灯刚亮，还没有全亮，光是浅浅的橘色，铺在河边的石板上。
[👟] {n}把手插在口袋里，踩着砖缝走，一步一块，很讲究地避开了所有的线。
[🎧] 耳机只戴了一边，另一边垂在领口，跟着脚步一晃一晃。
[🌬️] 走到桥上，风一下子大起来，头发全吹到脸上，ta 干脆闭着眼走了三步。
[😲] 睁开眼，前面多了一只大白鹅，站在路中间，脖子伸得笔直。
[🪿] 鹅不动。{n}往左挪了一步，鹅也往左挪了一步。
[💬] 「这么宽的路。」ta 压低声音，像在谈判，「一人一半。」
[😨] 鹅张开翅膀，{n}转身就走，走着走着变成了小跑。
[🏃] 跑出去二十几米，回头看，鹅早就下河了，正慢悠悠地顺水漂。
[🙄] ta 停下来，弯腰系了系根本没有松的鞋带，好像刚才只是在热身。
[🌉] 桥那头有人在拉琴，拉错了一个音，停了停，从头再来。
[🪙] {n}听到那个音终于拉对了，才把口袋里的硬币轻轻放进琴盒。
[🌙] 折回来的时候，河面上的灯碎成很多片，又慢慢拼回去。
[😌] 走过刚才那个地方，ta 朝水面点了点头，算是打了招呼，也算是认输。`],
    [/电影|看剧|追剧|窝着|听歌|音乐|游戏/, `[🛋️] 沙发上堆着毯子，{n}把自己裹进去，只露出一张脸和一只拿遥控器的手。
[📺] 片单往下翻，再往下翻，翻到底，又从头翻了一遍。
[😮‍💨] 「二十分钟了。」对着屏幕报时，语气像在汇报别人的问题。
[🎬] 最后选了那部已经看过三遍的，片头音乐一响，肩膀就松了下来。
[🍿] 爆米花放在肚子上，随着呼吸一起一伏，偶尔滚下去一颗。
[🗣️] 台词还没有出来，ta 已经先说了，语气、停顿，连叹气都一样。
[🎭] 说到两个人吵架的那段，往左偏头是一个人，往右偏头是另一个人，吵得有来有回。
[🫢] 吵到最激动的地方，手一挥，爆米花飞了出去，下了一场很小的雪。
[😶] {n}僵在那里，屏幕上的主角也正好沉默，屋子里只剩下钟走的声音。
[🧹] 一颗一颗捡起来，捡到第五颗，看了看，吹了吹，吃掉了。
[🌃] 窗外有人关了车门，说笑着走远，ta 抬头看了一眼，把毯子又拉高了一点。
[😪] 演到一半，眼皮开始打架，还在小声提醒：「别上那辆车……」
[💤] 主角上了那辆车。{n}已经歪在靠垫上，嘴角沾着一点糖粒，睡得很沉。`],
];
/** 静坐、发呆、回想这类没有具体动作的时段，以及认不出的安排。 */
const QUIET_THEATERS = [
    `[☁️] {n}坐在窗边，手里的杯子早就不冒热气了，还是用两只手捧着。
[🪟] 玻璃上有一个淡淡的手印，不知道是哪天留下的，ta 把自己的手掌贴上去比了比。
[🤏] 小了一点。又比了一次，还是小了一点。
[🤨] 盯着自己的手看，左手，右手，伸直，并拢，好像今天才第一次见到它们。
[💭] 一句很久以前的话忽然冒出来，没头没尾的，只剩下后半截。
[💬] 「……那你下次记得敲门。」ta 轻轻学了一遍那个语气，学得不太像。
[😌] 又学了一遍，这次像了，自己先笑了一下。
[🍃] 风把桌上的纸吹起来一个角，ta 伸手按住，发现上面写着半行字，再也想不起后面要写什么。
[✍️] 拿起笔，在后面画了一条线，线绕了一圈，变成一条在睡觉的鱼。
[🐟] 想了想，给鱼添了一盏床头灯。
[🔔] 楼下有人按门铃，按错了，连声道歉，脚步声又远了。
[🫖] {n}这才低头喝了一口，凉的，愣了愣，还是慢慢喝完了。
[🌤️] 云挪开了一点，光落在那条鱼上，刚好照着它的灯。
[😶‍🌫️] ta 把那张纸折好，放进抽屉，没有写日期。`,
    `[🕰️] 屋里很静，静得能听见钟在走，也能听见它偶尔犹豫一下。
[🪑] {n}坐在椅子上，椅子后腿离地，前后晃着，幅度很小，像坐在一条船上。
[😮] 晃得过了一点，整个人往后一仰，手在空中抓了两下，抓住了窗帘。
[😳] 窗帘撑住了。ta 保持着那个姿势，慢慢地、慢慢地把椅子放平。
[👀] 往门口看了一眼，没有人。于是把窗帘上的褶子一道一道抚好。
[💭] 心跳还没有平，脑子里却蹦出一个问题：鱼会不会也有晕船的时候。
[📱] 拿起手机想查，屏幕亮了，看见一张旧照片，就忘了要查什么。
[🖼️] 照片拍歪了，只有半个肩膀和一大片天。ta 把手机也歪过来，陪着它看。
[🙂] 看着看着，嘴角动了一下，不知道是想起了什么。
[🎶] 放下手机，用指节在桌面上敲节奏，两短一长，敲完还给自己敲了个结尾。
[🐦] 窗外有只鸟应了一声，也是两短一长。
[😲] {n}停住，屏住呼吸，又敲了一遍。
[🌿] 鸟没有再理 ta，拍拍翅膀飞走了，树枝晃了好一会儿。
[😌] ta 对着空树枝点点头，像刚结束一场很体面的谈话。`,
];
function theater(ctx: DemoCtx): string {
    const [, name, activity] = ctx.requestText.match(/正在悄悄窥视「(.+?)」此刻的生活片段[\s\S]*?正在「(.+?)」/) ?? ['', 'TA', ''];
    const script = THEATERS.find(([match]) => match.test(activity))?.[1] ?? rotate(ctx, QUIET_THEATERS);
    return fill(script, { n: name });
}

// ─── 时光契约 ───

const KIN = '(?:爸|妈|父亲|母亲|爷爷|奶奶|外公|外婆|姥姥|姥爷|哥哥|姐姐|弟弟|妹妹|叔叔|伯伯|姑姑|姨|舅舅|老公|老婆|丈夫|妻子|爱人|猫|狗)';
const LEFT = new RegExp(`${KIN}[^，。、]{0,2}(?:死了|没了|走了|不在了)(?:[，。、\\s]|$|那|的|以后|之后|[一二三四五六七八九十百\\d]+(?:天|周|个?月|周?年))`);
const EVERYDAY = /吃|买|玩|逛|上班|出门|回来|公里|旅行/;
/**
 * 忌日、丧事和重病、分离这类条目，只给克制的句子，不恭喜、不说笑。只认明确的说法：
 * 「走了」「没了」要前面是亲人或家里的猫狗、后面没有日常动作，「他先走了，我去吃火锅」「牛奶没了」按平常话接。
 */
const isSolemn = (text: string): boolean => /忌日|祭日|忌辰|祭奠|祭拜|祭祖|去世|过世|過世|离世|離世|逝世|病逝|病故|身亡|死亡|死讯|猝死|遇难|遗体|遗像|遗物|葬礼|葬禮|下葬|安葬|火葬|丧事|喪事|丧礼|奔丧|悼念|哀悼|追悼|头七|扫墓|掃墓|上坟|墓地|墓碑|缅怀|追思|车祸|病危|癌|流产|分手|离婚/.test(text)
    || (LEFT.test(text) && !EVERYDAY.test(text))
    || /\b(?:passed away|funeral|memorial service|death of|cancer)\b|\b(?:mom|mum|dad|mother|father|grand(?:ma|pa|mother|father)|brother|sister|husband|wife|son|daughter|friend|cat|dog)\b.{0,8}\bdied\b/i.test(text);
/** 台词里引用标题：演示标记只给用户看来源，不念出来。 */
const titleOf = (title: string, fallback: string) => unmarked(title).replace(/<\/?[a-z]+>|[<>]/gi, '').trim() || fallback;

/** 同一个用途对应三种请求：拆开的时光胶囊、习惯打卡、普通约定。提示词在 apps/ScheduleApp.tsx。见证会存进履约册和私聊，只说请求里有的事。 */
function pactWitness(ctx: DemoCtx): DemoReply {
    const text = ctx.lastUser;
    const typed = (content: string): DemoReply => ({ content, typing: true });
    const name = grab(text, /(?:完成了约定|拆开的时光胶囊)「(.+?)」(?:回信。封存正文：|。)/);
    const note = text.includes('。封存正文：') ? text.slice(text.indexOf('。封存正文：') + 6).replace(/仅输出一句话，使用用户常用语言。$/, '') : '';
    // 标题和胶囊是以前写下的，不算这次说的话，所以照常回信；只是写过这类念头时，这一句说得郑重，并把求助的方向带上
    if (mentionsSelfHarm(`${name}\n${note}`)) return typed(note
        ? '信我一字一句看完了，写下它的时候一定很难；要是现在还有这样的念头，先别一个人待着，去找身边信得过的人，或者当地的心理援助热线说一说。'
        : '这一条我收在册子里了；要是现在还觉得难，先别一个人待着，去找身边信得过的人，或者当地的心理援助热线说一说。');
    const title = titleOf(name, '这件事');
    if (isSolemn(`${name}\n${note}`)) return typed(rotate(ctx, [
        `「${title}」这件事，我陪你记着，今天不说别的，先好好歇一会儿。`,
        `「${title}」我收在册子里了，想说话的时候我在，不想说也没关系。`,
        `关于「${title}」，有些话不必急着说，我就在这儿。`,
    ]));
    if (note) {
        const line = excerpt(note, 18) || title;
        return typed(rotate(ctx, [
            `「${line}」这句我读了两遍，字还是那些字，隔了这些日子再看，分量不太一样。`,
            '信拆开了，每个字都看完了，我想把它折好，放在拿得到的地方。',
            `封了这么久，一个字都没少；「${line}」，接下来的部分，我们接着写。`,
        ]));
    }
    const days = grab(text, /共打卡 (\d+) 次/);
    if (days) return typed(rotate(ctx, [
        `${days} 次，一格一格都在册子上，我数过了，一次都没有少算。`,
        `从第 1 次到第 ${days} 次都记着呢，今天这一格我来盖章。`,
        `${days} 次，说长不长，可是每一次都算数。`,
    ]));
    return typed(rotate(ctx, [
        `「${title}」这一条可以划掉了，我来盖章。`,
        `说到做到，「${title}」我替你收好了，以后不想动的时候拿出来给你看。`,
        `「${title}」完成了，我准备了一长串夸奖，想来想去还是这三个字最合适：辛苦啦。`,
    ]));
}

/** 留言会和纪念日一起存着，按还有几天、就是今天、已经过去分开写；不写那天发生过什么，也不替用户说高兴还是难过。 */
function anniversaryThought(ctx: DemoCtx): DemoReply {
    const [, name, label] = ctx.lastUser.match(/纪念日「([\s\S]+?)」，([^，。\n]*)。请以你的口吻/) ?? ['', '', ''];
    const title = titleOf(mentionsSelfHarm(name) ? '' : name, '这一天');
    const when = label === '日期无效' ? '' : label;
    const lines = isSolemn(title) || mentionsSelfHarm(name) ? [
        `「${title}」${when}，我记得，不用多说，我陪着你。`,
        `关于「${title}」，有些话不必急着说，我就在这儿。`,
        `「${title}」这一天，我会放轻声音，和你一起记着。`,
    ] : /还有/.test(when) ? [
        `${when}，「${title}」那一页我已经折好了角，等着翻过去。`,
        `离「${title}」还有一段路，等着的这几天也算在里面。`,
        `「${title}」我在日历上圈了两遍，怕一遍不够显眼。`,
    ] : /今天/.test(when) ? [
        `今天是「${title}」，我一早就把它写在了手心上。`,
        `「${title}」就是今天，不用准备什么，你在就好。`,
        `「${title}」到了，今天我想过得慢一点。`,
    ] : [
        `「${title}」${when}，我一直记着。`,
        `「${title}」${when}，这一页我折了角，没有翻过去。`,
        `「${title}」${when}，每多一天，我就多记一天。`,
    ];
    return { content: rotate(ctx, lines), typing: true };
}

export const social: DemoGroup = {
    replies: {
        生成当日日程: schedule,
        群聊导演回复: groupDirector,
        群聊角色发言: groupDraft,
        群聊编排: groupOrchestration,
        群聊点名补话: groupCallback,
        群话题归档总结: groupTopic,
        生成群友: groupNpcCast,
        群聊小游戏: groupGame,
        生成通话记录: phoneList('calls', CALLS),
        生成购物订单: phoneList('orders', ORDERS),
        生成外卖记录: phoneList('deliveries', DELIVERIES),
        生成朋友圈动态: phoneList('moments', MOMENTS),
        扫描通讯录联系人: contacts,
        '生成自定义应用·*': customApp,
        生成TA的AI会话: aiSessions,
        酒馆角色卡开场: tavernOpening,
        TA的AI助手回复: aiReply,
        TA的AI会话续写: aiContinue,
        AI会话摘要: aiRecap,
        跨角色私聊互动: realChat,
        联系人私聊回复: npcChat,
        关系记忆整理: relationMemory,
        生成人格模拟剧本: personaScript,
        梦境剧本生成: dream,
        小剧场生成: theater,
        待办完成反馈: pactWitness,
        纪念日感想生成: anniversaryThought,
    },
    pending: [],
    skipped: {
        群聊小游戏猜图: '只认独立识图 API，没配就不发',
        群聊工具续写: '要配置 MCP 工具',
        生成聊天记录: '界面上没有入口，查手机的聊天页只读归档',
        生成手机应用数据: '查手机认不出类型时的兜底名，现有入口都有自己的用途名',
        查手机AI生成: '函数的默认参数，现有调用都传了自己的用途名',
        进化意识流: '没有调用方',
    },
};
