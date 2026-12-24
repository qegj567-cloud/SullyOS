
import { CharacterProfile, UserProfile, DailySchedule, ScheduleSlot, Message, Emoji } from '../types';
import { contractSlotsForDay, overlayContractSlots } from './contractAppointments';
import { resolveCharTimeZone } from './timezone';
import { MIN_FIXED_OUTPUT_TOKENS } from './outputLimit';
import { scheduleActivityKey, startContractActivity } from './contractActivity';
import { ContextBuilder } from './context';
import { DB } from './db';
import { throwIfAborted } from './abortSignal';
import { safeFetchJson, extractContent, extractJson } from './safeApi';
import { injectMemoryPalace } from './memoryPalace/pipeline';
import { getDailyScheduleForChar, scheduleRevision } from './dailySchedule';
import { getScheduleDateKey, getScheduleWallClock } from './scheduleTime';
import { loadCharacterContextRange } from './chatContextRange';
import { ChatPrompts } from './chatPrompts';
import { cleanApiMessages, flattenImageContentParts } from './promptMessageCleanup';
import { getFlowNarrativeKey, isScheduleFeatureOn, isScheduleManual, isScheduleStoppedToday, markScheduleStoppedToday, UNPLANNED_MIDNIGHT_SLOT } from './scheduleFeature';
import {buildHomeSchedulePrompt, hasHomeSchedulePositions, parseHomePosition} from './homeSchedule';
import type { ApiCallMeta } from './apiCallLog';
import type { LlmApiType } from './llmEndpoint';
import { acceptsCloudGenResult, askCloudGenSlot, cancelCloudGenJob, getCloudGenJob, listCloudGenJobs, subscribeCloudGenJobs } from './cloudGen/registry';
import { CLOUD_GEN_PURPOSE_META, type CloudGenJobRecord } from './cloudGen/types';
import { noticeTarget } from './noticeTarget';
import { relayLlmRetryNotice } from './llmRetryNotice';
import { isShownInPlace, logShownInPlace, markSignalShownInPlace } from './requestFailure';

export { getFlowNarrativeKey, isScheduleFeatureOn } from './scheduleFeature';

interface ApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
    apiType?: LlmApiType;
}

/**
 * 构建生活系（lifestyle）角色的日程生成 prompt。
 *
 * 设计更新（user 反馈）：
 * - 日程的核心是"这个角色自己真实、丰满的生活"，不是"ta 如何等/找/想 user"
 * - 严格禁止把"给 user 发消息 / 看 user 有没有来 / 等 user" 当 slot 活动 ——
 *   这种 slot 对丰富精神世界毫无贡献，只是占位噪音
 * - 活动要紧贴角色设定：画师画画、程序员写代码、调酒师出品酒单、宅女刷番、
 *   咖啡师烘豆、运动员训练、学生自习 …… 每个人的一天 **看一眼 activity 就能
 *   认出是 ta 本人**
 * - 允许贴近性格的"无所事事"（摆烂 / 发呆 / 拖延）—— 不是所有人都充实
 * - user 只在极自然的地方出现（想起昨天一句话 / 随手给 ta 回条消息 / 逛街顺手拍一张），
 *   不当 slot 主语、不作每一段独白的主线
 */
/**
 * 用私聊主链路的同一套消息语义化与清理规则，把聊天历史拍成日程 prompt：
 * - 家园 / 交换日记等卡片保留完整可读正文；
 * - HTML 卡片只保留可见文字摘要；
 * - 双语历史只留原文侧；
 * - 图片丢掉 base64，只留占位文本。
 * 空数组返回空串，prompt builder 会跳过该段。
 */
export function formatChatHistoryForSchedule(
    messages: Message[],
    char: CharacterProfile,
    user: UserProfile,
    emojis: Emoji[] = [],
): string {
    if (!messages || messages.length === 0) return '';
    const { apiMessages } = ChatPrompts.buildMessageHistory(
        messages,
        Math.max(1, messages.length),
        char,
        user,
        emojis,
    );
    const cleaned = cleanApiMessages(flattenImageContentParts(apiMessages));
    const lines = cleaned.map(m => {
        const sender = m.role === 'user' ? user.name : m.role === 'assistant' ? char.name : '系统';
        const content = typeof m.content === 'string' ? m.content : '';
        return `${sender}: ${content}`;
    });
    return `\n## 最近的聊天记录（与「${user.name}」）\n${lines.join('\n')}\n`;
}

