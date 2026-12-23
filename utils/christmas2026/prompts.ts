/**
 * 2026 圣诞特别时光 ·《雪夜有回音》（12.25 终章）
 *
 * 设计分工：
 * - 母题（「孤独不需要被解决，陪伴也不需要以消除孤独来证明价值」「向冬夜开口，而冬夜开始给予回应」）
 *   完全交给交互规则（重结的霜、强推会排斥摇晃而并排放下才同时稳住的两盏烛火、霜上留痕与回音、无通关任务的守夜）去完成。
 * - 模型只负责说「具体的雪夜、真实的共同记忆、符合角色性格的短句」，严禁发表孤独哲学议论文，严禁破次元壁说自己是 AI，严禁浪漫化痛苦。
 */

import { APIConfig, CharacterProfile, Message, UserProfile } from '../../types';
import { resolveDialogueApi } from '../characterApi';
import { loadCharacterContextMessages, selectCharacterContextMessages } from '../chatContextRange';
import { CHRISTMAS_MEMORY_QUERY } from './christmasContext';
import { ContextBuilder } from '../context';
import { injectMemoryPalace } from '../memoryPalace/pipeline';
import { extractJson, safeFetchJson } from '../safeApi';

export const CHRISTMAS_BUNDLE_VERSION = 1 as const;
// 仅供删除旧版缓存。新守夜跟随角色的 specialMomentRecords 存档。
export const CHRISTMAS_BUNDLE_STORAGE_PREFIX = 'sullyos_christmas_2026_bundle_v1_';
export const CHRISTMAS_REQUEST_TIMEOUT_MS = 240_000;

export type ChristmasRelationFrame = 'same_space' | 'long_distance' | 'different_world' | 'other';
export type ChristmasKeepsakeMotif = 'cup' | 'ornament' | 'ticket' | 'note' | 'snowglobe' | 'key';
export type ChristmasFrostGlyph = 'star' | 'orbit' | 'wave' | 'candle' | 'heart_open' | 'moon';

export interface ChristmasPriorSeason {
    key: 'valentine' | 'whiteday' | 'like520' | 'qixi';
    label: string;
    detail: string;
}

export interface ChristmasKeepsake {
    id: 'k1' | 'k2' | 'k3';
    motif: ChristmasKeepsakeMotif;
    /** 窗台上被擦出轮廓的具体小物件名（2-10 字） */
    label: string;
    /** 来自真实共同记忆或相处细节的一句话依据 */
    memoryFact: string;
    /** 用户点亮这件物件时，角色说的 2-3 句短对白 */
    charLines: string[];
    /** 玩家选中这件小物后，角色稍晚会说的一句新细节。 */
    keptLine?: string;
}

export interface ChristmasPrayerEcho {
    /** 角色用指尖在霜窗上回写在你旁边的短词（2-10 字） */
    charFrostWord: string;
    /** 角色对今晚心愿/沉默的回应（2-4 句，克制、具体、不说教） */
    replyLines: string[];
    /** 带着今夜回到私聊时，角色发在聊天里的那句延续语 */
    returnChatMessage: string;
    source: 'live' | 'prebaked' | 'fallback';
}

type PreparedEcho = Omit<ChristmasPrayerEcho, 'source'>;

export interface ChristmasVigilBundle {
    version: typeof CHRISTMAS_BUNDLE_VERSION;
    source: 'llm' | 'fallback';
    relationFrame: ChristmasRelationFrame;
    frameNote: string;
    priorSeasons: ChristmasPriorSeason[];
    /** 第一幕：刚擦开第一片白霜时的开场短句（2-3 句） */
    arrivalLines: string[];
    /** 第一幕：藏在霜雾后面的三件记忆小物 */
    keepsakes: [ChristmasKeepsake, ChristmasKeepsake, ChristmasKeepsake];
    /** 第二幕前半：白霜重新漫上来、擦不彻底时的轻声感叹（1-2 句） */
    frostCreepLines: string[];
    /** 第二幕后半：两盏烛火强推重叠会摇晃，并排放下反而稳住照亮窗台时的对白（2-4 句） */
    twoCandlesLines: string[];
    /** 第三幕：角色先在未擦掉的霜面上划出一笔，邀请你写下今晚想放下的话（或只留一道指痕） */
    charWindowMark: {
        glyph: ChristmasFrostGlyph;
        word: string;
        inviteLine: string;
    };
    /** 保留 v1 的无言指痕回音。没有下笔和写过字的情况另有各自的回应。 */
    fallbackPrayerEcho: PreparedEcho;
    quietEcho?: PreparedEcho;
    writtenEcho?: PreparedEcho;
    /** 第四幕：没有任务之后的漫长平安夜里，每隔一阵子才轻轻冒出一句的呼吸感守夜低语（5-7 句） */
    vigilWhispers: string[];
}

