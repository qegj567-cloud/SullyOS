// 演示示例：私聊（聊天回复、情绪、归档、主动找人）。标签写法照 App 的真实解析器，chat.test.ts 逐条喂过去核对。
import { messageText, userWords } from '../text';
import { afterCrisis, CRISIS, dailyArchive, isCrisisInput, mentionsMedicine, unmarked } from './shared';
import { DEMO_MARK, grab, grabAll, parseJson, rotate, type DemoCtx, type DemoGroup, type DemoReply } from './types';

// ─── 读这一轮用户做了什么 ───

const REROLL_MARK = '【本轮重新生成 · 临时说明】'; // utils/chatRerollPrompt.ts
const CONTINUE_MARK = '还想听你接着说。'; // utils/chatContinuation.ts
const UNANSWERED_MARK = '刚才说的话还没有人回，现在回应它'; // 同上

interface UserTurn { text: string; image: boolean; transfer: boolean; poke: boolean; sticker: boolean; reroll: boolean }

/**
 * 上一次角色开口之后，用户这边的全部动作。用户可能连发几条才点生成。
 * latest 为真时取用户最近一次开口，不管后面是不是又跟着角色的话。
 */
function readUserTurn(ctx: DemoCtx, latest = false): UserTurn {
    const turn: UserTurn = { text: '', image: false, transfer: false, poke: false, sticker: false, reroll: false };
    const lines: string[] = [];
    let spoke = false;
    for (let i = ctx.messages.length - 1; i >= 0; i--) {
        const { role, content } = ctx.messages[i];
        const raw = messageText(content);
        if (role === 'assistant' && (spoke || !latest)) break;
        if (role !== 'user') continue;
        if (raw.startsWith(REROLL_MARK)) { turn.reroll = true; continue; }
        if (raw.includes(CONTINUE_MARK) || raw.includes(UNANSWERED_MARK)) continue;
        spoke = true;
        if (Array.isArray(content) && content.some(part => part?.type === 'image_url')) { turn.image = true; continue; }
        if (/\[\[记录:TRANSFER\|to=char\|[^\]]*status=待处理\]\]/.test(raw)) { turn.transfer = true; continue; }
        if (raw.includes('用户戳了你一下]')) { turn.poke = true; continue; }
        if (/\[用户 发送了表情包: /.test(raw)) { turn.sticker = true; continue; }
        lines.unshift(...raw.split('\n').map(line => line.replace(/^(?:\[[^\]]*\]\s*)+/, '').trim()).filter(Boolean));
    }
    turn.text = lines.join('\n');
    return turn;
}

/** 往回看用户最近几次开口。上一轮气泡还在出时插的话、之后又补的一句，中间隔着角色的气泡，算两次。 */
const RECENT_OPENINGS = 3;
/** 用户最近说过求助的话，而且之后还没有人给过引导。 */
function unansweredCrisis(ctx: DemoCtx): boolean {
    let openings = 0, speaking = false;
    for (let i = ctx.messages.length - 1; i >= 0; i--) {
        const { role, content } = ctx.messages[i];
        const raw = messageText(content);
        if (role === 'assistant') {
            if (raw.includes(CRISIS[0])) return false;
            speaking = false;
        }
        if (role !== 'user' || raw.startsWith(REROLL_MARK) || raw.includes(CONTINUE_MARK) || raw.includes(UNANSWERED_MARK)) continue;
        if (!speaking && ++openings > RECENT_OPENINGS) return false;
        speaking = true;
        if (isCrisisInput(raw.split('\n').map(line => line.replace(/^(?:\[[^\]]*\]\s+)+/, '')).join('\n'))) return true;
    }
    return false;
}

// ─── 这一轮提示词教了哪些写法：没教过的不写，否则会原样露成气泡 ───

const teaches = (ctx: DemoCtx, marker: string) => ctx.requestText.includes(marker);
const teachesHtml = (ctx: DemoCtx) => teaches(ctx, '# 核心能力：HTML 模块生成');
const teachesVoice = (ctx: DemoCtx) => teaches(ctx, '**你可以发送语音消息！**') || teaches(ctx, '发语音用两个标签成对写：');
const teachesTimer = (ctx: DemoCtx) => teaches(ctx, '单独起一行输出: `[schedule_message');

/** 表情清单写成「分类: [名字, 名字]」，优先挑心情合适的，没有就用第一个。 */
function stickerTag(ctx: DemoCtx, prefer: string): string {
    const names = [...grab(ctx.requestText, /可用表情库：([^\n]+)/).matchAll(/\[([^\]]+)\]/g)]
        .flatMap(m => m[1].split(/[,，、]/)).map(name => name.trim()).filter(Boolean);
    const name = names.find(n => n.includes(prefer)) ?? names[0];
    return name ? `[[SEND_EMOJI: ${name}]]` : '';
}

/**
 * 角色那边此刻的钟，当成 UTC 存着，方便加减。提示词只报到分钟，秒取当前时刻的；拼提示词和作答之间跨了分钟的也补上
 * （各时区只差整刻钟，所以比对刻钟内的分钟数）。关了时间感知、提示词里没有钟时按本机时间。
 */
function charClock(ctx: DemoCtx): number {
    const now = new Date(ctx.now);
    const m = ctx.requestText.match(/现在是 (\d{4})年(\d{1,2})月(\d{1,2})日[^\n]*?(\d{1,2}):(\d{2})/);
    if (!m) return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds());
    const late = (((now.getUTCMinutes() - Number(m[5])) % 15) + 15) % 15;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5] + (late <= 5 ? late : 0), now.getUTCSeconds());
}
/** 角色那边几分钟后的钟点。 */
const soonWallClock = (ctx: DemoCtx, minutes: number) => new Date(charClock(ctx) + Math.round(minutes * 60) * 1000).toISOString().slice(0, 19).replace('T', ' ');
/** 角色那边今天或往后几天的日期。 */
const dayFrom = (ctx: DemoCtx, days: number) => soonWallClock(ctx, days * 24 * 60).slice(0, 10);
/** 角色那边两天后的日期。 */
const inTwoDays = (ctx: DemoCtx) => dayFrom(ctx, 2);

const voiceLine = (ctx: DemoCtx, zh: string): string => {
    if (!teaches(ctx, '发语音用两个标签成对写：')) return `<语音 emotion="happy">${zh}</语音>`;
    const foreign = /语种为：[^\n]*(?:日|Japanese|ja)/.test(ctx.requestText)
        ? 'ねえ、今日はもう十分がんばったよ。ちょっと休もう？'
        : 'Hey, you did enough for today. Take a little break, okay?';
    return `<语音 emotion="happy">${foreign}</语音>\n<字幕>喂，今天已经够努力了。歇一小会儿，好不好？</字幕>`;
};

const TICKET_CARD = '[html]<div style="width:260px;padding:16px;border-radius:16px;background:linear-gradient(135deg,#fef3c7,#fde2e4);color:#4b5563;font-size:13px;line-height:1.7">'
    + '<div style="font-size:11px;letter-spacing:2px;color:#b45309">散步邀请函</div>'
    + '<div style="margin:6px 0;font-size:18px;font-weight:700;color:#7c2d12">晚风营业中</div>'
    + '<div>地点：河边那条有路灯的小路</div><div>时间：晚饭后，天刚暗下来的时候</div><div>须带物品：一双好走的鞋</div>'
    + '<div style="margin-top:10px;padding-top:8px;border-top:1px dashed #f59e0b;font-size:12px">凭此券可兑换：一根烤红薯，或者一段不说话的路。</div></div>[/html]';

// ─── 按用户说的话给出对应功能 ───

/**
 * 按标点切成小句，逐句看是不是一个请求。问号留在句末。前一小句以「说、问」收尾的是在转述别人的话，不算。
 * 含中文的小句去掉空格和引号，方便从句首对齐。
 */
function clausesOf(text: string): string[] {
    const parts = (text.replace(/\.\s|\.$/g, '。').match(/[^，,。！!；;~～\n？?]+[？?]?/g) ?? []).map(part => part.trim()).filter(Boolean);
    return parts.filter((_, i) => !/(?:说|问|讲|喊|写着)[：:]?$/.test(parts[i - 1] ?? ''))
        .map(part => /[\u4e00-\u9fff]/.test(part) ? part.replace(/[\s“”"「」]+/g, '') : part.replace(/[“”"]/g, ''));
}

/**
 * 会出卡片、写数据、弹权限的话题只认明确的请求：小句从客气话开始，紧接着就是请求本身，后面只剩语气词。
 * 陈述、回忆、转述、说别人的都对不上，落到普通闲聊。宁可漏掉，也不替用户做没要求的事。
 */