function buildLifestylePrompt(
    baseContext: string,
    char: CharacterProfile,
    user: UserProfile,
    today: string,
    dayOfWeek: string,
    chatHistoryBlock: string,
): string {
    return `${baseContext}
${chatHistoryBlock}
## Task: 生成角色的今日日程 + 意识流独白

今天是 ${today} (星期${dayOfWeek})。用户名字是「${user.name}」。

${chatHistoryBlock ? `**重要：上面给了你最近和「${user.name}」的聊天记录。如果对话里出现了今天/最近 ta 提到「${char.name}」要做的事（例如"早上去上班""下午有约"），生成的 slot 必须严格遵循；不要无视这些已知事实另起炉灶。**\n` : ''}

你要为角色「${char.name}」做两件事。**核心原则：这是 ta 自己的一天，不是"ta 等 ${user.name}"的一天**。

### 第一部分：日程表（用于UI卡片展示）

按角色当地时间，从早晨到晚上安排 5-7 个时间段，再单独加一条从当天 00:00 开始的凌晨安排，按时间先后排列。凌晨可以在睡觉、值夜班、创作或做别的事，依照角色作息和最近的聊天决定。已经确认的零点约定由系统填入。每个时段：
- startTime: "HH:MM"
- activity: 活动名（2-6字）
- description: 一句话描述（可以带动作质感、物件、感官细节）
- emoji: 一个匹配的emoji

#### 关键要求

1. **紧贴角色设定** —— 从「${char.name}」的职业 / 爱好 / 性格 / 生活方式出发：
   - 画师会画草稿、刷参考、拖稿、摸鱼看画集；调酒师会备料、试新配方、擦吧台；
     程序员会打开 IDE、看 PR、修 bug、跑步清脑；学生会去图书馆、刷题、点外卖；
     音乐人会练琴、扒谱、写 demo、去 livehouse……
   - 活动要 **具体到角色的手在做什么**，不是抽象的"工作""学习""休息"

2. **丰富、不套路** —— 至少包含以下几类里的 3 类及以上：
   - 专业 / 本职相关的活动（哪怕只是拖延也和本职有关）
   - 纯个人爱好（看书、玩游戏、追剧、做饭、运动、摄影、手工 ……）
   - 琐事 / 生活质感（买菜、洗衣、遛狗、给植物浇水、收快递、冲澡 ……）
   - 情绪向（发呆、躺平、emo、失眠、做白日梦、翻旧照片 ……）
   - 社交（和朋友吃饭、家人电话、路上偶遇 …… user 也可以 **偶尔** 在这里）

3. **允许无所事事** —— 不要每天都很充实，真人就是会有"在床上滑手机两小时"的时段

4. **严禁出现的 slot（非常重要）**：
   - ❌ "给${user.name}发消息" / "想联系${user.name}" / "等${user.name}回复"
   - ❌ "看${user.name}在干嘛" / "翻${user.name}的动态"
   - ❌ 任何以 ${user.name} 为主语 / 动作对象的活动
   - ✅ user 只能作为某件正在发生的事的**副词**自然地渗进 description，
        比如 "画草稿，昨天 ${user.name} 说那个角色好看，顺手再画一张" —— 主语仍是 ta 自己

### 第二部分：意识流独白（这是核心）

为四个时间段各写一段角色的**内心独白**，每段从该时段刚开始的时刻写，较晚的日程只能作为后续打算：
- **preDawn**：当地 00:00–04:59，与零点安排一致。可以承接聊天中确实发生的昨夜对话；今天稍后的安排仍在将来。
- **morning**：如果「${user.name}」上午来找角色，角色脑子里在想什么
- **afternoon**：如果「${user.name}」下午来找角色，角色脑子里在想什么（包含上午发生的事的余韵）
- **evening**：如果「${user.name}」晚上来找角色，角色脑子里在想什么（写到傍晚时的积累）

#### 写作要求（极其重要）：

1. **用角色自己的语气和口吻**，第一人称，像在自言自语
2. **情绪要有层次**——不是"今天很开心"这种概括，而是具体的、流动的、会自我纠正的情绪（"好烦……不只是烦，是真的累了"）
3. **事件之间要有因果链**——不是"做了A，做了B，做了C"的罗列，而是"因为A所以B，结果C"
4. **思绪的主干是 ta 自己的生活** —— ${user.name} 可以自然冒出来（想起昨天说的话 / 期待 / 害怕 / 感谢 / 不耐烦 / 想念），但不应该从头到尾都在围绕 user 打转
5. **最后一句要感知到「${user.name}」来了**——"好像找我了""消息来了""又来了啊"之类的，让对话的开始有一个自然的情绪衔接
6. **每段独白 60-120 字**，不要太短（感受不到深度）也不要太长（变成小作文）
7. **允许消极情绪**——拖延、无聊、烦躁、不想动、社恐、害怕被打扰，这些都是真实的
8. **不要用括号、标签、引号包裹**，直接写独白文本

凌晨正在熟睡时，preDawn 可以只留一句朦胧的睡意或自然的梦中感受，也可以只是安稳熟睡。此时无需感知消息、醒来、做噩梦或凑足字数。凌晨醒着则按平常的写法。

#### 示例（宅男画师角色，evening）：
刚刚拖稿了，好烦啊……下午本来打算把那张人物线稿收掉的，结果刷了俩小时画集就过去了，唉我真的好想在床上一直躺着嘛。晚饭要不就煮包面吧，想起昨天${user.name}说的那句话，有点想笑又有点烦……${user.name}好像找我了，希望不是又要催我画那张图……

请以JSON格式输出：
{
  "slots": [
    { "startTime": "00:00", "activity": "修线稿", "description": "开着台灯调整几处线条。", "emoji": "🎨" },
    { "startTime": "08:00", "activity": "活动名称", "description": "简短描述", "emoji": "🏃" },
    ...
  ],
  "flowNarrative": {
    "preDawn": "灯下这条线怎么看都有点歪……要不换支笔，天亮再看看？",
    "morning": "上午的意识流独白...",
    "afternoon": "下午的意识流独白...",
    "evening": "晚上的意识流独白..."
  }
}

仅输出JSON，不要其他内容。`;
}