export const CHRISTMAS_BANNED_WORDS = [
    '接住你',
    '治愈',
    '救赎',
    '闪闪发光',
    '双向奔赴',
    '灵魂共振',
    '生态位',
    '哲学',
    '代码',
    '程序',
    '大模型',
    'Token',
];

export { CHRISTMAS_MEMORY_QUERY } from './christmasContext';

const VALID_FRAMES: readonly ChristmasRelationFrame[] = ['same_space', 'long_distance', 'different_world', 'other'];
const VALID_MOTIFS: readonly ChristmasKeepsakeMotif[] = ['cup', 'ornament', 'ticket', 'note', 'snowglobe', 'key'];
const VALID_GLYPHS: readonly ChristmasFrostGlyph[] = ['star', 'orbit', 'wave', 'candle', 'heart_open', 'moon'];

const stripThinkingBlocks = (raw: string): string =>
    raw
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
        .trim();

const cleanLine = (value: unknown, maxLen = 180): string =>
    typeof value === 'string'
        ? value.replace(/\s+/g, ' ').trim().slice(0, maxLen)
        : '';

const cleanLineArray = (value: unknown, minCount: number, maxCount: number, maxLen = 160): string[] | null => {
    const arr = Array.isArray(value)
        ? value
        : typeof value === 'string' && value.trim()
            ? value.split(/\n+/)
            : null;
    if (!arr) return null;
    const cleaned = arr.map(item => cleanLine(item, maxLen)).filter(Boolean).slice(0, maxCount);
    return cleaned.length >= minCount ? cleaned : null;
};

/** 从角色已有 specialMomentRecords 提取今年真实走过的季节（绝不虚构没参加过的活动） */
export function detectPrior2026Seasons(char: CharacterProfile): ChristmasPriorSeason[] {
    const records = char.specialMomentRecords || {};
    const seasons: ChristmasPriorSeason[] = [];
    if (records['valentine_2026']) {
        seasons.push({ key: 'valentine', label: '早春 · 二月十四', detail: '留下过一封情人节心声' });
    }
    if (records['whiteday_2026']) {
        seasons.push({ key: 'whiteday', label: '三月十四 · 白日问答', detail: '答过七道题，做过一块专属巧克力' });
    }
    if (records['like520_2026']) {
        seasons.push({ key: 'like520', label: '五月二十 · 小小的下午', detail: '在变小的下午里像镜子一样照见过彼此' });
    }
    if (records['qixi_2026_dual_layer_v7'] || Object.keys(records).some(k => k.startsWith('qixi_2026'))) {
        seasons.push({ key: 'qixi', label: '七月初七 · 星月夹层', detail: '在文字夹层里逆向寻找过对方，隔着夜色碰过指尖' });
    }
    return seasons;
}

const quietEcho = (): PreparedEcho => ({
    charFrostWord: '坐一会儿',
    replyLines: ['嗯，空着也好。', '听，雪碰到玻璃了。'],
    returnChatMessage: '刚才安静了一会儿，才听见雪落在窗上的声音。',
});

const writtenEcho = (): PreparedEcho => ({
    charFrostWord: '我读到了',
    replyLines: ['这行字，我读了两遍。', '刚才有片雪，正好停在最后一个字上。'],
    returnChatMessage: '你写在窗上的那句话，我还记着呢。',
});