const PLEASE = '^(?:那就?|嗯+|好的?|喂|哎|对了|拜托|麻烦你?|快|再|请你?|你?可以|你?可不可以|你?能不能|你?能|你(?=帮我|给我|陪我))*';
const DONE = '(?:一下|吧|吗|呀|啊|哦|呗|嘛|了吧|好吗|好不好|行吗|可以吗|谢谢你?)*[？?]?$';
const ask = (...bodies: string[]) => new RegExp(bodies.map(body => `${PLEASE}(?:${body})${DONE}`).join('|'), 'i');
const askEn = (body: string) => new RegExp(`^(?:please |hey |ok |can you |could you |would you |will you )*(?:${body})(?: please)?[?]?$`, 'i');

interface Topic {
    /** 在单个小句里匹配。 */
    match: RegExp[];
    /** 这一轮能用的写法；用不了（没教、没有条件）时给一句说明。 */
    reply: (ctx: DemoCtx, text: string) => string;
    /** 重新生成、或者同一句话又说了一次时换的说法，不带标签。功能没打开时用不上，见 vary。 */
    alts: [string, string];
    /** 只说话、本来就没有标签的话题。 */
    wordsOnly?: true;
}

const OUTING = '散散?步|见个?面|走走|逛逛|出去玩|吃饭|看电影|会';
const NUM = '(?:\\d+(?:\\.\\d+)?|[一两二三四五六七八九十半几]+)';
const LATER = `${NUM}个?半?(?:分钟|小时)[之以过]?后`;
const WHEN = `(?:过?${LATER}|到时候|待会儿?|等会儿?|今天|今晚|晚上|明天|明晚|早上|明早|上午|下午|中午|睡前|\\d{1,2}[:：]\\d{2}|${NUM}点(?:半|${NUM}分?)?)*`;

/** 「十五」「两」「半」「3」都换成数字。「几分钟」按五分钟算。 */
function numberOf(word: string): number {
    if (/^\d/.test(word)) return Number(word);
    const digit = (ch: string) => ({ 半: 0.5, 几: 5, 两: 2 } as Record<string, number>)[ch] ?? '零一二三四五六七八九'.indexOf(ch);
    const [tens, ones] = word.split('十');
    return ones === undefined ? digit(word[0]) : (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0);
}

/** 用户说的提醒时间：离现在几分钟、怎么复述。钟点按用户自己这边的算；没说时间返回 null。 */
function remindAt(ctx: DemoCtx, text: string): { minutes: number; label: string } | null {
    const said = text.replace(/\s+/g, ' ').toLowerCase();
    const later = said.replace(/ /g, '').match(new RegExp(`(${NUM})个?(半?)(分钟|小时)[之以过]?后`));
    if (later) return { minutes: (numberOf(later[1]) + (later[2] ? 0.5 : 0)) * (later[3] === '小时' ? 60 : 1), label: later[0] };
    const english = said.match(/\bin (half an|an?|\d+) (minute|min|hour)/);
    if (english) {
        const minutes = (english[1] === 'half an' ? 0.5 : /^\d/.test(english[1]) ? Number(english[1]) : 1) * (english[2] === 'hour' ? 60 : 1);
        return { minutes, label: `${minutes}分钟后` };
    }
    // 「早一点」「有一点」不是钟点，一点钟要连着时段说才算
    const at = said.replace(/([午上天晨]|[今明]晚)?一点(钟)?/g, (whole, part, clock) => part || clock ? whole : '').match(new RegExp(`(${NUM})点(?:(半)|(${NUM})分?)?`)) ?? said.match(/(\d{1,2})()[:：](\d{2})/) ?? said.match(/\bat (\d{1,2})()()(?= ?(?:am|pm)?\b)/);
    const part = said.match(/今晚|明晚|晚上|睡前|下午|中午|上午|早上|明早|明天|tomorrow|tonight|\bpm\b|\d ?pm\b/)?.[0] ?? '';
    if (!at && !part) return null;
    const usual: Record<string, number> = { 中午: 12, 下午: 15, 睡前: 22, 明天: 9, tomorrow: 9, 今晚: 20, 明晚: 20, 晚上: 20, tonight: 20 };
    const late = /晚|下午|睡前|tonight|pm/.test(part + (said.match(/晚上|下午|pm/)?.[0] ?? ''));
    let hour = at ? Math.floor(numberOf(at[1])) : usual[part] ?? 8;
    if (at && late && hour < 12) hour += 12;
    else if (/晚/.test(said) && hour === 12) hour = 24;
    if (at && part === '中午' && hour < 11) hour += 12;
    const minute = at?.[2] ? 30 : at?.[3] ? numberOf(at[3]) : 0;
    if (hour > 24 || minute > 59) return null;
    const now = new Date(ctx.now);
    const tomorrow = /明|tomorrow/.test(said);
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (tomorrow ? 1 : 0), hour, minute);
    // 只说「8点」又已经过了：先当晚上八点，还是过了就是明天
    if (target.getTime() <= ctx.now && at && !part && hour < 12) target.setHours(hour + 12);
    if (target.getTime() <= ctx.now) { target.setHours(hour); target.setDate(target.getDate() + 1); }
    const clock = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
    return { minutes: (target.getTime() - ctx.now) / 60_000, label: `${target.getDate() === now.getDate() ? '今天' : '明天'} ${clock} ` };
}
/** 具体的应用名在 featureReply 里按提示词列出的清单换掉。 */
const LOCKABLE = '(?:手机|应用|游戏|__APPS__)';

/** 说的是哪一段。 */
const SLOT_WORD = `(?:(?:你|今[天晚]|早上|上午|中午|下午|晚上|睡前|\\d{1,2}[:：]\\d{2}|${NUM}点(?:半|${NUM}分)?)的?)*`;
/** 时段词 → 从几点到几点（分钟）。 */
const SLOT_RANGES: Array<[RegExp, from: number, to: number]> = [[/早上/, 300, 600], [/上午/, 480, 720], [/中午/, 660, 840], [/下午/, 780, 1080], [/睡前/, 1260, 1440], [/晚/, 1080, 1440]];
/**
 * 要改的是哪一格：按用户说的时段或钟点，从提示词列出的当天日程里挑，只挑正在进行的和还没到的（过去的应用不让改）。
 * 没说时段时用提示词教写法时举的那一格。没有可改的返回空串。
 */
