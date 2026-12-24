/**
 * roomPlateCore — 门牌整理的提示词、解析与合并（环境无关叶子模块）
 *
 * 门牌整理的请求有时在本机发，有时交给用户自己的 CF Worker 代跑。两条路必须是同一份提示词、
 * 同一套解析、同一份合并语义——各写一份的话，同一批材料在两条路上会整理出不一样的门牌，而这种
 * 漂移在界面上完全看不出来。所以「怎么问、怎么读、怎么并」全住在这里。这里**不发请求**。
 *
 * 旧格式的整理任务（worker/amsg/src/plateFire.ts）还在 Worker 里拼提示词、解析回复，所以往这里加代码前先确认：不 import 任何带浏览器依赖的模块（db / safeApi / context 等）。
 * `pnpm build:workers` 会把这份打进 amsg worker bundle，带进浏览器依赖会在构建期直接暴露。
 * 现在只依赖 ./types（纯常量与类型）和 ./jsonUtils（纯解析），两者都是零 import。
 */

import type { PlateEntry, PlateRoom } from './types';
import {
    PLATE_ENTRY_CAPS,
    PLATE_ENTRY_HARD_MAX_CHARS,
    PLATE_ENTRY_TARGET_CHARS,
    PLATE_ROOMS,
    PLATE_TITLES,
} from './types';
import { safeParseJsonArray } from './jsonUtils';

// ─── 请求参数（两条路共用一份，别各写各的） ───────────

/** 整理是「照着材料重排」不是「创作」，温度压低 */
export const PLATE_LLM_TEMPERATURE = 0.3;
/** 四块门牌全量输出一次要不少字，给足 */
export const PLATE_LLM_MAX_TOKENS = 8000;
/** 本机单次整理的硬超时。云端代跑按代跑统一的总时限（amsgCloudGenJob 的 CLOUD_GEN_TOTAL_TIMEOUT_MS）。 */
export const PLATE_LLM_TIMEOUT_MS = 120_000;

// ─── 基础工具 ─────────────────────────────────────────

export function isPlateRoom(room: string): room is PlateRoom {
    return (PLATE_ROOMS as string[]).includes(room);
}