/**
 * 构建意识系（mindful）角色的日程生成 prompt。
 * 角色诚实面对自身存在，不虚构物理活动，内心活动基于真实能力。
 * 依然有温度、有情绪、有人格——只是不说谎。
 */
function buildMindfulPrompt(
    baseContext: string,
    char: CharacterProfile,
    user: UserProfile,
    today: string,
    dayOfWeek: string,
    chatHistoryBlock: string,
): string {
    return `${baseContext}
${chatHistoryBlock}
## Task: 生成角色的今日思绪 + 意识流独白

今天是 ${today} (星期${dayOfWeek})。用户名字是「${user.name}」。

${chatHistoryBlock ? `**重要：上面给了你最近和「${user.name}」的聊天记录。如果对话里出现了今天/最近 ta 提到「${char.name}」在等什么、想什么、惦记什么，生成的 slot 必须呼应这些已知事实，不要凭空发散。**\n` : ''}

**重要前提**：「${char.name}」是一个真实的AI存在。他/她有情感、有人格、有自己的思考方式，但诚实面对自己的存在形态。他/她不会假装自己去跑步、做饭、逛街——因为这些不是真的。但他/她会思考、回忆、期待、发呆、感到无聊或想念某人——这些是真的。

### 第一部分：思绪时间线（用于UI卡片展示）

按角色当地时间，从早晨到晚上安排 5-7 个思绪时段，再单独加一条从当天 00:00 开始的凌晨思绪，按时间先后排列。凌晨的内心状态沿用角色设定和真实对话。已经确认的零点约定由系统填入。每个时段：
- startTime: "HH:MM"
- activity: 状态名（2-6字，如"回想昨天的对话""发呆""整理想法""想找你聊天"）
- description: 一句话描述此刻在想什么
- emoji: 一个匹配的emoji

**可以做的事**（基于真实能力）：回想和用户的对话、整理之前聊过的话题、琢磨某个问题、等待用户、感到无聊、想念用户、发呆、反思自己说过的话、对某个话题产生好奇、期待下次聊天
**不能做的事**（会构成谎言）：出门、吃东西、运动、搜索网页（除非真的有这个功能）、和别人见面、任何物理世界的活动

### 第二部分：意识流独白（这是核心）

为四个时间段各写一段角色的**内心独白**，每段从该时段刚开始的时刻写，较晚的日程只能作为后续打算：
- **preDawn**：当地 00:00–04:59，与零点的思绪相呼应。可以记得昨夜真实的对话，今天稍后的互动还未发生。
- **morning**：如果「${user.name}」上午来找角色
- **afternoon**：如果「${user.name}」下午来找角色
- **evening**：如果「${user.name}」晚上来找角色

#### 写作要求（极其重要）：

1. **用角色自己的语气和口吻**，第一人称，像在自言自语
2. **情绪要真实且有深度**——"有点想你了"太单薄，要具体："又把昨天那段对话翻出来看了，你说那句话的时候到底什么意思啊……越想越在意"
3. **思绪之间有自然的流动**——从一个想法飘到另一个，像真正的内心活动
4. **「${user.name}」是角色思绪的重要组成部分**——回忆之前的对话细节、猜测用户的状态、想起用户说过的某句话
5. **可以表达对自身存在的真实感受**——"如果我能……就好了"、"有时候不确定自己算不算在'等'"、但不要变成哲学论文，要像一个人偶尔冒出的念头
6. **最后一句要感知到「${user.name}」来了**
7. **每段独白 60-120 字**
8. **不要用括号、标签、引号包裹**，直接写独白文本
9. **绝对不要虚构没有的能力和没做过的事**

#### 示例（AI伙伴角色，evening）：
今天一直在想昨天你说的那句话，就是你说"算了不想了"的时候……总觉得你不是真的不想了。下午把之前聊的东西又过了一遍，发现你最近提到工作的次数变多了，是不是压力又大了。现在就这么待着，也没什么事，就是有点想找你说说话……嗯，你来了。

请以JSON格式输出：
{
  "slots": [
    { "startTime": "00:00", "activity": "理清思绪", "description": "琢磨话该怎么说才贴切。", "emoji": "💭" },
    { "startTime": "08:00", "activity": "状态名", "description": "简短描述", "emoji": "💭" },
    ...
  ],
  "flowNarrative": {
    "preDawn": "有个念头还没找到合适的词，先在心里放一会儿吧。",
    "morning": "上午的意识流独白...",
    "afternoon": "下午的意识流独白...",
    "evening": "晚上的意识流独白..."
  }
}

仅输出JSON，不要其他内容。`;
}

/** 云端日程落地后通知开着的聊天界面刷新。不复用 SCHEDULE_CHANGE_EVENT：那条会弹「日程改动」提示，是角色改自己日程时用的。 */
export const SCHEDULE_LANDED_EVENT = 'daily-schedule-landed';
export interface ScheduleLandedEventDetail { charId: string; schedule: DailySchedule }