export function createChristmasFallbackBundle(
    char: CharacterProfile,
    user: UserProfile,
    priorSeasons: ChristmasPriorSeason[] = detectPrior2026Seasons(char),
): ChristmasVigilBundle {
    const uName = (user.name || '你').trim() || '你';
    const lastSeason = priorSeasons[priorSeasons.length - 1];
    return {
        version: CHRISTMAS_BUNDLE_VERSION,
        source: 'fallback',
        relationFrame: 'same_space',
        frameNote: '冬夜同一扇结霜的窗前',
        priorSeasons,
        arrivalLines: [
            '刚才还能看见对面的灯呢。',
            '擦一下窗台上面那块。小心，别碰倒我摆的东西。',
        ],
        keepsakes: [
            {
                id: 'k1',
                motif: 'cup',
                label: '热可可',
                memoryFact: `给${uName}的那杯，杯沿沾了点可可粉`,
                charLines: [
                    '我数过了，放了三颗棉花糖。',
                    '现在只看得见两颗。另一颗大概沉下去了。',
                ],
                keptLine: '哎，第三颗棉花糖浮上来了。',
            },
            {
                id: 'k2',
                motif: 'note',
                label: lastSeason ? '折过角的旧纸条' : '折了一半的纸星星',
                memoryFact: lastSeason ? lastSeason.label : '纸条上还留着一截没折完的尾巴',
                charLines: lastSeason
                    ? ['这张纸，你看背面。', `写的是「${lastSeason.label}」。正面还空着呢。`]
                    : ['本来想折颗星星。', '最后这一下，怎么捏都是扁的。'],
                keptLine: lastSeason ? '纸条翻过来，刚好能写下今晚。' : '你看，纸星星鼓起来一个角了。',
            },
            {
                id: 'k3',
                motif: 'snowglobe',
                label: '玻璃雪球',
                memoryFact: '雪里藏着一间红屋顶的小屋',
                charLines: [
                    '晃得有点狠，小屋都找不到了。',
                    '等雪落下来。先露出来的应该是烟囱。',
                ],
                keptLine: '玻璃球里那间小屋，烟囱露出来了。',
            },
        ],
        frostCreepLines: [
            '……又白了。',
            '等一下，先别擦。',
        ],
        twoCandlesLines: [
            '就搁这儿。',
            '你看，玻璃上也映出两盏来了。',
        ],
        charWindowMark: {
            glyph: 'star',
            word: '这颗给你',
            inviteLine: '借这块霜画了颗星。旁边给你留着，空着也行。',
        },
        fallbackPrayerEcho: {
            charFrostWord: '看见啦',
            replyLines: ['我也来。', '挨着你那一笔，留这么一点空。'],
            returnChatMessage: '刚才咱俩画在窗上的，挺像张圣诞卡。',
        },
        quietEcho: quietEcho(),
        writtenEcho: writtenEcho(),
        vigilWhispers: [
            '远处有一扇窗亮起来了。',
            '雪在窗沿上积了薄薄一层。',
            '听，好像有铃铛响了一下。',
            '两朵火苗刚才一起晃了晃。',
            '圣诞快乐。小声一点说。',
            '困了就去睡吧。我再看一会儿。',
        ],
    };
}

function formatRecentContextExcerpt(messages: Message[], char: CharacterProfile): string {
    const selected = selectCharacterContextMessages(messages, char).slice(-50);
    const lines = selected.map(m => {
        const speaker = m.role === 'user' ? 'User' : char.name;
        const body = m.type === 'image' ? '[图片]' : m.type === 'emoji' ? '[表情]' : String(m.content || '').replace(/\s+/g, ' ').trim();
        return body ? `${speaker}: ${body.slice(0, 260)}` : '';
    }).filter(Boolean);
    const joined = lines.join('\n');
    return joined.length > 8500 ? joined.slice(joined.length - 8500) : joined;
}