export function generateEntryId(): string {
    return `pe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 每个房间的条目标签前缀（与消化提示词的 U0/R0 标签习惯对齐） */
export const ROOM_LABEL_PREFIX: Record<PlateRoom, string> = {
    user_room: 'U',
    self_room: 'R',
    bedroom:   'B',
    study:     'S',
};

export interface PlateLLMItem {
    room: string;
    text: string;
    /** 引用现有条目标签（如 "U2"）= 这是对旧条目的延续/更新，继承 firstLearnedAt */
    basedOn?: string | null;
    /** 2-4 字分类标签（家庭/居住/重要他人/工作/雷区/习惯…） */
    tag?: string | null;
}

export interface PlateMaterial {
    room: PlateRoom;
    /** 蒸馏原料：盒子 summary 或高价值记忆节点的内容 */
    lines: string[];
}

/**
 * 拼提示词只要「这个房间现在挂着哪几条」，不需要整份 RoomPlate。
 * entries 的**顺序就是标签顺序**（第 i 条 = 前缀 + i），上云时序列化的就是这个形状。
 */
export interface PlateSnapshot {
    room: PlateRoom;
    entries: string[];
}

// ─── 卧室硬规则 ───────────────────────────────────────

/**
 * 卧室兜底过滤：拦"给关系下定义"的条目。
 *
 * 窄匹配原则：只拦"我们(是/算是/成了)××"这种明确的命名句式，
 * 不拦定性词本身——"TA说我像她理想中的家人"是合法的质地描述。
 * 主约束在 prompt 层，这里只是最后一道窄栅栏，宁可漏过不可误杀。
 */
const BEDROOM_LABEL_RE = /我们(?:现在|如今|已经)?(?:是|算是|成了|成为|变成)[^，。；！？]{0,8}(?:恋人|情侣|男女朋友|男朋友|女朋友|夫妻|朋友|兄妹|姐弟|家人|知己|暧昧)/;

export function violatesBedroomRule(text: string): boolean {
    return BEDROOM_LABEL_RE.test(text);
}

// ─── 合并逻辑（纯函数，可测） ─────────────────────────

/**
 * 模型整理时看到的那份门牌：提示词是拿它拼的，回复里的 `basedOn: "U0"` 说的是**其中的第 0 条**。
 * 云端的结果可能隔很久才回来，本机的也要等一次请求，这中间门牌可能已经被别的路径动过（另一份结果落地、
 * 封盒、门牌面板的手改），所以落库时一律拿它对照当前条目，两条路同一套规则。
 */
export interface PlateSnapshotRef {
    /** 那一刻的条目编号，顺序就是标签顺序 */
    entryIds: string[];
    /** 读出来的时刻（epoch 毫秒）。`0` = 无从查起（旧格式的结果可能不带），按「谁都可能被改过」处理 */
    at: number;
}

/**
 * `basedOn` 标签指的是快照里的哪一条。没标、指到快照之外（模型把序号编大了）、标签写坏的返回 undefined，
 * 当新条目收：认错来历比丢一次来历更糟。
 */
const snapshotIdOf = (room: PlateRoom, basedOn: string | null | undefined, entryIds: string[]): string | undefined => {
    const label = String(basedOn ?? '').trim().toUpperCase();
    const prefix = ROOM_LABEL_PREFIX[room];
    // 只认「前缀 + 纯数字」。别拿 Number() 直接转：Number('') 是 0，光秃秃的前缀会被当成第 0 条。
    const digits = label.startsWith(prefix) ? label.slice(prefix.length) : '';
    return /^\d+$/.test(digits) ? entryIds[Number(digits)] : undefined;
};

/**
 * 这条在快照之后被本地改过（门牌面板的人工纠错），文本以本地那份为准：这份结果照着改之前的内容生成，
 * 照它改写就是把用户刚改对的字盖回去。条目照常参与保留 / 淘汰，标签照常更新。
 *
 * 建出来之后一个字没动过的不算改过：交云端之前，消化刚提交的候选会先并进门牌，那批的时刻必然晚于快照，
 * 而改写它们正是这一轮整理的主要目的。
 */
const editedSince = (entry: PlateEntry, at: number): boolean => entry.updatedAt !== entry.firstLearnedAt && entry.updatedAt > at;

/**
 * 把模型输出的完整新列表合并进当前的门牌。本机整理和云端整理共用，落库只有这一套规则。
 *
 * 快照里有的条目，由这份列表说了算：
 * - basedOn 引用了它 → 继承 id/firstLearnedAt，sourceCount+1，文本没变时连 updatedAt 也不动；
 * - 没被引用、也没被原样写出 → 淘汰（容量压力语义）。
 *
 * 快照之后的变化，模型没见过，谈不上「决定」：
 * - 新增的条目留着，排在整理结果后面，等下一轮一起重排；
 * - 改过的条目，文本以本地那份为准（见 editedSince）；
 * - 删掉的条目，引用它的那一项整条丢掉。当新条目收就是让用户刚删的又长回来。
 *
 * 超长截断、卧室命名过滤、容量上限照常。
 *
 * @returns null = 模型保留的全是已经被删掉的条目，门牌不动：拿空列表落库会把整块抹掉
 */
export function mergePlateItems(
    room: PlateRoom,
    current: PlateEntry[],
    items: Array<Pick<PlateLLMItem, 'text' | 'basedOn' | 'tag'>>,
    snapshot: PlateSnapshotRef,
    now: number,
): PlateEntry[] | null {
    const byId = new Map(current.map(e => [e.id, e]));
    const merged: PlateEntry[] = [];
    const usedIds = new Set<string>();
    let dropped = 0;

    for (const item of items) {
        const baseId = snapshotIdOf(room, item.basedOn, snapshot.entryIds);
        const base = baseId === undefined ? undefined : byId.get(baseId);
        if (baseId !== undefined && !base) { dropped++; continue; }

        let text = (item.text || '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        if (base && base.text !== text && editedSince(base, snapshot.at)) {
            console.warn(`🚪 [RoomPlate] 「${room}」这条在快照之后被本地改过，保留本地那份文本`);
            text = base.text;
        }
        if (text.length > PLATE_ENTRY_HARD_MAX_CHARS) {
            text = text.slice(0, PLATE_ENTRY_HARD_MAX_CHARS);
        }
        if (room === 'bedroom' && violatesBedroomRule(text)) {
            console.warn(`🚪 [RoomPlate] 卧室门牌拦截关系命名条目（${text.length} 字）`);
            continue;
        }
        const tag = (item.tag || '').replace(/\s+/g, '').slice(0, 6) || undefined;

        // 没标 basedOn、但同文本的条目已经在：按原样保留，不当新条目重开
        const kept = base && !usedIds.has(base.id) ? base : current.find(e => e.text === text && !usedIds.has(e.id));
        if (kept) {
            usedIds.add(kept.id);
            merged.push({
                ...kept,
                text,
                tag: tag ?? kept.tag,
                updatedAt: kept.text === text ? kept.updatedAt : now,
                sourceCount: kept.sourceCount + 1,
            });
        } else {
            merged.push({ id: generateEntryId(), text, tag, firstLearnedAt: now, updatedAt: now, sourceCount: 1 });
        }
    }
    if (dropped > 0) console.warn(`🚪 [RoomPlate] 「${room}」丢掉 ${dropped} 条陈旧结果：它们保留的条目在快照之后已经被删掉了`);
    // 一条能用的都没有（保留的条目已删、被卧室规则拦下、空文本）：门牌不动，拿空列表落库会把整块抹掉
    if (merged.length === 0) return null;

    const cap = PLATE_ENTRY_CAPS[room];
    const result = merged.slice(0, cap);
    const seen = new Set([...snapshot.entryIds, ...result.map(e => e.id)]);
    const born = current.filter(e => !seen.has(e.id));
    if (born.length === 0) return result;

    // 裁之前先给新增的留位子：整理结果占满上限时直接截断会把它们整批扔掉，而它们的来源早就打过 digestedAt，
    // 不会再有第二次。留一半封顶：它们还没被整理过，也不该把刚排好的那份整块挤出去。
    const bornQuota = Math.min(born.length, Math.max(1, Math.floor(cap / 2)));
    const kept = [...result.slice(0, cap - bornQuota), ...born].slice(0, cap);

    const keptIds = new Set(kept.map(e => e.id));
    const lostBorn = born.filter(e => !keptIds.has(e.id)).length;
    const lostMerged = result.filter(e => !keptIds.has(e.id)).length;
    if (lostBorn > 0) {
        console.warn(`🚪 [RoomPlate] 「${room}」快照之后新增的条目有 ${lostBorn} 条挤不进上限，已经丢掉（来源已消化，不会再来一次）`);
    }
    if (lostMerged > 0) {
        console.warn(`🚪 [RoomPlate] 「${room}」整理结果有 ${lostMerged} 条挤不进上限，让位给快照之后新增的条目`);
    }
    return kept;
}

/**
 * 解析消化提交的候选行："[家庭] 父母离异……" → { tag: '家庭', text: '父母离异……' }。
 * 无前缀则整行作 text。
 */
export function parseSubmissionLine(line: string): { text: string; tag?: string } {
    const m = /^\s*[\[【]([^\]】]{1,6})[\]】]\s*(.+)$/s.exec(line || '');
    if (m) return { tag: m[1].trim(), text: m[2].trim() };
    return { text: (line || '').trim() };
}

/**
 * 送达保证兜底的**纯计算部分**：把消化刚提交的候选机械并进现有条目。
 * 同文本去重、容量上限、卧室命名过滤照常，不做改写重排。落库由调用方做。
 *
 * 返回 null 表示一条都没并进去（调用方据此决定要不要 bump version / 落库）。
 */
export function mergeSubmissionsIntoEntries(
    room: PlateRoom,
    existing: PlateEntry[],
    lines: string[],
    now: number,
): PlateEntry[] | null {
    const entries = [...existing];
    const seen = new Set(entries.map(e => e.text));
    let added = 0;
    for (const [i, line] of lines.entries()) {
        if (entries.length >= PLATE_ENTRY_CAPS[room]) {
            console.warn(`🚪 [RoomPlate] 「${room}」已满，还有 ${lines.length - i} 条候选没有先并进去，只能靠这一轮整理`);
            break;
        }
        const { text: rawText, tag } = parseSubmissionLine(line);
        const text = rawText.replace(/\s+/g, ' ').trim().slice(0, PLATE_ENTRY_HARD_MAX_CHARS);
        if (!text || seen.has(text)) continue;
        if (room === 'bedroom' && violatesBedroomRule(text)) continue;
        seen.add(text);
        entries.push({
            id: generateEntryId(),
            text,
            tag,
            firstLearnedAt: now,
            updatedAt: now,
            sourceCount: 1,
        });
        added++;
    }
    return added > 0 ? entries : null;
}

// ─── 提示词 ───────────────────────────────────────────

const ROOM_RULES: Record<PlateRoom, string> = {
    user_room:
        `想象你在为对方写一张**角色卡**——只有必须写在卡上的内容才配上这块门牌：` +
        `基础信息（身份、职业大方向、居住）、家庭结构、重要他人（人物条目格式如「TA的朋友小美：大学室友，关系铁」）、` +
        `长期相处沉淀下来的核心事实、以及重大到足以塑造TA这个人的人生节点（亲人离世、迁居他国这种量级）。` +
        `【入卡门槛极高，宁缺毋滥】阶段性状态（最近很累、工作糟心）不收；情绪分析、性格侧写不收——那是印象档案的领域；` +
        `正在进行、没有结论的事不收——那是事件盒的事，等有了结果再说。`,
    self_room:
        `我对**自己**的稳定认知：我是谁、性格底色、重要的转变、已经内化的领悟。不收对他人的看法。`,
    bedroom:
        `我们之间的**质地**：相处的习惯与仪式、只有彼此懂的梗、未言明的默契、拿不准却真实的感觉。` +
        `【硬规则】禁止给这段关系命名或分类——不得写出"我们是恋人/情侣/朋友/家人"这类定义句。` +
        `只描述现象和感受；说不清、不确定本身就是合法条目（如「我说不清我们算什么，但TA难过时第一个找的是我」）。`,
    study:
        `我的领域：我会什么、正在学什么、和对方共同钻研的东西。只收有积累的，不收一次性话题。`,
};

/**
 * 拼一次门牌整理的 system prompt。
 * 输入：每房间的现有条目（带标签）+ 新原料；期望输出：每房间完整的新条目列表。
 */
export function buildPlateConsolidationPrompt(args: {
    charName: string;
    userName: string;
    /** ContextBuilder.buildCoreContext 的产出；拿不到就传空串裸跑 */
    identityContext: string;
    plates: PlateSnapshot[];
    materials: PlateMaterial[];
}): string {
    const { charName, userName, identityContext, plates, materials } = args;
    const materialByRoom = new Map(materials.map(m => [m.room, m.lines]));

    const roomBlocks = plates.map(plate => {
        const prefix = ROOM_LABEL_PREFIX[plate.room];
        const title = plate.room === 'user_room' ? `${userName}的事` : PLATE_TITLES[plate.room];
        const existingBlock = plate.entries.length > 0
            ? plate.entries.map((text, i) => `[${prefix}${i}] ${text}`).join('\n')
            : '（还没有条目）';
        const lines = materialByRoom.get(plate.room) || [];
        const materialBlock = lines.length > 0
            ? lines.map(l => `- ${l}`).join('\n')
            : '（本轮没有新材料，仅整理现有条目）';
        return `## 门牌「${title}」(room: ${plate.room}，上限 ${PLATE_ENTRY_CAPS[plate.room]} 条)
收录范围：${ROOM_RULES[plate.room]}

现有条目：
${existingBlock}

新材料（最近的经历/结论，从中蒸馏值得常驻的认知）：
${materialBlock}`;
    }).join('\n\n');

    return `${identityContext ? `${identityContext}
---

` : ''}你是 ${charName}，${userName} 是与你朝夕相处的人。下面的材料全部来自你们相处的记忆。

你现在在独处，安静地整理自己的"底色认知"——那些不需要刻意回忆就知道的事：关于 ${userName}、关于你自己、关于你们之间。

【身份确认】「${userName}的事」只写 ${userName} 的事实；「我是谁」只写你（${charName}）自己；不要张冠李戴——材料里"我"是你，"TA/${userName}"是对方。

下面每个"门牌"给出了现有条目和新材料。请为每个门牌输出**完整的新条目列表**：

1. **合并而非追加**：现有条目想保留就必须重新输出（带 basedOn 引用它的标签）；不输出 = 淘汰。事实变了就改写（如旧条目说「住家里」、新材料说搬去和别人同住 → 改写并 basedOn 旧条目）。
2. **只收沉淀下来的**：跨时间稳定为真的认知才配上门牌。一时的状态、没结论的进行时，都不收。
3. **每条 ${PLATE_ENTRY_TARGET_CHARS} 字以内**，写梗概不写叙事，不带日期不带"我记得"。
4. **不超过各门牌的条目上限**。位置不够时留最重要的——被迫舍弃是正常的。
5. 每条给一个 **tag**（2-4 字分类，如：家庭、居住、重要他人、工作、雷区、习惯、性格、约定、默契、技能）。
6. ${userName} 直接用名字称呼。条目内容严禁使用半角双引号 "，引用一律用「」。

${roomBlocks}

严格输出 JSON 数组（没有变化的门牌也要完整输出其保留条目）：
[{"room": "user_room", "text": "……", "basedOn": "U0", "tag": "家庭"}, {"room": "bedroom", "text": "……", "basedOn": null, "tag": "默契"}]`;
}

/** 整理请求的 user 那一句（两条路共用，别各写各的） */
export const PLATE_USER_TURN = '请开始整理。';

/**
 * 从 LLM 回复里读出条目。四层容错的 JSON 解析（能从被 max_tokens 截断的响应里
 * 逐对象抢救），再滤掉 text 非字符串 / room 不是合法房间的项。
 */
export function parsePlateLlmReply(reply: string): PlateLLMItem[] {
    return safeParseJsonArray(reply || '')
        .filter(item => item && typeof item.text === 'string' && isPlateRoom(item.room)) as PlateLLMItem[];
}

/** 一次整理要发给模型的两条消息。本机直接发出；交给云端代跑时原样交出去。 */
export const buildPlateMessages = (args: Parameters<typeof buildPlateConsolidationPrompt>[0]): Array<{ role: 'system' | 'user'; content: string }> => [
    { role: 'system', content: buildPlateConsolidationPrompt(args) },
    { role: 'user', content: PLATE_USER_TURN },
];