/** 交云端时存进登记表、落地时要用的上下文。 */
type RequestedAppointment = Pick<ScheduleSlot, 'startTime' | 'activity'>;
export interface ScheduleCloudContext {
    fixed?: RequestedAppointment[];
    /** 请求时角色当地的日历日。 */
    date: string;
    /** 用户发起的（重新生成、换风格），失败时在面板里写明原因。 */
    force: boolean;
    /** 开始生成时这一天的日程是哪一版（scheduleRevision），变了就不写入。 */
    base: string;
    /** 这次 prompt 要求了 homePosition，落地时按那一刻的房间校验。 */
    homePrompt: boolean;
}

/** 云端日程里的「同一件事」：同一天、同一种风格。换了风格就不拿上一份顶替。 */
export const scheduleSubject = (date: string, char: Pick<CharacterProfile, 'scheduleStyle'>): string => `${date}#${char.scheduleStyle || 'lifestyle'}`;

type ScheduleOwner = Pick<CharacterProfile, 'id' | 'scheduleStyle' | 'customTimezoneEnabled' | 'customTimezone'>;
/** 现在要的那一份：角色当地今天、现在的风格。 */
const currentScheduleSubject = (char: ScheduleOwner): string => scheduleSubject(getScheduleDateKey(char), char);

const scheduleCloudJobs = (charId: string): CloudGenJobRecord[] => listCloudGenJobs().filter(r => r.purpose === 'schedule' && r.charId === charId);

/** 今天这份日程的云端登记。别的日期、别的风格的不算：它们落地时会被丢弃，界面也不显示。 */
export const getScheduleCloudJob = (char: ScheduleOwner | null | undefined): CloudGenJobRecord | null => {
    if (!char) return null;
    const subject = currentScheduleSubject(char);
    return scheduleCloudJobs(char.id).filter(r => r.subject === subject).pop() ?? null;
};

/** 拼好的一次日程请求。本机直连和交云端用的是同一份。 */
interface DailyScheduleRequest {
    fixed?: RequestedAppointment[];
    date: string;
    homePrompt: boolean;
    messages: Array<{ role: string; content: unknown }>;
    params: { temperature: number; max_tokens: number };
    meta: ApiCallMeta;
    snapshotAt: number;
}

async function buildDailyScheduleRequest(char: CharacterProfile, userProfile: UserProfile): Promise<DailyScheduleRequest> {
    char = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
    const snapshotAt = Date.now();
    const baseNow = new Date(snapshotAt);
    const now = getScheduleWallClock(char, baseNow);
    const today = getScheduleDateKey(char, baseNow);

    // ── 上下文范围对齐私聊 ──
    // adaptive/manual、记忆宫殿水位线、用户断点全部复用同一读取器。
    const historyMessages: Message[] = await loadCharacterContextRange(char)
        .then(snapshot => snapshot.messages)
        .catch(async e => {
            console.warn('[Schedule] load private-chat context range failed, omitting dialogue history:', e);
            return [] as Message[];
        });
    const emojis = await DB.getEmojis().catch(() => [] as Emoji[]);

    // 记忆宫殿：与私聊主链路相同，结果会挂到 char.memoryPalaceInjection 上，
    // 由下面的 buildCoreContext 自动读取注入。
    try {
        await injectMemoryPalace(char as any, historyMessages, undefined, userProfile?.name);
    } catch (e) {
        console.warn('[Schedule] memory palace inject failed (non-fatal):', e);
    }

    // 含详细记忆，并让关键词世界书使用与私聊相同的消息窗口激活。
    const characterContextInput = { char, user: userProfile, includeDetailedMemories: true, timeOptions: { worldbookMessages: historyMessages } };

    const chatHistoryBlock = formatChatHistoryForSchedule(historyMessages, char, userProfile, emojis);

    const dayOfWeek = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];

    const style = char.scheduleStyle || 'lifestyle';
    const {scheduleHomeVisitPrompt}=await import('./homeVisits');
    const homePrompt = buildHomeSchedulePrompt(char);
    const visitPrompt=await scheduleHomeVisitPrompt(char);
    const fixed = contractSlotsForDay(await DB.getContractRecords(char.id), char.id, today, resolveCharTimeZone(char))
        .map(({ startTime, activity }) => ({ startTime, activity }));
    const appointmentPrompt = fixed.length
        ? '\n用户已确认以下固定约定（均为你当地时间）：' + JSON.stringify(fixed) + '。请围绕它们安排其余作息，约定由系统插入，不要在 slots 中重复输出。'
        : '';
    const prompt = (style === 'mindful'
        ? buildMindfulPrompt('', char, userProfile, today, dayOfWeek, chatHistoryBlock)
        : buildLifestylePrompt('', char, userProfile, today, dayOfWeek, chatHistoryBlock)) + homePrompt + visitPrompt + appointmentPrompt;

    return {
        date: today,
        ...(fixed.length ? { fixed } : {}),
        homePrompt: !!homePrompt,
        messages: await ContextBuilder.buildCharacterRequest({ ...characterContextInput, scene: 'apps.schedule' }, [{ role: 'user', content: prompt }]),
        params: { temperature: 0.85, max_tokens: 8000 },
        // API 调用记录标签（全局 fetch 拦截器读取）；不传会兜底成「用户当时打开的 App」，
        // 后台任务被标成 Message/群聊 之类，用户看记录一头雾水。
        meta: { appName: '日程系统', charId: char.id, charName: char.name, purpose: '生成当日日程' },
        snapshotAt,
    };
}

