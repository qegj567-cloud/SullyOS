/** 《雪夜有回音》的回放存档结构和玻璃合画使用的本地场景。 */
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { resolveDialogueApi } from '../characterApi';
export const CHRISTMAS_BUNDLE_VERSION = 1 as const;
// 仅供删除旧版缓存。新守夜跟随角色的 specialMomentRecords 存档。
export const CHRISTMAS_BUNDLE_STORAGE_PREFIX = 'sullyos_christmas_2026_bundle_v1_';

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

export { CHRISTMAS_MEMORY_QUERY } from './christmasContext';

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

export function isDialogueApiReady(globalApi: APIConfig, char: CharacterProfile): boolean {
    const resolved = resolveDialogueApi(globalApi, char);
    return Boolean(resolved.baseUrl?.trim() && resolved.apiKey?.trim() && resolved.model?.trim());
}