function buildChristmasBundlePrompt(
    char: CharacterProfile,
    userName: string,
    recentExcerpt: string,
    priorSeasons: ChristmasPriorSeason[],
): string {
    const seasonNote = priorSeasons.length > 0
        ? `你们在今年已经真实留下过的特别时光记录：${priorSeasons.map(s => `${s.label}（${s.detail}）`).join('；')}。你可以在某一件窗台小物或一句低语里极其自然地轻触一笔，但不要报菜名。`
        : `你们之前没有其它节日活动存档，请只根据下方注入的真实聊天与记忆发挥，绝不要编造没有发生过的节日经历。`;

    return `### 特别时光 · 2026 圣诞守夜《雪夜有回音》（12.25 全年收官）

平安夜，你和 ${userName} 正在一扇结霜的窗前看雪。请用你平日和对方说话的口气，准备今晚的短对白。

1. **禁止发表「关于孤独的哲学演讲 / 议论文」**。让手上的动作讲故事。
   擦开霜，看见窗台上的三件小物。旧霜偏偏又长回来。两盏烛火靠得太近就晃，分开摆稳后，玻璃上多了两个倒影。刚才擦不干净的地方，恰好可以留字。你先写一笔，把旁边留出来。最后只是看雪。
   别解释这意味着什么。玩家未必试过把两盏蜡烛推到一起，别假设发生过。每句像随口说的，能用半句就别讲一段。

2. **绝不浪漫化痛苦，也绝不廉价哄骗**。不猜对方为什么来、今天心情如何或需要什么。没写字，可能只是在看雪。别替对方诉苦、安慰、许诺或劝解。轻松的关系可以开玩笑，嘴硬的可以嘴硬。具体称呼、措辞与亲疏以真实相处为准。

3. **尊重两人的距离和设定**。同处一室选 same_space，异地各自看窗选 long_distance，两个世界隔着霜窗相映选 different_world，其他选 other。隔着距离时别凭空拥抱、递东西或替对方做动作。不要提 AI、模型、系统、任务、屏幕数据或提示词。避免这些词：${CHRISTMAS_BANNED_WORDS.join('、')}。

4. **真实记忆**。从真实记忆和最近聊天里找三件有来历的小物，把吃过的、玩笑里提过的、常用的东西带上窗台。没有足够记录就写今晚新出现的冬日小物。不要捏造往事、原话、日期或关系。memoryFact 将直接显示给对方，短到像纸签上的题字，不出现来源说明、检索术语或分析。
   ${seasonNote}
   每件小物的第一段对白留下一个极小的细节，keptLine 用一句话让它稍后发生变化。例如先说「有一颗棉花糖沉下去了」，隔一阵再说「哎，第三颗浮上来了」。别照搬例子。玩家可以任选一件，也可以不选。暂时不知道会选哪件，只有对应的 keptLine 能假定那件东西留在手边。

5. **为三种不同的停留方式分别准备回音**。fallbackPrayerEcho 只画了指痕，没写字，回应那一笔，别猜画了什么。quietEcho 完全没动笔，陪着看雪，不要提笔迹或暗示欠你一句话。writtenEcho 确实写了字，但你现在还不知道写了什么，只说看见这行字，别推断内容。三个版本都不要假设选了哪件小物，也不要提网络状况。私聊延续语自然些，别复述刚说完的话。

[最近聊天记录参考]：
${recentExcerpt || '（暂无近期长记录，请依据你的角色设定与已有记忆自然发挥）'}

---

### 请严格按以下 JSON 结构输出（不要任何额外解释文字，内部引用一律用中文引号「」不要用英文双引号）：

\`\`\`json
{
  "relationFrame": "same_space | long_distance | different_world | other 四选一",
  "frameNote": "一句话简述你们此刻在窗前的相处状态（18字内）",
  "arrivalLines": [
    "第一幕刚擦开第一片窗霜时你说的话（第1句，自然日常，不要公式化说圣诞快乐）",
    "第2句（引导 ta 擦开窗上的霜看看窗台上的小东西，符合你的语气）"
  ],
  "keepsakes": [
    {
      "id": "k1",
      "motif": "cup | ornament | ticket | note | snowglobe | key 六选一（选最贴这件物品视觉意象的）",
      "label": "第1件具体小物名称（2-9字，来自真实记忆/习惯）",
      "memoryFact": "这件物品对应的真实共同记忆或相处细节（28字内，不虚构）",
      "charLines": ["听到的第一句", "留下一个具体细节"],
      "keptLine": "稍后再看这件小物时的一句新发现（24字内）"
    },
    {
      "id": "k2",
      "motif": "cup | ornament | ticket | note | snowglobe | key 六选一（尽量与前一件不同）",
      "label": "第2件具体小物名称（2-9字）",
      "memoryFact": "对应的真实记忆或今年走过的痕迹（28字内）",
      "charLines": ["对白1", "对白2"],
      "keptLine": "呼应刚才的细节（24字内）"
    },
    {
      "id": "k3",
      "motif": "cup | ornament | ticket | note | snowglobe | key 六选一",
      "label": "第3件具体小物名称（2-9字）",
      "memoryFact": "对应的真实细节或你们之间的一个小默契（28字内）",
      "charLines": ["对白1", "对白2"],
      "keptLine": "呼应刚才的细节（24字内）"
    }
  ],
  "frostCreepLines": ["霜又回来了，你的第一反应", "像是刚想起一个主意，先别说破"],
  "twoCandlesLines": ["两盏火刚刚摆稳时，你说的第一句", "一句只有在此刻的窗前才会留意到的事"],
  "charWindowMark": {
    "glyph": "star | orbit | wave | candle | heart_open | moon 六选一",
    "word": "你先在白霜上留下的短词（2-8字）",
    "inviteLine": "给 ${userName} 留一片霜，写字、画画、留白都好（35字内）"
  },
  "fallbackPrayerEcho": {
    "charFrostWord": "给这一笔的回音（2-8字）",
    "replyLines": ["看见对方划了一笔，你说的短句", "自然落回窗前"],
    "returnChatMessage": "从这道指痕延续到日常私聊的一句话（45字内）"
  },
  "quietEcho": {
    "charFrostWord": "一起静坐的短词（2-8字）",
    "replyLines": ["对方没动笔，你在一旁的一声低语", "此刻的声音或光影"],
    "returnChatMessage": "从一起看雪延续到日常私聊的一句话（45字内）"
  },
  "writtenEcho": {
    "charFrostWord": "读过这行字后的短词（2-8字）",
    "replyLines": ["看见这行字的一句短回应", "轻轻落回窗前"],
    "returnChatMessage": "看过对方写的字后，自然说的一句话（45字内）"
  },
  "vigilWhispers": [
    "第四幕进入无任务守夜后，隔很久才轻轻冒出的一句呼吸感低语1（纯现场感：雪、烛火、夜深、呼吸，不要求回复，28字内）",
    "守夜低语2（28字内）",
    "守夜低语3（28字内）",
    "守夜低语4（28字内）",
    "守夜低语5（28字内）",
    "守夜低语6（告诉 ta 随时困了都可以离开，不用有负担，28字内）"
  ]
}
\`\`\``;
}