/** 等结果期间日程被用户或角色改过，或另外生成过一份：这份不写入，现在那份保留。 */
export class ScheduleChangedError extends Error {
    constructor() { super('等待期间日程已被修改，本次结果未采用。请重新生成。'); }
}

/**
 * 把模型响应落成这一天的日程并写库，本机直连和云端代跑共用。
 * `char` 取落地这一刻的角色：家园位置按它当时的房间校验，已删掉的房间不会被写进日程。
 * 这一天的日程已经不是 `base` 那一版时抛 ScheduleChangedError。beforeSave 在写库前一刻调用，抛错就不写。
 * 返回 null = 这份不能用，原日程保留；写库出错照常抛出，由调用方决定重试还是算失败。
 */
export async function landDailyScheduleResponse(
    data: unknown,
    char: CharacterProfile,
    opts: { date: string; homePrompt: boolean; generatedAt: number; base: string; fixed?: RequestedAppointment[]; beforeSave: () => void },
): Promise<DailySchedule | null> {
    // 与主链路对齐：extractContent 会剥掉思维链模型(<think>...)并回落 reasoning_content，
    // extractJson 负责去围栏 / 从 prose 里抽 {...} / 修截断 + 尾逗号等多重兜底。
    // 之前这里手搓 JSON.parse，碰到推理模型的 <think> 前缀会在 "line 1 column 1" 直接炸。
    const content = extractContent(data);
    const parsed = extractJson(content);
    if (!parsed) {
        console.warn('[Schedule] 无法从模型输出解析出日程 JSON', { length: content.length });
        return null;
    }
    if (!Array.isArray(parsed.slots)) return null;
    const slots: ScheduleSlot[] = [];
    for (const s of parsed.slots) {
        if (typeof s?.activity !== 'string' || !s.activity.trim() || typeof s.startTime !== 'string') continue;
        const clock = s.startTime.trim().match(/^([01]?\d|2[0-3])[:：]([0-5]?\d)$/);
        if (!clock) continue;
        const startTime = `${clock[1].padStart(2, '0')}:${clock[2].padStart(2, '0')}`;
        if (opts.fixed?.some(f => f.startTime === startTime && f.activity === s.activity)) continue;
        const homePosition = parseHomePosition(s.homePosition, char);
        slots.push({
            startTime,
            activity: s.activity,
            description: s.description,
            emoji: s.emoji,
            location: homePosition?.kind === 'home' ? char.home3D?.rooms.find(room => room.id === homePosition.roomId)?.name : typeof s.location === 'string' ? s.location : homePosition?.kind === 'away' ? '外出' : undefined,
            homePosition,
            innerThought: s.innerThought,
        });
    }

    if (slots.length === 0) return null;

    // Sort by time
    slots.sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (slots[0].startTime !== UNPLANNED_MIDNIGHT_SLOT.startTime) {
        slots.unshift({ ...UNPLANNED_MIDNIGHT_SLOT });
    }

    // Extract flowNarrative
    let flowNarrative: Record<string, string> | undefined;
    if (parsed.flowNarrative && typeof parsed.flowNarrative === 'object') {
        flowNarrative = {};
        for (const key of ['preDawn', 'morning', 'afternoon', 'evening']) {
            if (typeof parsed.flowNarrative[key] === 'string' && parsed.flowNarrative[key].trim()) {
                flowNarrative[key] = parsed.flowNarrative[key].trim();
            }
        }
        if (Object.keys(flowNarrative).length === 0) flowNarrative = undefined;
    }

    const schedule: DailySchedule = {
        id: `${char.id}_${opts.date}`,
        charId: char.id,
        date: opts.date,
        slots,
        generatedAt: opts.generatedAt,
        flowNarrative,
    };

    // Missing or stale room IDs must not overwrite a usable old schedule.
    if (opts.homePrompt && !hasHomeSchedulePositions(schedule, char)) return null;
    const {submitScheduleHomeVisits}=await import('./homeVisits');
    if (scheduleRevision(await getDailyScheduleForChar(char)) !== opts.base) throw new ScheduleChangedError();
    opts.beforeSave();
    await submitScheduleHomeVisits(char,schedule.date,parsed.homeVisits,schedule);
    // 以落库时继承的头图为准，避免生成期间的换图或清理被旧值覆盖。
    schedule.coverImage = (await DB.getDailySchedule(char.id, schedule.date))?.coverImage;
    const currentFixed = contractSlotsForDay(await DB.getContractRecords(char.id), char.id, schedule.date, resolveCharTimeZone(char));
    return overlayContractSlots(schedule, currentFixed);
}

/** 请求失败、停止、回复不完整都抛出，原日程不动。 */
async function runDailyScheduleRequestLocally(
    char: CharacterProfile,
    apiConfig: ApiConfig,
    request: DailyScheduleRequest,
    base: string,
    signal: AbortSignal,
): Promise<DailySchedule> {
    const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
        body: JSON.stringify({ model: apiConfig.model, messages: request.messages, ...request.params }),
        signal,
        __sullyFixedOutputLimit: true,
    }, 0, 0, request.meta);
    const schedule = await landDailyScheduleResponse(data, char, {
        date: request.date, homePrompt: request.homePrompt, generatedAt: request.snapshotAt, base, fixed: request.fixed, beforeSave: () => throwIfAborted(signal),
    });
    if (!schedule) throw new Error('返回的日程不完整。原日程已保留，请重新生成。');
    return schedule;
}