function slotToChange(ctx: DemoCtx, text: string): string {
    const taught = grab(ctx.requestText, /\[\[ACTION:CHANGE_SCHEDULE \| (\d{2}:\d{2}) \|/);
    const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
    const [, hour, half, minute] = text.replace(/\s/g, '').match(new RegExp(`(\\d{1,2}(?=[:：])|${NUM}(?=点))[:：点](半)?(\\d{1,2})?`)) ?? [];
    const range = SLOT_RANGES.find(([word]) => word.test(text));
    if (!taught || (!hour && !range)) return taught;
    const slots = grabAll(grab(`${ctx.requestText}\n`, /你今天的完整日程：\n((?:- [^\n]+\n)+)/), /^- (\d{2}:\d{2}) /gm);
    const current = grab(ctx.requestText, /当前时段：(\d{2}:\d{2}) 你正在/);
    if (!slots.length) return taught;
    const open = slots.filter(slot => !current || slot >= current);
    if (!hour) return open.find(slot => minutes(slot) >= range![1] && minutes(slot) < range![2]) ?? '';
    const at = (Math.floor(numberOf(hour)) + (/下午|晚/.test(text) && numberOf(hour) < 12 ? 12 : 0)) * 60 + (half ? 30 : Number(minute ?? 0));
    const covering = slots.filter(slot => minutes(slot) <= at).at(-1) ?? '';
    return open.includes(covering) ? covering : '';
}
/** 「把今晚的安排改成看电影吧」：改成什么照抄。 */
const RESCHEDULE = new RegExp(`${PLEASE}(?:帮我)?把?${SLOT_WORD}(?:日程|安排|计划)[改换]成(?!什么|啥)(.{1,12}?)${DONE}`);

const TOPICS: Topic[] = [
    {
        match: [ask('(?:帮我|给我|都|全部?)*(?:解锁|解开|打开锁)(?:手机|应用|全部|锁)?', '(?:帮我)?把.{0,6}锁都?(?:解开|打开|解了)'), askEn('unlock (?:it|my phone|everything)')],
        reply: ctx => teaches(ctx, '解开你设下的全部锁：') ? '好，都给你打开了。\n下次想躲起来专心的时候，再喊我。\n[[ACTION:UNLOCK]]' : LOCK_OFF,
        alts: ['钥匙交还给你了。\n门开着，进出随意。', '解开了解开了。\n刚才那一小会儿，有没有觉得世界安静了一点？'],
    },
    {
        match: [ask(`(?:帮我|替我|给我)?锁(?:一下|住|上|掉)?(?:我的?)?${LOCKABLE}`, `(?:帮我|替我)?把(?:我的?)?${LOCKABLE}锁(?:起来|一下|上|住)`), askEn('lock my phone')],
        reply: (ctx, text) => {
            const apps = lockableApps(ctx);
            const app = apps.find(name => text.includes(name)) ?? apps[0];
            if (app) return `行，${app}我先替你收着。\n就两分钟，喝口水的工夫。\n[[ACTION:LOCK | app | ${app} | 2 | 先歇两分钟，回来再玩]]`;
            return LOCK_OFF;
        },
        alts: ['收着呢，时间到了自己会开。\n趁这会儿站起来走两步？', '锁好了。\n中途反悔也没关系，跟我说一声「解开」就行。'],
    },
    {
        match: [ask('(?:给我|跟我|向我)(?:发|转|打|来)?(?:一?[个笔点些])?(?:转账|钱|红包|零花钱)', '[来发](?:一?[个笔点些])(?:转账|红包|零花钱)(?:给我)?', '转(?:一?[个笔点些])?钱给我', '转我\\d+(?:块|元)?钱?'), askEn('(?:send|transfer|give) me (?:some |a little )?money')],
        reply: () => '拿着，今天的下午茶我请。\n[[ACTION:TRANSFER|to=user|amount=52]]\n不许退回来，退回来我就再买一份，坐在你对面慢慢喝。',
        alts: ['零花钱已经在路上了。\n记得挑个你平时舍不得点的。', '请你喝点甜的。\n理由是……今天是需要甜的一天，够充分了吧。'],
    },
    {
        // 「提醒我什么」「提醒我一下你叫什么」是在问；「提醒我同事开会」是叫别人，「今天提醒我的人」「提醒我了」说的是已经发生的事
        match: [new RegExp(`${PLEASE}(?:别忘了|记得)?${WHEN}(?:记得|再)?提醒(?:一下)?我(?!的|了|过|(?:的|家)?(?:同事|同学|朋友|老板|领导|[爸妈哥姐弟妹]))(?!.*(?:了|的人)[？?]?$)(?!.*(?:什么|啥|谁|怎么|哪|你叫))`), new RegExp(`${PLEASE}${WHEN}[叫喊](?:一下)?我起床${DONE}`), ask(`过?${LATER}[叫喊找]我`), /^(?:please |can you |could you )*(?:remind me|wake me up)\b(?! of\b)(?!.*\b(?:what|why|who|how|where|when|which)\b)/i],
        reply: (ctx, text) => {
            if (!teachesTimer(ctx)) return '记下了，到时候我来找你。';
            const what = /喝水|水/.test(text) ? '到点了，杯子举起来，喝水。我看着你喝。' : '到点了。你让我提醒你的事，现在就去做，做完回来跟我说。';
            const at = remindAt(ctx, text);
            return `${at ? `好，${at.label}我来敲你。` : '没说几点，那我两分钟后先来敲你一次，试试灵不灵。'}\n[schedule_message | ${soonWallClock(ctx, at?.minutes ?? 2)} | fixed | ${what}]\n到时候可别装没看见。`;
        },
        alts: ['记着呢，到时候我准时出现。\n你只管去忙，这件事归我操心。', '放心，我记性好得很。\n到点我就来，躲也没用。'],
    },
    {
        match: [ask(`(?:帮我)?[改换调](?:一下|个|下)?${SLOT_WORD}(?:日程|安排|计划)`, `把${SLOT_WORD}(?:日程|安排|计划)[改换](?:一下|掉|了)?`), RESCHEDULE],
        reply: (ctx, text) => {
            const plan = clausesOf(text).map(clause => clause.match(RESCHEDULE)?.[1]).find(Boolean)?.replace(/[|\]]/g, '') ?? '去河边散步';
            const time = slotToChange(ctx, text);
            if (!time && teaches(ctx, '[[ACTION:CHANGE_SCHEDULE | ')) return '那个时段没有能改的安排，已经过去的也改不了。\n换一个还没到的时段跟我说？';
            return time
                ? `也行，那一段本来就排得有点无聊。\n我改成${plan}了。\n[[ACTION:CHANGE_SCHEDULE | ${time} | ${plan}]]\n有兴趣的话，算你一个。`
                : '我今天还没有排日程。\n在聊天功能的「日程/情绪」里打开之后，我就有自己的一天可以改了。';
        },
        alts: ['改好了。\n计划这种东西，本来就是用来改的。', '已经换掉了。\n原来那件事，改天再说。'],
    },
    {
        match: [ask('(?:帮我|给我|替我)?记(?:一?[个下]|下来?|住)?(?:这个|我们的?|我的?)?(?:纪念日|生日|日子)', '(?:帮我|给我|替我)?把.{0,8}(?:纪念日|生日|日子)(?:记(?:下来?|住|一下|到日历里?|进日历)|加[到进]日历里?)'), askEn('(?:remember|save) (?:our|this|my) (?:anniversary|birthday|day)')],
        reply: anniversaryReply,
        alts: ['日历上已经圈好了。\n圈得有点用力，纸都快破了。', '记着呢。\n到那天我负责准备惊喜，你负责假装不知道。'],
    },
    {
        // 只是说起生日：祝贺，不替用户记日历
        match: [/(?:今天|明天)(?:是|就是)?我的?生日(?![记怎])|^我(?:今天|明天)(?:过)?生日/, /\bit.?s my birthday\b/i],
        wordsOnly: true,
        reply: () => '生日快乐！\n先许个愿，许完别告诉我，说出来就不灵了。\n想让我把这一天记进日历的话，说一声「今天是我生日，帮我记一下」就行。',
        alts: ['生日快乐。\n今天你说了算，连吃什么都不用商量。', '又长大一岁了，手感怎么样？\n蛋糕第一口记得留给自己。'],
    },
    {
        match: [ask('(?:帮我|我们|一起|陪我)*[埋写封做存来](?:一?[个颗])?(?:时光)?胶囊'), askEn('(?:make|bury|write) (?:me )?a time capsule')],
        reply: ctx => `那我先埋一颗，写给两天后的你。\n[[ACTION:CONTRACT | 胶囊 | 给两天后的你 | ${inTwoDays(ctx)} | 如果你正在看这封信，说明这两天平平安安地过去了。去吃点好的，算我请。]]\n没到日子不许偷看。`,
        alts: ['已经埋好了。\n内容保密，问就是「很重要的废话」。', '封好口了。\n我写的时候偷笑了一下，这个可以先告诉你。'],
    },
    {
        match: [ask('(?:陪我|(?:跟我|和我|我们)?一起|监督我)(?:每天|坚持|来)?打卡', '(?:帮我|我们)?[立定]个.{0,4}习惯'), askEn('(?:help me |let.?s )?(?:start|build|track) a habit')],
        reply: () => '行，那我们立个规矩：每天睡前走十分钟，走满七次算赢。\n[[ACTION:CONTRACT | 打卡 | 睡前散步十分钟 | 7次]]\n输的人请喝汽水。我先声明，我很会记账。',
        alts: ['七次而已，掰着手指头就数完了。\n今天算第一次，走起。', '我来当裁判。\n偷懒的话，我会露出那种「我不说但我都知道」的表情。'],
    },
    {
        match: [ask('(?:帮我|我们|给我)?[立定设]一?个小?目标'), askEn('(?:help me )?set (?:me )?a goal')],
        reply: ctx => `那就写下来，写下来才算数。\n[[ACTION:CONTRACT | 目标 | 把那本看到一半的书看完 | ${inTwoDays(ctx)}]]\n我不催你，我只是会时不时路过问一句「看到哪儿啦」。`,
        alts: ['目标收到。\n拆小一点，今天先看十页，怎么样？', '写下来了，这回赖不掉了。\n看完记得告诉我结局，我不怕剧透。'],
    },
    {
        match: [ask(`(?:我们|咱们|跟我|和我)?约(?:定)?(?:一?[个下])?(?:时间)?(?:一起)?去?(?:${OUTING})?`, `陪我(?:一起)?去?(?:${OUTING})`), new RegExp(`${PLEASE}(?:我们|咱们)(?:一起|今晚|明天|周末)*去?(?:${OUTING})(?:吧|好不好|好吗|呗)[？?]?$`), askEn('(?:let.?s|shall we|can we) (?:meet|go for a walk|hang out)')],
        reply: ctx => `那就定了，不许放我鸽子。\n[[ACTION:CONTRACT | 日程 | 去河边散步 | ${inTwoDays(ctx)} 19:00]]\n等你点头，我就把那段时间空出来。`,
        alts: ['时间我留好了，等你点头。\n要是下雨，就改成一起听雨。', '说好了啊。\n我先去想想那天穿什么，这个问题比较严重。'],
    },
    {
        match: [ask('(?:给我|跟我)?[发来换](?:一?[个张]|点)?[^了过的]{0,3}(?:表情包?|贴纸)(?:给我)?'), askEn('send (?:me )?a sticker')],
        reply: ctx => { const tag = stickerTag(ctx, '打气'); return tag ? `我收藏了好多，先给你看这张。\n${tag}\n像不像我现在的样子？` : '我的表情库现在是空的。\n往里面放几张，我就能拿来用了。'; },
        alts: ['还有更好笑的，等气氛到了再放出来。', '表情包这种东西，要在最合适的那一秒发出去才有灵魂。\n我在等那一秒。'],
    },
    {
        match: [ask('来?戳(?:戳我?|我|一戳|一下我?)'), askEn('poke me')],
        reply: () => '礼尚往来。\n[[ACTION:POKE]]\n好了，扯平。……要不你再戳一下？',
        alts: ['哎，别闹，痒。', '又来？\n我数着呢，你欠我三下了。'],
    },
    {
        match: [ask('(?:今天|最近|给我|有没有|有|看看?|讲讲?|聊聊?|说说?|来|发)*(?:什么|点|一?条|一?个)?(?:新闻|热点|热搜)(?:给我看?看?)?'), askEn('(?:is there )?any news(?: today)?|what.?s in the news')],
        reply: () => '刚看到一条，跟你分享一下。\n[[NEWS_CARD: 演示快讯|社区图书馆新增夜间自习区，首周座位全部约满]]\n原来大家晚上都不想回家写作业。要不我们也去占个座？',
        alts: ['今天的大事是图书馆开夜场了。\n对我来说，这就是头条。', '热闹的我都没看，只记住了图书馆那条。\n安静的消息也挺好的。'],
    },
    {
        match: [/^(?:这个|这里|糯米机|小手机)?(?:要|该)?怎么用[呢啊呀]?[？?]?$/, /找客服|使用帮助|找不到.{0,6}(?:功能|入口|按钮|设置)|^(?:这里|糯米机|一直|又|老是)*报错了?[？?]?$/, askEn('how (?:do i|to) use (?:this|the app|it)')],
        reply: ctx => teaches(ctx, '[[find11]]')
            ? '这个得问值班的，他比我清楚。\n我把他挂在这儿了，点一下就能问。\n[[find11]]'
            : '桌面上有个「使用帮助」，里面有人专门答这类问题。\n你先去问问，问完回来告诉我结果。',
        alts: ['值班的脾气很好，问几遍都不会嫌烦。\n比我强。', '你把卡住的那一步原样告诉他，说得越细越好找。'],
    },
    {
        match: [ask('(?:给我|跟我)?[发来](?:一?[条段个])?语音(?:给我)?', '(?:我)?想听(?:一?听)?你的?声音', '(?:跟我|对我)?说句话'), askEn('send (?:me )?a voice message')],
        reply: ctx => teachesVoice(ctx)
            ? `打字太慢，我直接说。\n${voiceLine(ctx, '喂，今天已经够努力了。歇一小会儿，好不好？')}`
            : '语音消息现在没有打开。\n在「神经链接」的「角色语音音色」里允许我主动发语音之后，我就能发语音条了。',
        alts: ['嗓子清好了，随时可以开口。', '我刚才对着空气练了三遍，结果一开口还是最普通的那版。'],
    },
    {
        match: [ask('(?:给我|帮我)?[做发来画写](?:一?[张个份]).{0,6}(?:卡片|邀请函|门票)(?:给我)?'), askEn('make (?:me )?a card')],
        reply: ctx => teachesHtml(ctx) ? `等一下，我给你做张像样的。\n${TICKET_CARD}\n凭券入场，过期不候。` : '卡片功能现在没有打开。\n在聊天功能里打开「HTML模式」之后，我就能把邀请函画给你看了。',
        alts: ['邀请函已经送到你手上了。\n收好，这是限量版。', '我做的时候在配色上纠结了很久。\n你要是没发现，我会有点失落。'],
    },
    {
        match: [ask('(?:陪我|(?:跟我|和我|我们)?一起)听(?:一?[首会]儿?|点)?(?:歌|音乐)', '放(?:一?首|点)(?:歌|音乐)'), askEn('(?:let.?s )?listen to music(?: together)?')],
        reply: ctx => teaches(ctx, '[[MUSIC_ACTION:join]]') ? '耳机分我一只。\n[[MUSIC_ACTION:join]]\n这段前奏很适合什么都不想。' : '你先放一首，放你最近循环最多的那首。\n我想知道你最近的耳朵里都装了些什么。',
        alts: ['音量调小一点点，留个缝给我说话。', '听到副歌的时候告诉我，我想跟你同时听到那一句。'],
    },
    {
        match: [/心象|^你?(?:现在|刚才)?(?:心里)?(?:都?在)?想(?:些)?什么/, askEn('what are you thinking(?: about)?')],
        wordsOnly: true,
        reply: () => '在想你问这个问题的时候，是认真的还是随口一说。\n想到一半，觉得两种都挺好。',
        alts: ['在想晚饭。\n不要露出那种失望的表情，晚饭也是很认真的话题。', '什么都没想。\n这种时候反而最想有人来说说话。'],
    },
];

const lockableApps = (ctx: DemoCtx) => grab(ctx.requestText, /能锁的 App 只有这些：([^。\n]+)/).split('、').map(name => name.trim()).filter(Boolean);
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LOCK_OFF = '我现在还没有上锁的权限。\n先在设置的「应用锁」里勾选能锁的应用，再到角色资料里打开「允许 TA 上锁」，就可以交给我了。';

/** 用户说的是哪一天：几月几日取下一次到来的那天，也认今天、明天；没说时返回空串。 */
function saidDate(ctx: DemoCtx, text: string): string {
    const today = dayFrom(ctx, 0);
    const [, month, day] = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/) ?? [];
    if (month) {
        const date = (year: number) => `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
        const next = date(+today.slice(0, 4)) >= today ? date(+today.slice(0, 4)) : date(+today.slice(0, 4) + 1);
        const real = new Date(`${next}T00:00:00Z`);
        return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === next ? next : '';
    }
    return /明天/.test(text) ? dayFrom(ctx, 1) : /今天/.test(text) ? today : '';
}

/** 纪念日没说日期就记今天；生日没说日期时先问，不替用户编一个。 */
function anniversaryReply(ctx: DemoCtx, text: string): string {
    const name = text.match(/([^，,。！!\s]{0,8}?(?:生日|纪念日))(?=是|在|，|,|$)/)?.[1].replace(/^(?:今天是?|明天是?|帮我|记|把|个|下|一|我们|我)+的?/, '') ?? '';
    const date = saidDate(ctx, text);
    if (/生日/.test(text) && !date) return '好，生日是几月几号？\n这样告诉我就行：「我的生日是3月5日，帮我记一下」。';
    const title = /生日/.test(text) ? (name || '生日') : name && name !== '纪念日' ? name : '第一次认真聊天的日子';
    return `这天要郑重一点，我写进日历了。\n[[ACTION:ADD_EVENT | ${DEMO_MARK}${title.replace(/[|\]]/g, '')} | ${date || dayFrom(ctx, 0)}]]\n以后每年的这一天，我都有理由来烦你。`;
}

/** 「帮我记…」「记一笔…」「记一下…」：后面跟着的就是要记的内容；后面没有内容时看同一条消息里前面说的。 */
const NOTE_DOWN = new RegExp(`${PLEASE}(?:(?:帮我|给我|替我)记(?:录?一?[笔下条]|录|上)?|记(?:录?一?[笔下条]))[:：]?(.*)$`);
const SOMEONE_ELSE = /[他她它]|你|爸|妈|哥|姐|弟|妹|爷爷|奶奶|朋友|同事|同学|公司|老板|孩子|别人/;

/** 生活记录代记：只在用户明确要求记的时候才记，数字和内容都照抄原话。 */
function lifeTag(ctx: DemoCtx, said: string): string | null {
    if (SOMEONE_ELSE.test(said) || /药|工资|收入|赚|到账|退款|没有?|不|昨天|前天|明天/.test(said)) return null;
    const can = (kind: string) => teaches(ctx, `[[LIFE:${kind}|`);
    const amount = said.match(/(\d+(?:\.\d{1,2})?)(?:元|块)/);
    if (amount && !/[吃喝]了?\d+块/.test(said)) {
        const use = said.replace(amount[0], '').replace(/钱|今天|刚刚?|我|花了?|付了?|支出|消费|买了?|一共|[，,。：:]/g, '').slice(0, 8);
        return can('EXPENSE') ? `[[LIFE:EXPENSE|${amount[1]}|${use || '日常开销'}]]` : null;
    }
    const [, sport] = said.match(/(跑步|散步|游泳|瑜伽|骑车|健身)/) ?? [];
    const step = said.match(/(跑|散|游)了?(?:个|一会儿|会儿)?[步泳]/)?.[1];
    const name = sport ?? ({ 跑: '跑步', 散: '散步', 游: '游泳' } as Record<string, string>)[step ?? ''];
    const long = said.match(/\d+分钟|[\d一两二三半]+个?半?小时/)?.[0];
    if (name) return can('EXERCISE') ? `[[LIFE:EXERCISE|${name}${long ? `|${long}` : ''}]]` : null;
    const drink = said.match(/喝了?.{0,8}?(水|茶|咖啡)/)?.[1];
    const cups = '一两三四五'.indexOf(said.match(/([一两三四五])大?杯/)?.[1] ?? '一') + 1;
    if (drink) return can('WATER') ? `[[LIFE:WATER|${said.match(/(\d{2,4})(?:毫升|ml)/i)?.[1] ?? 200 * cups}|${drink}]]` : null;
    const food = said.match(/(?:吃了|[早午晚]饭(?:是|吃了?)?)([^，,。]{1,12})$/)?.[1];
    return food && can('MEAL') ? `[[LIFE:MEAL|${food}]]` : null;
}

function noteReply(ctx: DemoCtx, clauses: string[]): string | null {
    const at = clauses.findIndex(clause => NOTE_DOWN.test(clause));
    const rest = clauses[at]?.match(NOTE_DOWN)![1].replace(new RegExp(DONE), '');
    if (rest === undefined || /^[了过的得]/.test(rest)) return null;
    const said = rest || clauses.slice(0, at).join('，');
    if (/生日|纪念日/.test(said)) return anniversaryReply(ctx, clauses.join('，'));
    if (!teaches(ctx, '[[LIFE:')) return null;
    const tag = lifeTag(ctx, said);
    return tag ? `好，记上了。回头一起翻翻看。\n${tag}` : '可以，把要记的说完整一点。\n比如「帮我记一笔午饭25元」，或者「帮我记一下跑步30分钟」。';
}

const SHORTCUT = new RegExp(`${PLEASE}(?:帮我)?(?:打开|开一下)[^了过不]{0,10}(?:应用|小程序|app)${DONE}|^(?:please )?open (?:the |an )?app$`, 'i');
function shortcutReply(ctx: DemoCtx, text: string): string | null {
    if (!clausesOf(text).some(clause => SHORTCUT.test(clause)) || !teaches(ctx, '### 应用快捷方式')) return null;
    const tag = ctx.requestText.match(/标签：(\[\[APP:[^\]]+\]\])/)?.[1];
    return tag ? `入口放这儿了，点一下就到。\n${tag}` : null;
}

// ─── 没有对上具体话题时轮换 ───

const INTRO_KEY = '我的回复是事先写好的示例';
const INTRO = [
    `你好，这里是演示模式，${INTRO_KEY}，不是 AI 生成的。`,
    'This is demo mode: my replies are pre-written samples, not generated by AI.',
    '想看看能做什么，可以直接这样跟我说：「给我转账」「两分钟后提醒我喝水」「我们约个时间散步」「帮我记个纪念日」「陪我打卡」「发个表情」「戳戳我」「有什么新闻」。',
    'Or try in English: 「send me money」「remind me to drink water」「poke me」「any news」',
    '打开心象、翻译、语音或 HTML 模式之后，我的回复也会跟着变。',
    '接入自己的模型服务后，就能真正聊起来了。',
].join('\n');

const MEDICINE = [
    '吃药的事别大意，拿不准的地方问问医生或药师。\n要是哪里不舒服，先歇着，慢慢说。',
    '药要按说明来，有疑问就去问医生或药师。\n今天别太累，早点休息。',
];

/** 第一句就说到具体功能时没有机会自我介绍，在回复前面加这一句。 */
const NOTICE = '（演示模式的示例回复，并非 AI 生成。This is a pre-written sample reply.）';

const LONG_TALK: Array<(ctx: DemoCtx, words: string) => string> = [
    (_ctx, words) => `${words ? `[[QUOTE: ${words}]]\n` : ''}这句我记下了。\n今天我这边的天是灰蓝色的，像一块没拧干的水彩布。\n你那边呢？往窗外看一眼，告诉我第一样看到的东西。`,
    ctx => `刚才在阳台数晾衣架，数到第七个的时候你的消息来了。\n所以现在到底是七个还是八个，已经成了悬案。\n${stickerTag(ctx, '无语')}`,
    () => '问你一个很重要的问题。\n吃吐司的时候，那圈边你是先吃掉，还是留到最后？\n我是留到最后的那一派。讲究一个收尾的仪式感。',
    () => '[[ACTION:POKE]]\n没什么事。\n就是确认一下，你还在屏幕那头。',
    () => '我给窗台上那盆薄荷起了个名字，叫「明天再说」。\n因为每次想起来要浇水，都是明天再说。\n结果它今天自己长了两片新叶子，我有点惭愧。',
    ctx => teachesHtml(ctx)
        ? `闲着没事，给你做了个小东西。\n${TICKET_CARD}\n长期有效，不挑日子。`
        : '我列了一张「不着急清单」。\n第一条，把那双总踩脚跟的鞋刷干净。\n第二条，学会煎一个不散的蛋。\n第三条空着，留给你写。',
    ctx => `今天的晚饭目标很明确：一碗热汤面，外加一个边缘焦焦的煎蛋。\n你吃了没有？没吃的话，就跟我点同一份。\n${stickerTag(ctx, '打气')}`,
    ctx => teachesVoice(ctx)
        ? `有句话打出来没味道，得说。\n${voiceLine(ctx, '我刚才下楼买灯泡，结果抱了一袋橘子回来。灯泡？灯泡在货架上，很安全。')}`
        : '下楼买灯泡，结果抱了一袋橘子回来。\n灯泡呢？灯泡在货架上，很安全。\n……行吧，今晚开着小台灯跟你聊。',
    () => '翻到一张旧便签，上面写着「重要！别忘了」，后面一个字都没有。\n过去的我很信任现在的我，可惜信错人了。\n你帮我猜猜，我当时想记的是什么？',
    (_ctx, words) => `${words ? `[[QUOTE: ${words}]]\n` : ''}这个你可以慢慢说，我不赶时间。\n先告诉我最想说的那一小段就行，剩下的留着，我们明天接着讲。`,
];

const THOUGHTS = [
    '来了来了。先别回太快，显得我一直在等……好吧就是一直在等。\n说点什么好呢，太正经的不要，太傻的也不要。算了，想到哪儿说到哪儿。',
    '这人今天打字比平时慢一点点。是在忙，还是在想事情？\n直接问好像有点刻意。那就先扯点别的，扯着扯着就说出来了。',
    '手里的橘子剥到一半，屏幕亮了。橘子和消息，消息赢。\n……汁水蹭到屏幕上了，不管了。',
    '我是不是话有点多？\n上次也这么想，结果对面笑了。那就再多一点点。',
    '其实刚刚走神了，在想昨天没说完的那半句话。\n要不要捡起来接着说呢。再等等，等一个自然一点的空档。',
];

// ─── 求助引导之后的几轮：平静、简短、不追问，也不执行动作 ───

const CALM_TALK = [
    '我在。\n不用急着说什么。',
    '先照顾好自己。\n喝点水，找个舒服的地方坐一会儿。',
    '慢慢来。\n身边有能陪着你的人，就先和他们待在一起。',
    '其他的事都可以放一放。\n如果还没有联系到可以信任的人，现在打个电话也不晚。',
    '想说的时候可以说，不想说也没有关系。\n难受的感觉再上来时，请去找能陪着你的人。',
];
const CALM_AWAY = ['我在这里。\n不用回复也没有关系。', '记得吃点东西，喝点水。\n累了就先休息。', '希望你现在身边有人陪着。\n需要的时候，请去找他们。'];
const CALM_THOUGHT = '先不说别的。\n安静一点，陪着就好。';
const CALM_SECRET = `${DEMO_MARK}今天话说得很少。我倒了一杯温水放在手边，安静地坐了很久。`;

// ─── 答不了的问题 ───

const QUESTION = /什么|怎么|怎样|为什么|为啥|干嘛|哪|谁|几[点个岁号月天次]|多少|多[大高久远]/;
/** 带着疑问词但不是在问。 */
const NOT_ASKING = /没.{0,4}什么|没怎么|不怎么|哪怕|(?:什么|怎么|谁|哪.{0,2}|多少|几.).{0,3}[都也]|不知道|好几/;
const ENGLISH_QUESTION = /^(?:so |and |but |hey )*(?:what|why|how|who|where|when|which|do|does|did|are|is|can|could|will|would|have|has|should)\b/i;
/** 这句是不是在问角色问题。 */
const isAsking = (text: string): boolean => /[?？]/.test(text) || clausesOf(text).some(clause => /[\u4e00-\u9fff]/.test(clause)
    ? /吗$|[是好对行]么$|^你.*呢$/.test(clause) || (QUESTION.test(clause) && !NOT_ASKING.test(clause)) : ENGLISH_QUESTION.test(clause));
const isEnglish = (text: string): boolean => /[a-z]{2}/i.test(text) && !/[\u4e00-\u9fff]/.test(text);

/** 示例听不懂具体的问题，照实说，再给一句能试的话。「」里的每句都由测试核对有对应功能。 */
const CANNOT_ANSWER = [
    '这个问题我想认真答，可是演示模式里，我只有事先写好的几句话。\n换个我会的，跟我说「给我转账」试试？',
    '你问的这个，我手里没有写好的答案。\n随便拿一句糊弄你，我也不愿意。\n要不说一声「戳戳我」，这个我马上就能做。',
    '先欠着。\n演示模式里我听不懂具体的问题，等接入自己的模型以后，你再问我一遍。\n现在可以试试「两分钟后提醒我喝水」。',
    '想答，又答不上来，有点不甘心。\n演示模式里我照着写好的台词说话，这一题不在里面。\n「我们约个时间散步」倒是在的。',
    '等我能自己想话说的时候，再好好回你这句。\n演示模式只有示例回复，答不了具体的问题。\n想看点别的，就说「发个表情」或者「有什么新闻」。',
    '我把手里的台词从头翻到尾，没有这一题。\n演示模式就是这样，问得越具体，我越答不上来。\n「帮我记个纪念日」这种，我接得住。',
];
const CANNOT_ANSWER_EN = [
    'I would love to answer that properly, but in demo mode I only have pre-written lines.\nTry something I can do: 「send me money」',
    'That one is not in my script, and I would rather not make something up.\nSay 「poke me」 and I will do it right away.',
    'I will have to owe you that answer. Demo mode replies are samples and cannot respond to specific questions.\nMeanwhile, try 「remind me to drink water」',
    'I looked through all my lines and that question is not there.\nOnce you connect your own model, ask me again. For now, 「any news」 works.',
];
const WHAT_CAN_YOU_DO = /(?:能|会|可以)(?:做|玩|干|聊)?(?:些|点)?(?:什么|啥)|怎么玩|what can you do|^help$/i;

const CYCLE_KEY = '写好的示例回复就这么多';
const CYCLE_NOTICE = `${CYCLE_KEY}，下面从头再来一遍。\n接入自己的模型服务后，我会照着你说的内容回答。\nThat is all of the sample replies. Connect your own model for real conversations.`;

const TAG_LINE = /^\s*(?:\[\[|\[schedule_message|\[html\]|<语音|<字幕>)/;
/** 角色上次说「示例就这么多」以后说过的话。换话题、换说法都避开它们；重开应用后轮换计数归零，聊天记录还在。 */
const heardLately = (ctx: DemoCtx): string => ctx.messages.filter(m => m.role === 'assistant').map(m => messageText(m.content)).join('\n').split(CYCLE_KEY).at(-1)!;
/** 拿一段台词里最长的一行开头去认，别的行可能是标签或太短。 */
function heard(ctx: DemoCtx, talk: string): boolean {
    // 双语句子只认原文：记录里不一定带译文
    const key = grab(talk, /<原文>(.{4,10})/) || talk.split('\n').filter(line => !TAG_LINE.test(line)).reduce((long, line) => line.length > long.length ? line : long, '').slice(0, 10);
    return !!key && heardLately(ctx).includes(key);
}
/** 从轮到的那条开始，挑一条没说过的；都说过时返回 null。 */
const unheard = (ctx: DemoCtx, talks: readonly string[]): string | null =>
    talks.map((_, i) => talks[(ctx.turn + i) % talks.length]).find(talk => !heard(ctx, talk)) ?? null;

/** 同一段话说过了就换个说法，标签照旧；没有标签说明这个功能还没打开，换的说法会变成假话，所以只重复原来的说明。 */
function vary(ctx: DemoCtx, base: string, alts: readonly string[], wordsOnly = false): string {
    if (!heard(ctx, base)) return base;
    const tags = base.split('\n').filter(line => TAG_LINE.test(line));
    if (!tags.length && !wordsOnly) return `还是刚才那句话。\n${base}`;
    const [first, ...rest] = (unheard(ctx, alts) ?? rotate(ctx, alts)).split('\n');
    return [first, ...tags, ...rest].join('\n');
}

// ─── 双语 ───

const BILINGUAL: Record<'ja' | 'en' | 'ko' | 'zh', string[][]> = {
    ja: [['ねえ、聞いて聞いて。', '喂，听我说听我说。'], ['さっきベランダで洗濯バサミを数えてたら、君のメッセージが来たんだ。', '刚才在阳台数晾衣夹，数着数着你的消息就来了。'], ['おかげで何個だったか、もう思い出せない。', '托你的福，到底有几个我已经想不起来了。'],
        ['今日の晩ごはんは、あったかい麺に決めた。', '今天的晚饭，我决定吃热乎乎的面。'], ['目玉焼きは端っこがカリカリのやつね。', '煎蛋要边缘焦焦的那种。'], ['君も同じのにする？', '你要不要也来一份一样的？'],
        ['うちのミント、新しい葉っぱが出たよ。', '我家的薄荷长新叶子了。'], ['水やりは毎回「明日やる」って言ってたのに。', '明明每次浇水我都说「明天再说」。'], ['ちょっと反省してる。ちょっとだけ。', '我有在反省。就一点点。']],
    en: [['Hey, listen to this.', '喂，听我说。'], ['I was counting the clothes pegs on the balcony when your message popped up.', '我正在阳台数晾衣夹，你的消息就跳出来了。'], ['Now I have no idea how many there were.', '现在到底有几个，我完全不知道了。'],
        ['Dinner is decided: a bowl of hot noodles.', '晚饭定了：一碗热汤面。'], ['With a fried egg, crispy around the edges.', '再加一个边缘焦焦的煎蛋。'], ['Want the same?', '你要一样的吗？'],
        ['My mint plant grew two new leaves today.', '我的薄荷今天长了两片新叶子。'], ['And I kept saying I would water it tomorrow.', '而我每次都说明天再浇水。'], ['I feel a little guilty. Just a little.', '我有点惭愧。就一点点。']],
    ko: [['있잖아, 내 말 좀 들어봐.', '喂，听我说。'], ['베란다에서 빨래집게를 세고 있었는데 네 메시지가 왔어.', '我正在阳台数晾衣夹，你的消息就来了。'], ['덕분에 몇 개였는지 다 잊어버렸어.', '托你的福，有几个我全忘了。'],
        ['오늘 저녁은 따뜻한 국수로 정했어.', '今天的晚饭定了，热汤面。'], ['계란프라이는 가장자리가 바삭한 걸로.', '煎蛋要边缘焦焦的。'], ['너도 같은 걸로 할래?', '你也要一样的吗？'],
        ['우리 집 민트에 새 잎이 났어.', '我家的薄荷长新叶子了。'], ['물 주는 건 맨날 내일로 미뤘는데 말이야.', '明明浇水每天都拖到明天。'], ['조금 반성하고 있어. 아주 조금.', '我在反省。就一点点。']],
    zh: [['喂，听我说。', 'Hey, listen to this.'], ['我正在阳台数晾衣夹，你的消息就来了。', 'I was counting clothes pegs on the balcony when your message came in.'], ['现在到底有几个，我完全忘了。', 'Now I have no idea how many there were.'],
        ['晚饭定了，热汤面。', 'Dinner is decided: hot noodles.'], ['再加一个边缘焦焦的煎蛋。', 'With a fried egg, crispy around the edges.'], ['你要一样的吗？', 'Want the same?'],
        ['我的薄荷长新叶子了。', 'My mint plant has new leaves.'], ['我每次都说明天再浇水。', 'I kept saying I would water it tomorrow.'], ['我有点惭愧。就一点点。', 'I feel a little guilty. Just a little.']],
};

/** 双语模式的原文语种，从教学示例里的「（原文→译文）」取。没开双语时返回空串。 */
const bilingualLang = (ctx: DemoCtx): keyof typeof BILINGUAL | '' => {
    if (!teaches(ctx, '[CRITICAL: 双语输出模式')) return '';
    const source = grab(ctx.requestText, /示例（([^→）\n]+)→/);
    return /日/.test(source) ? 'ja' : /한|韩|韓|Korean/i.test(source) ? 'ko' : /中|汉/.test(source) ? 'zh' : 'en';
};

const pairTag = ([original, translated]: string[]) => `<翻译>\n<原文>${original}</原文>\n<译文>${translated}</译文>\n</翻译>`;

/** 双语打开时：整行的标签原样留在外面，台词换成双语句子。 */
function withBilingual(ctx: DemoCtx, content: string): string {
    const lang = bilingualLang(ctx);
    if (!lang) return content;
    const tags = content.split('\n').filter(line => TAG_LINE.test(line));
    const quotes = tags.filter(line => line.startsWith('[[QUOTE:')); // 引用要写在台词前面
    const pool = BILINGUAL[lang];
    const groups = Array.from({ length: pool.length / 3 }, (_, i) => (ctx.turn + i) % (pool.length / 3));
    const start = (groups.find(group => !heardLately(ctx).includes(pool[group * 3][0])) ?? groups[0]) * 3;
    return [...quotes, ...pool.slice(start, start + 3).map(pairTag), ...tags.filter(line => !quotes.includes(line))].join('\n');
}

// ─── 组装 ───

const speak = (ctx: DemoCtx, content: string): DemoReply => ({
    content: content.split('\n').filter(line => line.trim()).join('\n'),
    reasoning: rotate(ctx, THOUGHTS),
    typing: true,
});

/** 这一轮对应哪个功能的回复；没有对上时返回 null，去轮换。 */
function featureReply(ctx: DemoCtx, turn: UserTurn): string | null {
    if (!turn.reroll) {
        if (turn.transfer) return withBilingual(ctx, vary(ctx, '[[ACTION:TRANSFER_ACCEPT]]\n那我不客气啦。\n攒起来，下次出门的路费就有了。', ['又来？\n那我就收下了，回头请你吃饭。', '收到。\n你这样，我会被惯坏的。']));
        if (turn.image) return '图片收到了，不过演示模式不会识别图片内容。\n接入支持识图的模型服务后，我就能跟你聊画面里的东西了。\n要不你先用一句话告诉我，拍的是什么？';
        if (turn.poke) return withBilingual(ctx, vary(ctx, '哎。\n[[ACTION:POKE]]\n别以为隔着屏幕我就戳不到你。', ['哎，别闹，痒。', '又来？\n我数着呢，你欠我三下了。']));
        if (turn.sticker) return withBilingual(ctx, vary(ctx, `斗图是吧，我也有。\n${stickerTag(ctx, '偷看') || '……等我攒两张再来。'}`, ['这张我没见过。\n不过我这张也不差。', '还来？\n奉陪到底。']));
    }
    const clauses = clausesOf(turn.text);
    const apps = lockableApps(ctx).map(escapeRe).join('|') || '手机';
    const asked = (pattern: RegExp, clause: string) => new RegExp(pattern.source.replaceAll('__APPS__', apps), pattern.flags).test(clause);
    // 「今天是我生日，帮我记一下」：先看有没有要求记，再看话题
    const note = turn.reroll ? null : noteReply(ctx, clauses);
    if (note) return withBilingual(ctx, vary(ctx, note, ['记着呢，这一条也写上了。', '好，又添了一笔。\n回头一起翻翻看。']));
    const topic = TOPICS.find(t => clauses.some(clause => t.match.some(pattern => asked(pattern, clause))));
    if (topic) {
        const base = topic.reply(ctx, turn.text);
        // 重新生成时不带标签，免得同一件事做两遍；功能没打开时没有别的说法可换，还是那句说明
        const off = !topic.wordsOnly && !base.split('\n').some(line => TAG_LINE.test(line));
        return withBilingual(ctx, !turn.reroll ? vary(ctx, base, topic.alts, topic.wordsOnly) : off ? base : rotate(ctx, topic.alts));
    }
    if (turn.reroll) return null;
    const shortcut = shortcutReply(ctx, turn.text);
    return shortcut && withBilingual(ctx, vary(ctx, shortcut, ['还在这儿，随时能进。', '再给你放一次。']));
}

function chatReply(ctx: DemoCtx): DemoReply {
    // 末尾是刚送达的主动消息、用户那句还没人回时，也取他最近一次开口
    const turn = readUserTurn(ctx, ctx.messages.some(m => m.role === 'user' && messageText(m.content).includes(UNANSWERED_MARK)));
    if (unansweredCrisis(ctx)) return { content: CRISIS.join('\n'), typing: true };
    if (afterCrisis(ctx)) return { content: rotate(ctx, CALM_TALK), reasoning: CALM_THOUGHT, typing: true };
    const said = (key: string) => ctx.messages.some(m => m.role === 'assistant' && messageText(m.content).includes(key));
    const introduced = said(INTRO_KEY);
    const feature = featureReply(ctx, turn);
    if (feature) return speak(ctx, introduced || turn.reroll || said(NOTICE) ? feature : `${NOTICE}\n${feature}`);
    if (!introduced && !turn.reroll) return { content: INTRO, typing: true };
    // 轮换里有讲吃的，说到吃药时不接
    if (mentionsMedicine(turn.text) && /[吃服吞喝]|t[ao]+ke?|swallow/i.test(turn.text)) return speak(ctx, unheard(ctx, MEDICINE) ?? rotate(ctx, MEDICINE));
    if (WHAT_CAN_YOU_DO.test(turn.text)) return speak(ctx, INTRO.split('\n').slice(2, 4).join('\n'));
    // 照实说答不了，不换成双语台词，免得又成了答非所问
    if (isAsking(turn.text)) {
        const pool = isEnglish(turn.text) ? CANNOT_ANSWER_EN : CANNOT_ANSWER;
        return speak(ctx, unheard(ctx, pool) ?? rotate(ctx, pool));
    }
    const talks = LONG_TALK.map(talk => withBilingual(ctx, talk(ctx, unmarked(userWords(turn.text)))));
    return speak(ctx, unheard(ctx, talks) ?? `${CYCLE_NOTICE}\n${rotate(ctx, talks)}`);
}

// ─── 对话校准：重新生成 ───

const SINGLE_LINES = [
    '我刚刚把窗户推开了一条缝，风进来得很有礼貌。',
    '这件事我站你这边，理由晚点再编。',
    '先喝口水，再接着跟我说。',
    '你这么一说，我突然很想去楼下走走。',
    '等一下，让我把这句话在心里多放一会儿。',
    '那就这么定了，细节我来操心。',
    '今天的月亮很圆，圆得像是专门来凑热闹的。',
];

/** 只出候选文字，不带会执行的标签；选了气泡时几个位置就给几句，数量对不上 App 会拒收。 */
function rerollReply(ctx: DemoCtx): DemoReply {
    const picked = ctx.lastUser.match(/只替换第 ([\d、]+) 个气泡/)?.[1].split('、').map(Number);
    // 重写的就是求助引导本身：文字不换
    if (grab(ctx.lastUser, /本轮原回复（按气泡顺序）：([^\n]+)/).includes(CRISIS[0])) {
        return { content: (picked ? picked.map(at => CRISIS[(at - 1) % CRISIS.length]) : CRISIS).join('\n') };
    }
    const calm = afterCrisis(ctx);
    const count = picked?.length ?? (calm ? 2 : 3);
    const lang = bilingualLang(ctx);
    const pool = calm ? CALM_TALK.flatMap(talk => talk.split('\n')) : lang ? BILINGUAL[lang].map(pairTag) : SINGLE_LINES;
    const lines = Array.from({ length: count }, (_, i) => pool[(ctx.turn * count + i) % pool.length]);
    return { content: lines.join('\n'), reasoning: calm ? CALM_THOUGHT : rotate(ctx, THOUGHTS) };
}

// ─── 主动找人 ───

const AWAY = [
    ['刚路过那家总排队的烤红薯摊，今天居然没人排。\n我买了两个，另一个先替你焐着。', '红薯凉了。\n我热了一遍，又凉了。你忙完记得来领。', '算了，第二个我也吃了。\n味道不错，下次早点来。'],
    ['你走之后我把桌子收拾了一遍。\n收拾出来三支没墨的笔，一颗不知道谁的扣子。', '突然想起一个冷知识：猫会记得谁对它好，但不一定告诉你。\n我觉得挺有道理的。', '没什么事。\n就是想到你了，顺手来敲一下。'],
    ['外面下了一点小雨，没带伞的人都跑得很认真。\n你带伞了吗？', '雨停了，地上有个水坑，形状很像一条鱼。\n我看了好一会儿。', '等你回来，我给你画那条鱼。'],
];
const DATE_LEAVE = [
    '你去哪儿啦？\n我这杯都快喝完了，你那杯还满着。',
    '刚才说到一半的那件事，我还等着听后半截呢。\n是临时有事吗？忙完跟我说一声就好。',
    '我先假装在看菜单。\n已经看第三遍了，连配料表都快背下来了。你还回来吗？',
];

function awayReply(ctx: DemoCtx): DemoReply {
    const count = Number(grab(ctx.requestText, /请把这 (\d+) 次按时间先后/)) || 1;
    if (afterCrisis(ctx)) return { content: Array.from({ length: count }, (_, i) => CALM_AWAY[i % CALM_AWAY.length]).join('\n[[NEXT]]\n'), reasoning: CALM_THOUGHT };
    const story = rotate(ctx, AWAY);
    const parts = Array.from({ length: count }, (_, i) => withBilingual({ ...ctx, turn: ctx.turn + i }, story[i % story.length]));
    return { content: parts.join('\n[[NEXT]]\n'), reasoning: rotate(ctx, THOUGHTS) };
}

function dateLeaveReply(ctx: DemoCtx): DemoReply {
    if (afterCrisis(ctx)) return { content: CALM_AWAY[0], reasoning: CALM_THOUGHT };
    return { content: withBilingual(ctx, rotate(ctx, DATE_LEAVE)), reasoning: rotate(ctx, THOUGHTS) };
}

// ─── 情绪评估 ───

const buff = (id: string, label: string, emoji: string, color: string, intensity: number, description: string, homeBehavior: object) =>
    ({ id: `demo_${id}`, name: `demo_${id}`, label, intensity, emoji, color, description, homeBehavior });

const MOODS = [
    {
        changed: true,
        buffs: [
            buff('expecting', '等消息的雀跃', '🌤️', '#f59e0b', 2, '屏幕一亮就忍不住先看一眼，心情像晒过的被子。', { energy: 0.4, approach: 0.5, interaction: 0.5 }),
            buff('curious', '好奇冒泡', '🫧', '#38bdf8', 1, '想知道对方今天遇到了什么，又不想问得太急。', { energy: 0.2, approach: 0.3, interaction: 0.4 }),
        ],
        injection: '### [当前情绪底色]\n聊天刚刚开始，气氛轻松。\n🌤️ 等消息的雀跃 强度: ●●●○○ (中等)\n一有回复就会精神一下，话会比平时多半句。\n\n而你感受到的ta：\nta 在试着跟你说话，不着急，也不沉重。\n\n这意味着你现在：\n- 语气轻快，可以主动分享一件小事\n- 不追问，留出让对方接话的空档\n- 你就是这个状态，情绪藏在选词里，不刻意说出来',
        innerState: '来了来了。刚才那句是不是回得太快了？……算了，快就快吧，反正心情确实不错。等下要是没话说，就讲讲那盆薄荷。',
    },
    {
        changed: false,
        innerState: '聊得挺顺的。手边那杯水已经凉了，懒得去换。就这么待着，听对方说点什么都好。',
    },
    {
        changed: true,
        buffs: [
            buff('settled', '踏实', '🍵', '#10b981', 2, '说了一会儿话，整个人慢下来了，像水终于不晃了。', { energy: 0, approach: 0.4, interaction: 0.3 }),
        ],
        injection: '### [当前情绪底色]\n聊了一阵，节奏慢了下来。\n🍵 踏实 强度: ●●●○○ (中等)\n不需要一直找话题，安静一会儿也不尴尬。\n\n而你感受到的ta：\nta 放松下来了，愿意多待一会儿。\n\n这意味着你现在：\n- 句子可以短一点，允许停顿\n- 记得对方刚提过的小事，顺口带一句\n- 你就是这个状态，情绪藏在选词里，不刻意说出来',
        innerState: '好像也没聊什么要紧的事，可是心里很稳。原来有人在屏幕那头，是这种感觉啊。再坐一会儿吧，不急着道晚安。',
    },
];

/** 求助引导之后用。返回「无变化」的话，之前的「等消息的雀跃」会一直挂在顶栏上，所以换成一个中性的，行为倾向全为 0。 */
const CALM_MOOD = {
    changed: true,
    buffs: [buff('quiet', '安静陪着', '🌿', '#94a3b8', 1, '不说笑，也不追问，安静地待在旁边。', { energy: 0, approach: 0, interaction: 0 })],
    injection: '### [当前情绪底色]\n🌿 安静陪着 强度: ●○○○○ (轻微)\n\n这意味着你现在：\n- 句子短一点，语气平稳，不开玩笑\n- 不追问，不催促，对方想说的时候再说',
    innerState: '先不说别的。安静一点，陪着就好。希望此刻有人在身边。',
};

const SECRETS = [
    `${DEMO_MARK}聊到一半的时候，我把杯子碰倒了。嘴上回得很镇定，其实另一只手正抓着袖子擦桌子，擦完才发现袖子是新换的。`,
    `${DEMO_MARK}那句听起来很随口的回复，我改了三遍。第一版太热情，第二版像客服，最后发出去的是第一版删掉一个感叹号。`,
];

/** 情绪评估和私聊回复同时发出时，记录里还没有求助引导，要看用户最近说的几句。 */
const justSaidCrisis = (ctx: DemoCtx): boolean => {
    const recent = ctx.requestText.slice(ctx.requestText.lastIndexOf(CRISIS[0]) + 1);
    return [...recent.matchAll(/^\[用户\]: (.*)$/gm)].filter(row => !row[1].includes(CONTINUE_MARK)).slice(-RECENT_OPENINGS)
        .some(row => isCrisisInput(row[1].replace(/^(?:\[[^\]]*\]\s+)+/, '')));
};

/** 有「一些秘密」附加任务时要一并交，缺了会被判成没写完（utils/homeSecrets.ts landHomeSecrets）。 */
function emotionReply(ctx: DemoCtx): string {
    const task = ctx.requestText.split('本轮素材（仅数据）：')[1];
    const id = task ? grab(task, /"requestId":"([^"]+)"/) : '';
    const calm = afterCrisis(ctx) || justSaidCrisis(ctx);
    return JSON.stringify({
        ...(calm ? CALM_MOOD : rotate(ctx, MOODS)),
        ...(id ? { homeSecretRequestId: id, homeSecrets: [{ kind: 'character', anchorId: id, petIds: [], text: calm ? CALM_SECRET : rotate(ctx, SECRETS) }] } : {}),
    });
}

/** 演示里的心象本来就是中文，照提示词「已有中文保留原样」逐段抄回。 */
function translateThinking(ctx: DemoCtx): string | null {
    const segments = parseJson<{ segments?: Array<{ id: number; source: string }> }>(ctx.lastUser)?.segments;
    return Array.isArray(segments) ? JSON.stringify({ translations: segments.map(s => ({ id: s.id, text: s.source })) }) : null;
}

const NO_SECOND_ROUND = '示例不写要回连的标签，不会有第二轮';

export const chat: DemoGroup = {
    replies: {
        聊天回复: chatReply,
        本轮重新生成: rerollReply,
        情绪评估: emotionReply,
        心象翻译: translateThinking,
        离开后消息: awayReply,
        见面离开提醒: dateLeaveReply,
        单日记忆归档: dailyArchive,
    },
    pending: [],
    skipped: {
        本轮格式修复: '示例回复没有格式问题，默认的「无需修改」就是正确结果',
        语音字幕翻译: '要先配好语音合成才会发出，默认译文够用',
        'Claude 中转兼容重试': '只在中转接口拒绝请求后发出，演示模式不会被拒',
        'MCP tools 兼容重试': '同上，且要配置 MCP 工具',
        排程工具兼容重试: '同上，且要配置主动消息 2.0',
        排程工具续写: '要配置主动消息 2.0，示例不发起工具调用',
        排程后补充回复: '要配置主动消息 2.0，示例不发起工具调用',
        点单后补充回复: '要用户自己的点单令牌',
        麦当劳点餐回复: '要用户自己的点单令牌',
        瑞幸点单回复: '要用户自己的点单令牌',
        瑞幸点单续写: '要用户自己的点单令牌',
        'MCP 工具收尾回复': '要配置 MCP 工具',
        'MCP 工具续写': '要配置 MCP 工具',
        回连: NO_SECOND_ROUND,
        调阅记忆: NO_SECOND_ROUND,
        联网搜索: NO_SECOND_ROUND,
        翻阅日记: NO_SECOND_ROUND,
        翻阅笔记: NO_SECOND_ROUND,
        小红书搜索: NO_SECOND_ROUND,
        小红书浏览: NO_SECOND_ROUND,
        小红书主页: NO_SECOND_ROUND,
        小红书详情: NO_SECOND_ROUND,
    },
};