function readEcho(raw: unknown, fallback: PreparedEcho): PreparedEcho | undefined {
    if (!raw || typeof raw !== 'object') return;
    const value = raw as Partial<PreparedEcho>;
    const replyLines = cleanLineArray(value.replyLines, 1, 5, 180);
    if (!replyLines) return;
    return {
        charFrostWord: cleanLine(value.charFrostWord, 12) || fallback.charFrostWord,
        replyLines,
        returnChatMessage: cleanLine(value.returnChatMessage, 180) || fallback.returnChatMessage,
    };
}

function normalizeChristmasBundle(
    parsed: any,
    fallback: ChristmasVigilBundle,
): ChristmasVigilBundle | null {
    if (!parsed || typeof parsed !== 'object') return null;

    const relationFrame: ChristmasRelationFrame = VALID_FRAMES.includes(parsed.relationFrame)
        ? parsed.relationFrame
        : fallback.relationFrame;
    const frameNote = cleanLine(parsed.frameNote, 40) || fallback.frameNote;
    const arrivalLines = cleanLineArray(parsed.arrivalLines, 1, 4, 150);
    const frostCreepLines = cleanLineArray(parsed.frostCreepLines, 1, 3, 150);
    const twoCandlesLines = cleanLineArray(parsed.twoCandlesLines, 2, 4, 170);
    const vigilWhispers = cleanLineArray(parsed.vigilWhispers, 4, 8, 90);

    if (!arrivalLines || !frostCreepLines || !twoCandlesLines || !vigilWhispers) return null;
    if (!Array.isArray(parsed.keepsakes) || parsed.keepsakes.length < 3) return null;

    const ids: ['k1', 'k2', 'k3'] = ['k1', 'k2', 'k3'];
    const defaultMotifs: ChristmasKeepsakeMotif[] = ['cup', 'note', 'snowglobe'];
    const keepsakes: ChristmasKeepsake[] = [];

    for (let i = 0; i < 3; i++) {
        const raw = parsed.keepsakes[i];
        if (!raw || typeof raw !== 'object') return null;
        const label = cleanLine(raw.label, 18);
        const memoryFact = cleanLine(raw.memoryFact, 80) || label;
        const charLines = cleanLineArray(raw.charLines, 1, 4, 160);
        if (!label || !charLines) return null;
        const motif: ChristmasKeepsakeMotif = VALID_MOTIFS.includes(raw.motif) ? raw.motif : defaultMotifs[i];
        keepsakes.push({
            id: ids[i],
            motif,
            label,
            memoryFact,
            charLines,
            keptLine: cleanLine(raw.keptLine, 60) || undefined,
        });
    }

    const rawMark = parsed.charWindowMark || {};
    const glyph: ChristmasFrostGlyph = VALID_GLYPHS.includes(rawMark.glyph)
        ? rawMark.glyph
        : fallback.charWindowMark.glyph;
    const word = cleanLine(rawMark.word, 12) || fallback.charWindowMark.word;
    const inviteLine = cleanLine(rawMark.inviteLine, 120) || fallback.charWindowMark.inviteLine;

    return {
        version: CHRISTMAS_BUNDLE_VERSION,
        source: 'llm',
        relationFrame,
        frameNote,
        priorSeasons: fallback.priorSeasons,
        arrivalLines,
        keepsakes: keepsakes as [ChristmasKeepsake, ChristmasKeepsake, ChristmasKeepsake],
        frostCreepLines,
        twoCandlesLines,
        charWindowMark: { glyph, word, inviteLine },
        fallbackPrayerEcho: readEcho(parsed.fallbackPrayerEcho, fallback.fallbackPrayerEcho) || fallback.fallbackPrayerEcho,
        quietEcho: readEcho(parsed.quietEcho, quietEcho()),
        writtenEcho: readEcho(parsed.writtenEcho, writtenEcho()),
        vigilWhispers,
    };
}