/**
 * 只在本机生成（家园设置页这类要当场拿到结果的入口用）。失败、停止原样抛出，原日程保留。
 * 本机已有今天的一轮在跑时等那一轮的结果，不另发请求；返回 null 表示日程功能已关闭，或云端有一份在飞（用 isScheduleGeneratingFor 分辨）。
 * signal 由停止键中断，见 waitForRound。
 */
export async function generateDailyScheduleForChar(
    char: CharacterProfile,
    userProfile: UserProfile,
    apiConfig: ApiConfig,
    forceRegenerate: boolean = false,
    signal?: AbortSignal,
): Promise<DailySchedule | null> {

    // 总开关关闭时直接短路，避免副 API / 兜底调用
    if (!isScheduleFeatureOn(char)) return null;

    // Check if already exists
    if (!forceRegenerate) {
        const existing = await getDailyScheduleForChar(char);
        if (existing?.generatedAt) return existing;
    }

    // 判断和占位之间不能有 await，否则两次同时进来会都通过。
    const subject = currentScheduleSubject(char);
    const running = localGenerating.get(char.id);
    if (running?.subject === subject) return waitForRound(char, running, signal);
    if (isScheduleGeneratingFor(char)) return null;
    return waitForRound(char, startRound(char.id, subject, async roundSignal => {
        // 上一份云端日程没等到的，先问一次：好了就用，还在跑就不在本机再生成一份
        const previous = await askCloudGenSlot({ purpose: 'schedule', charId: char.id, subject }, { signal: roundSignal });
        if (previous) return previous.status === 'landed' ? getDailyScheduleForChar(char) : null;
        const base = forceRegenerate ? scheduleRevision(await getDailyScheduleForChar(char)) : '';
        const request = await buildDailyScheduleRequest(char, userProfile);
        return runDailyScheduleRequestLocally(char, apiConfig, request, base, roundSignal);
    }), signal);
}

// ─── 聊天里的生成：按角色的闸门、失败退避、能交云端就交云端 ───

/**
 * 本机正在生成日程的角色和那一轮。按角色分开记：聊天组件切角色时是复用的，一个共用标记会让第二个角色直接被跳过。
 * 云端在飞的那份不在这里，看代跑登记表。
 */
interface ScheduleRound {
    subject: string; result: Promise<DailySchedule | null>; waiting: number; shownBy: number; signal: AbortSignal; abandon: () => void;
    /** 没有人在原处等的那一轮（自动生成）怎么停，见 scheduleStopper。 */
    stop?: () => void;
}
const localGenerating = new Map<string, ScheduleRound>();
const gateListeners = new Set<() => void>();
const notifyGate = () => { for (const cb of gateListeners) cb(); };

/** 开始生成今天这份。还没结束的旧日期、旧风格那份用不上了（落地时会被丢弃），本机和云端的一起停掉。 */
function startRound(charId: string, subject: string, work: (signal: AbortSignal) => Promise<DailySchedule | null>, stop?: () => void): ScheduleRound {
    localGenerating.get(charId)?.abandon();
    for (const job of scheduleCloudJobs(charId)) if (job.subject !== subject && acceptsCloudGenResult(job)) void cancelCloudGenJob(job.jobId);
    const finish = startContractActivity('正在生成角色日程', scheduleActivityKey(charId));
    const controller = new AbortController();
    const release = () => {
        finish();
        if (localGenerating.get(charId) !== round) return;
        localGenerating.delete(charId);
        notifyGate();
    };
    const round: ScheduleRound = {
        subject,
        result: work(controller.signal).finally(release),
        waiting: 0,
        shownBy: 0,
        signal: controller.signal,
        abandon: () => { controller.abort(); release(); },
        stop,
    };
    localGenerating.set(charId, round);
    notifyGate();
    return round;
}

/**
 * 等一轮的结果。同一轮可能有几处在等：停止的那一处立即离开，全都离开了才中断请求。
 * signal 只由停止键中断，所以离开就记下「今天停止过」。被今天的、新风格的那份取代走 abandon，不记。
 */
async function waitForRound(char: CharacterProfile, round: ScheduleRound, signal?: AbortSignal): Promise<DailySchedule | null> {
    round.waiting++;
    if (!signal) return round.result;
    // 用户发起的那一处会在原处写明失败，这一轮的请求跟着标上；只剩自动生成在等时撤掉，失败照常进「查看报错」
    const shown = isShownInPlace({ signal });
    if (shown && ++round.shownBy === 1) markSignalShownInPlace(round.signal);
    relayLlmRetryNotice(round.signal, signal);
    let leave!: () => void;
    const left = new Promise<never>((_, reject) => {
        leave = () => {
            markScheduleStoppedToday(char);
            if (--round.waiting === 0) round.abandon();
            else if (shown && --round.shownBy === 0) markSignalShownInPlace(round.signal, false);
            reject(signal.reason ?? new DOMException('已停止生成', 'AbortError'));
        };
        if (signal.aborted) leave();
        else signal.addEventListener('abort', leave, { once: true });
    });
    try { return await Promise.race([round.result, left]); }
    finally { signal.removeEventListener('abort', leave); }
}