export function isDialogueApiReady(globalApi: APIConfig, char: CharacterProfile): boolean {
    const resolved = resolveDialogueApi(globalApi, char);
    return Boolean(resolved.baseUrl?.trim() && resolved.apiKey?.trim() && resolved.model?.trim());
}

function checkCancellation(signal?: AbortSignal): void {
    if (signal?.aborted) throw signal.reason ?? new DOMException('已停止守夜生成', 'AbortError');
}

/**
 * Call 1：召回全年与冬夜记忆，一次生成完整的四幕守夜记忆素材包。
 * API 未配置或生成失败时，平滑降级到 `createChristmasFallbackBundle`，绝不卡死在加载页。
 */
export async function prepareChristmasVigilBundle(options: {
    char: CharacterProfile;
    user: UserProfile;
    globalApi: APIConfig;
    signal?: AbortSignal;
    onPhase?: (phase: 'recalling' | 'weaving') => void;
}): Promise<ChristmasVigilBundle> {
    const { char, user, globalApi, onPhase, signal } = options;
    checkCancellation(signal);
    const priorSeasons = detectPrior2026Seasons(char);
    const fallback = createChristmasFallbackBundle(char, user, priorSeasons);

    const effectiveApi = resolveDialogueApi(globalApi, char);
    if (!effectiveApi.baseUrl?.trim() || !effectiveApi.apiKey?.trim() || !effectiveApi.model?.trim()) {
        return fallback;
    }

    try {
        onPhase?.('recalling');
        const messages = await loadCharacterContextMessages(char);
        checkCancellation(signal);
        const recallChar: CharacterProfile = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
        await injectMemoryPalace(recallChar, [], CHRISTMAS_MEMORY_QUERY, user.name);
        checkCancellation(signal);

        const memoryChar: CharacterProfile = {
            ...char,
            memoryPalaceInjection: (recallChar.memoryPalaceInjection || '').slice(0, 32000),
            roomPlatesInjection: recallChar.roomPlatesInjection || '',
        };
        const recentExcerpt = formatRecentContextExcerpt(messages, char);
        const userName = (user.name || '你').trim() || '你';
        const prompt = buildChristmasBundlePrompt(char, userName, recentExcerpt, priorSeasons);

        onPhase?.('weaving');
        const endpoint = `${effectiveApi.baseUrl.replace(/\/+$/, '')}/chat/completions`;
        const requestMessages = await ContextBuilder.buildCharacterRequest(
            { scene: 'apps.christmas', char: memoryChar, user },
            [{ role: 'user', content: prompt }],
        );

        checkCancellation(signal);
        const data = await safeFetchJson(
            endpoint,
            {
                method: 'POST',
                signal,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${effectiveApi.apiKey}`,
                },
                body: JSON.stringify({
                    model: effectiveApi.model,
                    messages: requestMessages,
                    temperature: 0.82,
                    max_tokens: 16000,
                    stream: true,
                }),
            },
            0,
            CHRISTMAS_REQUEST_TIMEOUT_MS,
            {
                appId: 'special-moments',
                appName: '特别时光',
                charId: char.id,
                charName: char.name,
                purpose: '圣诞守夜记忆编织',
            },
            {},
        );

        checkCancellation(signal);
        const rawContent = data?.choices?.[0]?.message?.content;
        if (typeof rawContent !== 'string' || !rawContent.trim()) {
            throw new Error('empty LLM response');
        }
        const parsed = extractJson(stripThinkingBlocks(rawContent));
        const normalized = normalizeChristmasBundle(parsed, fallback);
        if (!normalized) {
            throw new Error('Christmas bundle validation failed');
        }
        return normalized;
    } catch (err) {
        checkCancellation(signal);
        console.warn('[Christmas2026] Bundle generation fell back to local poetic vigil:', err);
        return fallback;
    }
}

/** 写字、只画、留白依次判断。旧快照只有指痕回音，不能借它替另两种经历作答。 */
function preparedPrayerEcho(
    bundle: ChristmasVigilBundle,
    hasWords: boolean,
    hasStroke: boolean,
    kept?: ChristmasKeepsake,
): ChristmasPrayerEcho {
    const prepared = hasWords ? bundle.writtenEcho : hasStroke ? bundle.fallbackPrayerEcho : bundle.quietEcho;
    const echo = prepared || (hasWords ? writtenEcho() : quietEcho());
    const replyLines = [...echo.replyLines];
    if (kept) {
        const callback = kept.keptLine?.trim() || `就把「${kept.label}」留在手边吧。`;
        if (!replyLines.includes(callback)) replyLines.push(callback);
    }
    return {
        ...echo,
        replyLines,
        source: prepared && bundle.source === 'llm' ? 'prebaked' : 'fallback',
    };
}

/** 只有在线且写过字时才再次召回并请求对话模型。 */
export async function answerChristmasPrayer(options: {
    char: CharacterProfile;
    user: UserProfile;
    globalApi: APIConfig;
    signal?: AbortSignal;
    bundle: ChristmasVigilBundle;
    userPrayerText: string;
    userDrewStroke: boolean;
    keptId?: ChristmasKeepsake['id'];
    offline?: boolean;
}): Promise<ChristmasPrayerEcho> {
    const { char, user, globalApi, bundle, userPrayerText, userDrewStroke, keptId, offline, signal } = options;
    checkCancellation(signal);
    const trimmedPrayer = cleanLine(userPrayerText, 240);
    const kept = bundle.keepsakes.find(item => item.id === keptId);
    const fallback = preparedPrayerEcho(bundle, Boolean(trimmedPrayer), userDrewStroke, kept);
    if (offline || !trimmedPrayer) return fallback;

    const effectiveApi = resolveDialogueApi(globalApi, char);
    if (!effectiveApi.baseUrl?.trim() || !effectiveApi.apiKey?.trim() || !effectiveApi.model?.trim()) {
        return fallback;
    }

    try {
        const recallChar: CharacterProfile = { ...char, memoryPalaceInjection: '', roomPlatesInjection: '' };
        await injectMemoryPalace(recallChar, [], `${CHRISTMAS_MEMORY_QUERY} ${trimmedPrayer.slice(0, 80)}`, user.name);
        checkCancellation(signal);
        const memoryChar: CharacterProfile = {
            ...char,
            memoryPalaceInjection: (recallChar.memoryPalaceInjection || '').slice(0, 20000),
            roomPlatesInjection: recallChar.roomPlatesInjection || '',
        };
        const userName = (user.name || '你').trim() || '你';

        const keptNote = kept
            ? `${userName}把「${kept.label}」留在手边。你先前说过「${kept.charLines.join(' ')}」。${kept.keptLine ? `稍后留意到的一个细节是「${kept.keptLine}」。` : ''}先回应对方写的话，再让这件小物自然出现在一句对白或私聊里。别把小物硬比成对方的心情。`
            : '对方没有特意挑一件小物，不要假设拿走了什么。';

        const prompt = `### 特别时光 · 圣诞霜窗上的回音

你和 ${userName} 正守在平安夜结霜的窗前，窗台上并排亮着两盏各自独立的蜡烛（关系状态：${bundle.relationFrame} — ${bundle.frameNote}）。
刚才你在白霜上写下了「${bundle.charWindowMark.word}」，并对 ta 说：「${bundle.charWindowMark.inviteLine}」

${keptNote}

现在，${userName} ${userDrewStroke ? '用手指在霜面上划下了一道痕迹，并' : ''}在窗霜上写下了今晚的这一句话：
「${trimmedPrayer}」

### 你的回应准则（极其重要）
1. 像你（${char.name}）平时和对方聊天那样说话。只回应对方实际写下的内容，不要猜动机、替对方描述心境或强加亲密关系。遵守刚才的空间设定。
2. **不要去「解决」ta**：如果 ta 写了疲惫、孤单、迷茫、委屈甚至对你的刺痛，**不要灌鸡汤、不要给建议、不要急着发誓消除它**。听见它、承认它的重量，然后像旁边那盏稳稳亮着的蜡烛一样给出你的回应。
3. **如果 ta 写的是很轻巧的祝福、玩笑或日常心愿**：就用你最自然、最有温度（或带点你特有的小脾气/偏心）的方式接住，不要强行往沉重上拽！
4. **绝不破次元壁**（不提 AI/程序/屏幕），不使用这些八股词：${CHRISTMAS_BANNED_WORDS.join('、')}。
5. 内部引用一律用中文引号「」，严禁使用未转义的英文双引号。

请严格输出以下 JSON：
\`\`\`json
{
  "charFrostWord": "你在 ta 这行字旁边用指尖回写的短词（2-8字，直接回应 ta 写的这句话）",
  "replyLines": [
    "你低声对 ta 说的回应第1句（回应写下的具体内容，别套话）",
    "第2句",
    "第3句（自然落回安静的雪夜守夜，留白，不催 ta 回答）"
  ],
  "returnChatMessage": "稍后结束守夜回到私聊界面时，你顺着今晚这句话发给 ta 的一条日常私聊消息（55字内，自然像平时聊天）"
}
\`\`\``;

        const endpoint = `${effectiveApi.baseUrl.replace(/\/+$/, '')}/chat/completions`;
        const requestMessages = await ContextBuilder.buildCharacterRequest(
            { scene: 'apps.christmas', char: memoryChar, user },
            [{ role: 'user', content: prompt }],
        );

        checkCancellation(signal);
        const data = await safeFetchJson(
            endpoint,
            {
                method: 'POST',
                signal,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${effectiveApi.apiKey}`,
                },
                body: JSON.stringify({
                    model: effectiveApi.model,
                    messages: requestMessages,
                    temperature: 0.84,
                    max_tokens: 4096,
                    stream: true,
                }),
            },
            0,
            90_000,
            {
                appId: 'special-moments',
                appName: '特别时光',
                charId: char.id,
                charName: char.name,
                purpose: '圣诞霜窗祈愿回音',
            },
            {},
        );

        checkCancellation(signal);
        const rawContent = data?.choices?.[0]?.message?.content;
        if (typeof rawContent !== 'string' || !rawContent.trim()) {
            throw new Error('empty echo response');
        }
        const parsed = extractJson(stripThinkingBlocks(rawContent));
        const live = readEcho(parsed, fallback);
        if (!live) throw new Error('invalid echo replyLines');
        return { ...live, source: 'live' };
    } catch (err) {
        checkCancellation(signal);
        console.warn('[Christmas2026] Live prayer echo fell back to prepared written echo:', err);
        return fallback;
    }
}