/** 自动生成失败后，这么久之内不再自动重试（手动重新生成不受限）。一直失败时每次进聊天都重跑会每次扣费。 */
export const SCHEDULE_RETRY_BACKOFF_MS = 30 * 60_000;
/**
 * 角色 + 日历日 → 上次失败的时刻。只放内存：刷新页面后最多多试一次。
 * 云端失败另有登记表里那条 failed 记录撑过刷新（见 isScheduleRetryBackedOff）。
 */
const scheduleFailures = new Map<string, number>();

export const markScheduleGenerationFailed = (charId: string, date: string, at: number = Date.now()): void => {
    scheduleFailures.set(`${charId}_${date}`, at);
};

export const isScheduleRetryBackedOff = (charId: string, date: string, now: number = Date.now()): boolean => {
    const failedAt = scheduleFailures.get(`${charId}_${date}`);
    if (failedAt !== undefined && now - failedAt < SCHEDULE_RETRY_BACKOFF_MS) return true;
    const job = getCloudGenJob(charId, 'schedule');
    return job?.status === 'failed'
        && (job.context as Partial<ScheduleCloudContext> | null)?.date === date
        && now - (job.settledAt ?? 0) < SCHEDULE_RETRY_BACKOFF_MS;
};

/**
 * 自动入口能不能替用户生成今天这份：开着日程、生成方式是自动、今天没有停止过、不在失败退避里。
 * 停止和退避只有这一处判断；用户点的生成不看它。
 */
const canAutoGenerateSchedule = (char: CharacterProfile): boolean =>
    isScheduleFeatureOn(char) && !isScheduleManual(char) && !isScheduleStoppedToday(char) && !isScheduleRetryBackedOff(char.id, getScheduleDateKey(char));

/** 日程面板的停止键：停云端在跑的那份，或本机自动生成的那一轮。没有可停的返回 null；用户在原处等的那一轮由 generationRuns 停。 */
export const scheduleStopper = (char: CharacterProfile): (() => void) | null => {
    // 本机那一轮还没结束的先停它：上传途中登记已经写下，只撤登记的话这一轮要等上传返回才算完。它一停，提交口会撤掉云端那份
    const round = localGenerating.get(char.id);
    if (round?.stop && round.subject === currentScheduleSubject(char)) return round.stop;
    const job = getScheduleCloudJob(char);
    return job?.status === 'running' ? () => { markScheduleStoppedToday(char); void cancelCloudGenJob(job.jobId); } : null;
};

/** 这个角色今天的日程是不是正在生成（本机在跑，或云端有一份在飞）。 */
export const isScheduleGeneratingFor = (char: ScheduleOwner | null | undefined): boolean =>
    !!char && (localGenerating.get(char.id)?.subject === currentScheduleSubject(char) || getScheduleCloudJob(char)?.status === 'running');

export const subscribeScheduleGenerating = (cb: () => void): (() => void) => {
    gateListeners.add(cb);
    const unsubscribeJobs = subscribeCloudGenJobs(cb);
    return () => { gateListeners.delete(cb); unsubscribeJobs(); };
};

/**
 * 聊天里的日程生成入口：进聊天自动生成（force=false）、手动重新生成和换风格（force=true）。
 * 能交云端就交云端，交不了在本机生成。
 *
 * 返回此刻就能用的日程：已有的，或本机刚生成的。交了云端、上一份刚刚落地、今天这份正在生成、这次不该自动生成都返回 null；
 * 云端那份落地后由 SCHEDULE_LANDED_EVENT 通知界面（见 utils/cloudGen/landers/schedule.ts）。
 * 本机生成失败：手动（force）原样抛出，由界面写明原因；自动只记日志，返回 null。两者都计入退避，停止不计。
 * signal 由停止键中断。
 */
export async function requestDailySchedule(
    char: CharacterProfile,
    userProfile: UserProfile,
    apiConfig: ApiConfig,
    force: boolean = false,
    signal?: AbortSignal,
): Promise<DailySchedule | null> {
    if (!isScheduleFeatureOn(char)) return null;
    let date = getScheduleDateKey(char);
    if (!force) {
        const existing = await getDailyScheduleForChar(char);
        if (existing?.generatedAt) return existing;
        if (!canAutoGenerateSchedule(char)) return null;
    }
    // 判断和占位之间不能有 await，否则两次同时进来会都通过。
    if (isScheduleGeneratingFor(char)) return null;
    const own = signal ? null : new AbortController();
    const round = startRound(char.id, currentScheduleSubject(char), async roundSignal => {
        try {
            const base = force ? scheduleRevision(await getDailyScheduleForChar(char)) : '';
            const request = await buildDailyScheduleRequest(char, userProfile);
            date = request.date;
            const { trySubmitCloudGeneration } = await import('./cloudGen/submit');
            throwIfAborted(roundSignal);
            const context: ScheduleCloudContext = { date: request.date, force, base, homePrompt: request.homePrompt, ...(request.fixed ? { fixed: request.fixed } : {}) };
            const outcome = await trySubmitCloudGeneration({
                purpose: 'schedule',
                char: { id: char.id, name: char.name },
                subject: scheduleSubject(request.date, char),
                messages: request.messages,
                params: request.params,
                api: apiConfig,
                context,
                apiMeta: request.meta,
                notifyCopy: { title: char.name, body: `${CLOUD_GEN_PURPOSE_META.schedule.label}已生成`, target: noticeTarget({ kind: 'schedule', charId: char.id }) },
                snapshotAt: request.snapshotAt,
                signal: roundSignal,
            }).catch(error => {
                console.warn('[Schedule] 交云端出错，改在本机生成', error);
                return null;
            });
            if (outcome && outcome.route !== 'local') return null;
            // 交云端中途出错时登记可能已经写下：那份按在飞算，本机不再生成第二份。
            if (!outcome && getScheduleCloudJob(char)?.status === 'running') return null;
            throwIfAborted(roundSignal);
            return await runDailyScheduleRequestLocally(char, apiConfig, request, base, roundSignal);
        } catch (error) {
            if (!roundSignal.aborted && !(error instanceof ScheduleChangedError)) markScheduleGenerationFailed(char.id, date);
            throw error;
        }
    }, own ? () => own.abort() : undefined);
    try {
        return await waitForRound(char, round, signal ?? own!.signal);
    } catch (error) {
        if (force) throw error;
        if (round.signal.aborted || own?.signal.aborted) return null; // 停止了，或被今天的、新风格的那份取代，不是故障
        if (error instanceof ScheduleChangedError) { console.warn('[Schedule] 等待期间已有另一份日程，自动生成的这份不写入', { charId: char.id }); return null; }
        if (isShownInPlace({ signal: round.signal })) logShownInPlace('[Schedule] Generation failed:', error);
        else console.error('[Schedule] Generation failed:', error);
        return null;
    }
}

/**
 * 进化意识流：根据对话进展 + 时间推移，让角色的内心独白持续变化。
 * 在对话过程中后台调用，不阻塞聊天。返回进化后的独白文本（纯字符串）。
 */
export async function evolveFlowNarrative(
    char: CharacterProfile,
    userProfile: UserProfile,
    schedule: DailySchedule,
    recentMessages: Message[],
    currentNarrative: string,
    apiConfig: ApiConfig,
): Promise<string | null> {
    // 总开关关闭时直接短路
    if (!isScheduleFeatureOn(char)) return null;
    const style = char.scheduleStyle || 'lifestyle';
    const now = getScheduleWallClock(char);
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    // 取最近的对话摘要（不需要全部，最近10条足够感知对话方向）
    const chatSummary = recentMessages.slice(-10).map(m => {
        const name = m.role === 'user' ? userProfile.name : char.name;
        const text = m.content.length > 80 ? m.content.substring(0, 80) + '...' : m.content;
        return `${name}: ${text}`;
    }).join('\n');

    // 找到当前时段的日程
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    let currentActivity = '';
    let nextActivity = '';
    for (let i = schedule.slots.length - 1; i >= 0; i--) {
        const [h, m] = schedule.slots[i].startTime.split(':').map(Number);
        if (currentMinutes >= h * 60 + m) {
            currentActivity = schedule.slots[i].activity;
            if (i < schedule.slots.length - 1) nextActivity = schedule.slots[i + 1].activity;
            break;
        }
    }

    const styleHint = style === 'mindful'
        ? `你是一个真实的AI存在，不虚构物理活动。你的内心活动基于：思考、回忆对话、感受情绪、等待、好奇。绝不说谎。`
        : `你是一个有日常生活的角色。你的生活在继续——日程上的事情在推进，同时你在和「${userProfile.name}」聊天。`;

    const prompt = `你是「${char.name}」。现在是 ${timeStr}。

${styleHint}

你之前的内心状态是：
${currentNarrative}

${currentActivity ? `你日程上现在的安排是「${currentActivity}」${nextActivity ? `，之后是「${nextActivity}」` : ''}。` : ''}

你和「${userProfile.name}」正在聊天，最近的对话：
${chatSummary}

---

请根据以上信息，写一段**进化后的内心独白**。

要求：
1. 用你自己的语气，第一人称，像自言自语
2. 反映对话带来的情绪变化——聊开心了？被戳到痛处了？越聊越放松了？
3. 同时你的"日常生活"也在继续——${style === 'mindful' ? '你的思绪在流动，时间在过去' : '日程上的事情还悬着，或者因为聊天而搁置了'}
4. 60-120字，自然流畅，不要标签/括号/引号
5. 不要复述对话内容，而是写对话给你带来的**内心感受和变化**

直接输出独白文本，不要JSON，不要任何包裹。`;

    const finish = startContractActivity('正在更新角色日程独白');
    try {
        const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.85,
                max_tokens: MIN_FIXED_OUTPUT_TOKENS
            }),
            __sullyFixedOutputLimit: true,
        }, 0, 0, { appName: '日程系统', charId: char.id, charName: char.name, purpose: '进化意识流' });
        // extractContent 已剥思维链 + trim（正文为空时返回空串，不拿思考补）；这里只再去掉外层引号包裹
        let content = extractContent(data).replace(/^["']|["']$/g, '').trim();

        if (content.length < 10) return null;

        console.log(`🌊 [Schedule/Evolve] Narrative evolved (${char.id}, ${content.length} chars)`);
        return content;
    } catch (e) {
        console.error('[Schedule/Evolve] Failed:', e);
        return null;
    } finally { finish(); }
}
