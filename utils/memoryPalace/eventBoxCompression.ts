/**
 * Memory Palace — EventBox 压缩
 *
 * 当 EventBox 的活节点 ≥ COMPRESSION_THRESHOLD (4) 条时触发：
 *   1. LLM 把"旧 summary?(若有) + 所有活节点"整合成一段第一人称连贯回忆
 *   2. 创建/更新 box.summaryNodeId 指向的 MemoryNode（isBoxSummary=true）
 *   3. 总结节点向量化、写入本地+远程
 *   4. 所有活节点 archived=true（本地保存 + 远程 bulkSetArchived）
 *   5. 更新 box.archivedMemoryIds / liveMemoryIds=[] / compressionCount++
 *
 * 触发点：
 *   - pipeline.processNewMessages 在 vectorize 之后扫描 touched boxes
 *   - migration.migrateOldMemories 全部 chunk 处理完后扫描 touched boxes
 *
 * 重压缩：第 N 次时，"旧 summary + 新活节点" 一起送给 LLM 重写，覆盖旧 summary。
 */

import type { EventBox, MemoryNode, EmbeddingConfig, MemoryLlmRequest, MemoryRoom, RemoteVectorConfig } from './types';
import {
    EVENT_BOX_COMPRESSION_THRESHOLD,
    EVENT_BOX_SEAL_THRESHOLD,
    EVENT_BOX_SUMMARY_TARGET_MIN_CHARS,
    EVENT_BOX_SUMMARY_TARGET_MAX_CHARS,
    EVENT_BOX_SUMMARY_HARD_MAX_CHARS,
} from './types';
import { EventBoxDB, MemoryCommitConflictError, MemoryNodeDB } from './db';
import type { LightLLMConfig } from './pipeline';
import type { ApiCallMeta } from '../apiCallLog';
import { readCloudGenPending } from '../cloudGen/pending';
import { getCloudGenJob } from '../cloudGen/registry';
import { vectorizeAndStore } from './vectorStore';
import { bulkSetArchived } from './supabaseVector';
import { safeFetchJson, extractContent, extractJson } from '../safeApi';
import { withReasoningEffort } from '../reasoningEffort';
import { isStillBusy } from '../requestFailure';
import { throwIfAborted } from '../abortSignal';
import { isOutputLimitReason, readFinishReason } from '../outputLimit';
import { CLOUD_WAIT_LABEL, hasPendingResult } from './cloudWork';
import { enforceSummaryLengthBudget } from './summaryLengthBudget';
import { buildSARMemoryBoundaryInstruction } from '../messageFormat';
import { hasSummaryReasoningLeak } from '../summaryReasoning';
import {
    computeBoxArchivedDateRange,
    computeNodesDateRange,
    effectiveNodeEventTime,
    isSameDateRange,
    isValidMemoryDateRange,
    mergeDateRanges,
    normalizeMemoryDateRange,
} from './memoryDate';
export { hasSummaryReasoningLeak } from '../summaryReasoning';

const VALID_ROOMS: MemoryRoom[] = [
    'living_room', 'bedroom', 'study', 'user_room',
    'self_room', 'attic', 'windowsill',
];

// Automatic compression and manual regeneration must never publish over each other.
const compressingBoxes = new Set<string>();
export async function withEventBoxCompressionLock<T>(boxId: string, work: () => Promise<T>): Promise<T> {
    const busy = () => new Error('该事件盒正在整合，请在本次完成后重试');
    if (compressingBoxes.has(boxId)) throw busy();
    compressingBoxes.add(boxId);
    try {
        // Web Locks also coordinate other tabs. The Set covers runtimes without Web Locks.
        if (typeof navigator !== 'undefined' && navigator.locks?.request) {
            return await navigator.locks.request(`sullyos:event-box-compression:${boxId}`, { ifAvailable: true }, lock => {
                if (!lock) throw busy();
                return work();
            });
        }
        return await work();
    } finally { compressingBoxes.delete(boxId); }
}

function generateNodeId(): string {
    return `mn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getRemoteVectorConfig(): RemoteVectorConfig | undefined {
    try {
        const raw = localStorage.getItem('os_remote_vector_config');
        if (!raw) return undefined;
        const c = JSON.parse(raw) as RemoteVectorConfig;
        return (c.enabled && (c as any).initialized) ? c : undefined;
    } catch { return undefined; }
}

export interface CompressionLLMResult {
    content: string;
    name: string;
    tags: string[];
    room: MemoryRoom;
    importance: number;
    mood: string;
}

/**
 * 字段级兜底解析：当 LLM 在 content 里塞了未转义的 ASCII "（中文输出高发，
 * 标准 JSON.parse 直接挂），按已知 schema 把六个字段一个一个抠出来。
 *
 * 策略：content 抠到下一个顶层键（name/tags/room/importance/mood）出现之前为止，
 * 其余字段用宽松正则。任何一个字段失败都视为兜底失败，让上层走原 null 路径。
 */
function recoverCompressionFields(raw: string): Partial<CompressionLLMResult> | null {
    if (!raw) return null;
    const text = raw
        .replace(/^```(?:json|JSON)?\s*\n?/gm, '')
        .replace(/\n?```\s*$/gm, '')
        .trim();

    // 找到 content 字段值的起始引号
    const contentStartMatch = text.match(/"content"\s*:\s*"/);
    if (!contentStartMatch || contentStartMatch.index === undefined) return null;
    const valueStart = contentStartMatch.index + contentStartMatch[0].length;

    // content 结束的判据：紧跟着 ", "name"|"tags"|"room"|"importance"|"mood" 这种下一个顶层键
    // 用「最后一个 " + 任意空白/逗号 + 下一个键名」的匹配，能正确跳过中间所有 ASCII "
    const tailMatch = text.slice(valueStart).match(/"\s*,\s*"(?:name|tags|room|importance|mood)"\s*:/);
    if (!tailMatch || tailMatch.index === undefined) return null;
    const rawContent = text.slice(valueStart, valueStart + tailMatch.index);

    // 把抠出来的 raw content 做 JSON 字符串转义还原。\\ 用占位符暂存，
    // 避免 \" 被错误地拆成 \ + \"。残留的裸 " 不动——上层 JSON.parse 已失败，
    // 走到这里说明 LLM 在 content 内就是塞了未转义的 "，保留即可，最终 summary 是普通字符串。
    const BS = '\u0001';
    const normalized = rawContent
        .replace(/\\\\/g, BS)
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\r/g, '\r')
        .replace(/\\"/g, '"')
        .split(BS).join('\\');

    const findStr = (key: string): string | undefined => {
        const m = text.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`));
        return m?.[1];
    };
    const findNum = (key: string): number | undefined => {
        const m = text.match(new RegExp(`"${key}"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`));
        return m ? Number(m[1]) : undefined;
    };
    const findTags = (): string[] | undefined => {
        const m = text.match(/"tags"\s*:\s*\[([^\]]*)\]/);
        if (!m) return undefined;
        return m[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    };

    return {
        content: normalized,
        name: findStr('name'),
        tags: findTags(),
        room: findStr('room') as MemoryRoom | undefined,
        importance: findNum('importance'),
        mood: findStr('mood'),
    };
}

// ─── 压缩请求与 LLM 调用 ─────────────────────────────────────

/** 调用记录标签，本机请求和云端代跑用同一份 */
export const compressionApiMeta = (charId: string, charName: string): ApiCallMeta =>
    ({ appId: 'memorypalace', appName: '记忆宫殿', charId, charName, purpose: '事件压缩' });
export const recompressionApiMeta = (charId: string, charName: string): ApiCallMeta =>
    ({ ...compressionApiMeta(charId, charName), purpose: '事件压缩-二次压缩' });

/** 拼这次整合要发的请求。本机直接发出；交给云端代跑时原样交出去。 */
export function buildCompressionRequest(
    box: EventBox,
    oldSummaryContent: string | null,
    liveNodes: MemoryNode[],
    charName: string,
    userName: string | undefined,
): MemoryLlmRequest {
    const userLabel = userName || '用户';

    const formatDate = (ts: number): string => {
        const d = new Date(ts);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const formatNodePromptDate = (node: MemoryNode): string => {
        if (node.summaryDateRange === null) return '日期不详';
        if (isValidMemoryDateRange(node.summaryDateRange)) {
            const range = normalizeMemoryDateRange(node.summaryDateRange);
            const s = formatDate(range.start);
            const e = formatDate(range.end);
            return s === e ? s : `${s}～${e}`;
        }
        return formatDate(node.createdAt);
    };

    const livesText = liveNodes
        .map(n => `[${formatNodePromptDate(n)}｜重要性${n.importance}｜${n.mood}] ${n.content}`)
        .join('\n\n');

    const oldSummaryBlock = oldSummaryContent
        ? `\n## 你之前已经回忆过这件事一次，那时记下的是：\n${oldSummaryContent}\n\n后来又新增了下面这些：\n`
        : `\n## 关于这件事的零散记忆碎片：\n`;
    const sarMemoryBoundary = buildSARMemoryBoundaryInstruction(`${oldSummaryContent || ''}\n${livesText}`);

    const systemPrompt = `你是 ${charName}。下面这些记忆都属于一件事：「${box.name}」。
请把它们整合成一段连贯的、第一人称（「我」）的回忆。

**要求（严格遵守）**：
1. **第一人称**（用「我」），从 ${charName} 的视角写。${userLabel} 用名字直接称呼。
2. **字数目标 ${EVENT_BOX_SUMMARY_TARGET_MIN_CHARS}-${EVENT_BOX_SUMMARY_TARGET_MAX_CHARS} 字**。紧凑、务实、不口水；事实较多时允许超出，不能为了凑字数省略事实或截断句子。
3. **只保留关键信息**：具体人物、动作、对象、场景、转折、情绪。**去掉所有语气填充、修辞铺陈、重复感慨**（如「真是的」、「怎么说呢」、「不过话说回来」等）。事实先行。
4. **带时间点但不冗余**：每件事标一次日期就够（「3 月 20 日…4 月 5 日…」），不要每句都重复时间。
5. **连贯但简洁**：不套「起因/经过/结果」模板，但要让读者能按顺序看懂事情怎么发展的。
6. **覆盖所有关键词**（这是给向量检索用的）—— 每条新增的旧记忆里出现过的具体名词、地点、人物必须在 content 里出现一次。
7. **content 字符串内严禁使用半角双引号 \`"\`**。要引用人物原话、书名、外号、术语，一律用中文方角引号「」、《》或单引号 \`'\`。否则会破坏外层 JSON 解析、整批记忆白丢。
${sarMemoryBoundary ? `\n${sarMemoryBoundary}` : ''}

附带输出 metadata：
- name：5-12 字的精炼盒名
- tags：5-10 个具体的搜索 tag（具体名词）
- room：${VALID_ROOMS.join(' / ')}
- importance：1-10
- mood：happy / sad / angry / anxious / tender / excited / peaceful / confused / hurt / grateful / nostalgic / neutral

严格 JSON，不要 markdown 包裹（content 里的引用一律用「」/《》/'，不要用 "）：
{
  "content": "（紧凑的第一人称回忆，${EVENT_BOX_SUMMARY_TARGET_MIN_CHARS}-${EVENT_BOX_SUMMARY_TARGET_MAX_CHARS}字）",
  "name": "...",
  "tags": ["...", "..."],
  "room": "...",
  "importance": 7,
  "mood": "..."
}`;

    return {
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `${oldSummaryBlock}\n${livesText}` },
        ],
        params: { temperature: 0.5, max_tokens: 8000 },
    };
}

/** 输出没写完（达到上限、被拦截）的说法 */
export const COMPRESSION_INCOMPLETE_MESSAGE = '整合回忆输出未完成，原内容已保留';
/** 输出被截断或拦截：半截的回忆不能当完整的用 */
export const isIncompleteSummaryResponse = (data: any): boolean =>
    isOutputLimitReason(readFinishReason(data)) || data?.choices?.[0]?.finish_reason === 'content_filter';

/** 模型回复 → 整合结果。解析不出来返回 null；输出没写完抛错。正文长度和推理泄漏由调用方接着查。 */
export function parseCompressionResponse(data: any, box: EventBox): CompressionLLMResult | null {
    if (isIncompleteSummaryResponse(data)) throw new Error(COMPRESSION_INCOMPLETE_MESSAGE);
    // 统一剥除 <think> 块并兼容分段 content / reasoning-only 中转。
    // 未标记的推理泄漏由 hasSummaryReasoningLeak 在手动重整路径继续拦截。
    const reply = extractContent(data);
    let parsed: any = extractJson(reply);
    const parseFailed = !parsed || typeof parsed !== 'object';
    const contentMissing = !parseFailed && (!parsed.content || typeof parsed.content !== 'string');

    if (parseFailed || contentMissing) {
        // 兜底：LLM 在 content 里嵌了未转义的 ASCII "（中文场景高发，破坏 JSON 解析），
        // 按已知 schema 用正则把六个字段单独抠出来——content 抠到下一个顶层键之前为止。
        const recovered = recoverCompressionFields(reply);
        if (recovered && recovered.content) {
            console.warn(`🗜️ [Compression] JSON 解析失败但字段级兜底成功（疑似 content 内含未转义 "）`);
            parsed = recovered;
        } else if (parseFailed) {
            console.warn(`🗜️ [Compression] ${box.id} LLM 输出无法解析为 JSON（${reply.length} 字）`);
            return null;
        } else {
            console.warn(`🗜️ [Compression] LLM 输出缺少 content 字段，已解析键: ${Object.keys(parsed).join(',')}`);
            return null;
        }
    }
    return {
        content: String(parsed.content),
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : box.name,
        tags: Array.isArray(parsed.tags) ? parsed.tags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 15) : box.tags,
        room: VALID_ROOMS.includes(parsed.room) ? parsed.room : 'living_room',
        importance: Math.max(1, Math.min(10, Math.round(Number(parsed.importance) || 5))),
        mood: typeof parsed.mood === 'string' && parsed.mood.trim() ? parsed.mood.trim() : 'neutral',
    };
}

async function callCompressionLLM(
    box: EventBox,
    oldSummaryContent: string | null,
    liveNodes: MemoryNode[],
    llmConfig: LightLLMConfig,
    charName: string,
    userName: string | undefined,
    /** 手动整合传入：请求失败的原因要在界面上说明，不另外点亮「查看报错」 */
    /** responded：模型已经回了内容，只是不完整、不能用 */
    onRequestError?: (error: unknown, responded: boolean) => void,
): Promise<CompressionLLMResult | null> {
    const { messages, params } = buildCompressionRequest(box, oldSummaryContent, liveNodes, charName, userName);
    let responded = false;
    try {
        const data = await safeFetchJson(
            `${llmConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`,
            {
                method: 'POST',
                signal: llmConfig.signal,
                // 下面自己认「达到输出上限」并给了专门的处理
                __sullyAllowEmptyOutput: true,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${llmConfig.apiKey || 'sk-none'}`,
                },
                body: JSON.stringify(withReasoningEffort({ model: llmConfig.model, messages, ...params, stream: false }, llmConfig)),
            },
            2, 120_000, compressionApiMeta(box.charId, charName)
        );

        responded = true;
        const result = parseCompressionResponse(data, box);
        if (!result) return null;
        // 长度只是精简目标；二次压缩失败仍保存完整正文，不能机械截掉事实。
        let { content } = result;
        if (content.length > EVENT_BOX_SUMMARY_HARD_MAX_CHARS) {
            console.warn(`🗜️ [Compression] LLM summary ${content.length} 字，尝试精简一次；不达标时保留完整正文`);
            content = await enforceSummaryLengthBudget(
                content,
                (t) => recompressSummary(t, llmConfig, charName, box.charId),
                EVENT_BOX_SUMMARY_HARD_MAX_CHARS,
            );
        }
        // 这种输出即使 JSON 合法、长度也没过硬上限，语义上仍不是回忆正文。
        // 自动压缩同样拒绝，避免以后继续产出截图里的污染 summary；活节点会保留，
        // 下次触发仍可重试。手动重新整合的外层还会立即再试一次。
        if (hasSummaryReasoningLeak(content)) {
            console.error(`🧹 [Compression] 检测到整合回忆混入字数计算/推理过程，已拒绝保存`);
            return null;
        }
        return { ...result, content };
    } catch (err: any) {
        if (llmConfig.signal?.aborted) return null; // 用户停止：活节点保留，下次触发再压缩
        if (onRequestError) {
            console.warn('🗜️ [Compression] LLM 调用失败', err);
            onRequestError(err, responded);
            return null;
        }
        if (isStillBusy(err)) throw err; // 交给 maybeCompressEventBoxes 停下本轮，由它记日志
        console.error(`🗜️ [Compression] LLM 调用失败: ${err?.message || err}`);
        return null;
    }
}

// ─── 整合回忆精简：超长二次压缩，失败保留完整正文 ──────────

/** 二次压缩的请求（纯文本输出，不走 JSON）。本机和云端代跑共用。 */
export function buildRecompressionRequest(text: string, charName: string): MemoryLlmRequest {
    const systemPrompt = `你是 ${charName}。下面这段第一人称回忆写得太长了。请在**不丢关键信息**（具体人物、地点、事件、转折、情绪）的前提下，把它压缩到 ${EVENT_BOX_SUMMARY_TARGET_MAX_CHARS} 字以内。
要求：保持第一人称（「我」）、连贯通顺；只删语气填充和重复铺陈，不删事实；引用一律用「」《》或单引号，不要用半角双引号。
直接输出压缩后的回忆正文，不要解释、不要 JSON、不要 markdown 包裹。`;
    return {
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text },
        ],
        params: { temperature: 0.3, max_tokens: 4000 },
    };
}

/** 二次压缩的回复 → 正文；没写完、空的、混入推理过程都返回 null，由调用方保留完整原文。 */
export function parseRecompressionResponse(data: any): string | null {
    if (isIncompleteSummaryResponse(data)) return null;
    const reply = extractContent(data).trim();
    // 模型偶尔仍会裹 ``` 代码块，剥掉常见包裹
    const cleaned = reply.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```$/, '').trim();
    return cleaned && !hasSummaryReasoningLeak(cleaned) ? cleaned : null;
}

/** 让模型把过长的整合回忆精简一次。失败返回 null，由 enforceSummaryLengthBudget 决定兜底。 */
export async function recompressSummary(
    text: string,
    llmConfig: LightLLMConfig,
    charName: string,
    charId: string,
): Promise<string | null> {
    const { messages, params } = buildRecompressionRequest(text, charName);
    try {
        const data = await safeFetchJson(
            `${llmConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`,
            {
                method: 'POST',
                signal: llmConfig.signal,
                // 下面自己认「达到输出上限」并给了专门的处理
                __sullyAllowEmptyOutput: true,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${llmConfig.apiKey || 'sk-none'}`,
                },
                body: JSON.stringify(withReasoningEffort({ model: llmConfig.model, messages, ...params, stream: false }, llmConfig)),
            },
            2, 90_000, recompressionApiMeta(charId, charName)
        );
        return parseRecompressionResponse(data);
    } catch (err: any) {
        console.warn(`🗜️ [Compression] 二次压缩 LLM 调用失败: ${err?.message || err}`);
        return null;
    }
}

// ─── 单 box 压缩主流程 ──────────────────────────────────

/** 一次增量整合的原料：活节点（按时间升序）和旧总结。旧总结也是原料，提交时要核对它没被改。 */
export async function loadCompressionSources(box: EventBox): Promise<{ liveNodes: MemoryNode[]; previousSummary?: MemoryNode }> {
    const liveNodes: MemoryNode[] = [];
    for (const id of box.liveMemoryIds) {
        const n = await MemoryNodeDB.getById(id);
        if (n && !n.archived) liveNodes.push(n);
    }
    liveNodes.sort((a, b) => effectiveNodeEventTime(a) - effectiveNodeEventTime(b));
    return { liveNodes, previousSummary: box.summaryNodeId ? await MemoryNodeDB.getById(box.summaryNodeId) : undefined };
}

async function compressEventBox(
    box: EventBox,
    llmConfig: LightLLMConfig,
    embeddingConfig: EmbeddingConfig,
    charName: string,
    userName: string | undefined,
    automatic: boolean,
): Promise<boolean> {
    // 1~2. 加载原料
    const { liveNodes, previousSummary } = await loadCompressionSources(box);
    if (liveNodes.length === 0) return false;
    const oldSummaryContent = previousSummary?.content ?? null;

    console.log(`🗜️ [Compression] 开始压缩 ${box.id}（${liveNodes.length} 条活节点，第 ${box.compressionCount + 1} 次压缩）`);

    // 3. LLM 整合
    // 分步维护是用户点的，请求失败的原因要在弹窗里说明；后台自动压缩照旧自己记日志
    let requestError: unknown;
    const result = await callCompressionLLM(box, oldSummaryContent, liveNodes, llmConfig, charName, userName,
        llmConfig.deferPlateMaintenance ? error => { requestError = error; } : undefined);
    if (requestError) throw requestError;
    if (!result && llmConfig.signal?.aborted) return false;
    if (!result) {
        console.error(`🗜️ [Compression] ${box.id} LLM 失败，跳过本次压缩 — 活节点 ${liveNodes.length} 条仍未归档，summary 未生成/未向量化`);
        return false;
    }

    const summaryNode = await storeCompression({ box, liveNodes, previousSummary, result, embeddingConfig, now: Date.now() });

    // 9. 门牌增量合并：盒子的结论落到有门牌的房间时，顺手沉淀进该房间的门牌。
    //    封盒的沉淀物就是语义事实——这是"情景→语义"固化的即时触发点。
    try {
        const { isPlateRoom, updatePlateFromBoxSummary } = await import('./roomPlates');
        if (!llmConfig.deferPlateMaintenance && isPlateRoom(summaryNode.room)) {
            await updatePlateFromBoxSummary(
                box.charId, summaryNode.room, summaryNode.content,
                llmConfig, charName, userName, automatic ? summaryNode.id : undefined,
            );
        }
    } catch (e: any) {
        console.warn(`🚪 [Compression] 门牌增量合并失败（不影响压缩结果）: ${e?.message || e}`);
    }

    return true;
}

/**
 * 整合结果落库：总结、向量、活节点归档标记和盒子成员列表一次提交。本机压缩和云端代跑的结果都走这里。
 * 原料变了抛 MemoryCommitConflictError，向量化失败照常抛；两种都什么都没写。
 */
export async function storeCompression({ box, liveNodes, previousSummary, result, embeddingConfig, now, summaryId }: {
    box: EventBox;
    liveNodes: MemoryNode[];
    previousSummary?: MemoryNode;
    result: CompressionLLMResult;
    embeddingConfig: EmbeddingConfig;
    now: number;
    /** 新建总结时用的编号，不给就随机生成 */
    summaryId?: string;
}): Promise<MemoryNode> {
    // 4. 创建或更新 summary 节点（box 是开始时读到的快照，提交时拿来比对，这里不改它）
    const liveIds = box.liveMemoryIds.slice();
    const liveRange = computeNodesDateRange(liveNodes);
    const archivedNodeList = await Promise.all(box.archivedMemoryIds.map(id => MemoryNodeDB.getById(id)));
    const archivedNodeMap = new Map<string, MemoryNode>();
    for (const node of archivedNodeList) {
        if (node) archivedNodeMap.set(node.id, node);
    }
    const postArchiveMap = new Map(archivedNodeMap);
    for (const node of liveNodes) postArchiveMap.set(node.id, node);
    const nextArchivedIds = [...new Set([...box.archivedMemoryIds, ...liveIds])];
    const dynamicAfterRange = computeBoxArchivedDateRange(
        { ...box, archivedMemoryIds: nextArchivedIds },
        id => postArchiveMap.get(id),
    );
    let summaryNode: MemoryNode;
    const existing = previousSummary;
    if (existing) {
        const oldRange = existing.summaryDateRange === null
            ? null
            : isValidMemoryDateRange(existing.summaryDateRange)
                ? normalizeMemoryDateRange(existing.summaryDateRange)
                : computeBoxArchivedDateRange(box, id => archivedNodeMap.get(id));
        const combinedRange = mergeDateRanges(oldRange, liveRange);
        summaryNode = {
            ...existing,
            content: result.content,
            room: result.room,
            importance: result.importance,
            mood: result.mood,
            tags: result.tags,
            lastAccessedAt: now,
            embedded: false,  // 重新向量化
            eventBoxId: box.id,
            isBoxSummary: true,
            archived: false,
            origin: 'system',
        };
        // 归档成员完整且与合并区间一致时保持动态推导（方便后续改日期自动同步），否则显式固化。
        if (combinedRange && isSameDateRange(combinedRange, dynamicAfterRange)) {
            delete summaryNode.summaryDateRange;
        } else {
            summaryNode.summaryDateRange = combinedRange;
        }
    } else {
        // 没有旧总结，或 summaryNodeId 指向的节点丢失：新建
        summaryNode = createSummaryNode(box, result, now, summaryId);
        if (!liveRange || !isSameDateRange(liveRange, dynamicAfterRange)) {
            summaryNode.summaryDateRange = liveRange;
        }
    }

    // 5~8. 先生成向量；总结、向量、活节点归档标记和盒子成员列表在同一个事务里提交。
    // 提交时重读盒子和每条活节点：期间被删/被改/移出盒的、盒子被删或被合并、旧总结被改，
    // 都整次作废（原总结和活节点保持不动，下次再压缩）；期间新加入盒的成员留在活池里。
    // 不能等完 LLM 拿开始时读的 box 整份写回——那会把已删编号写回、吞掉期间新加的成员、让被删的盒复活。
    const remoteCfg = getRemoteVectorConfig();
    let committed: { box: EventBox; archived: MemoryNode[] } | undefined;
    const vectorized = await vectorizeAndStore([summaryNode], embeddingConfig, remoteCfg, {
        skipDedup: true,
        commit: async entries => {
            if (entries.length !== 1) throw new Error('摘要向量不完整，事件盒仍保留原始记忆');
            committed = await EventBoxDB.commitRegeneration(
                box, liveNodes, entries[0], result.name, now, previousSummary,
                box.liveMemoryIds.filter(id => !liveNodes.some(node => node.id === id)),
            );
        },
    });
    if (vectorized.stored !== 1 || !committed) throw new Error('摘要向量化未完成，事件盒仍保留原始记忆');
    const savedBox = committed.box;
    // 远程批量加速（与提交时 per-node sync 重复但幂等）
    if (remoteCfg) {
        await bulkSetArchived(remoteCfg, committed.archived.map(node => node.id), true).catch(() => {});
    }
    if (savedBox.sealed && !box.sealed) {
        console.log(`🔒 [Compression] ${box.id} 事件数 ${savedBox.archivedMemoryIds.length + savedBox.liveMemoryIds.length} 达阈值 ${EVENT_BOX_SEAL_THRESHOLD}，封盒`);
    }

    console.log(`✅ [Compression] ${box.id} → summary ${result.content.length}字，已归档 ${committed.archived.length} 条${savedBox.sealed ? '，已封盒' : ''}`);

    return summaryNode;
}

function createSummaryNode(box: EventBox, result: CompressionLLMResult, now: number, id = generateNodeId()): MemoryNode {
    return {
        id,
        charId: box.charId,
        content: result.content,
        room: result.room,
        tags: result.tags,
        importance: result.importance,
        mood: result.mood,
        embedded: false,
        createdAt: now,
        lastAccessedAt: now,
        accessCount: 0,
        eventBoxId: box.id,
        isBoxSummary: true,
        archived: false,
        origin: 'system',
    };
}

/** 这个角色在云端有没有压缩要了结。没有的就不加载 compressionCloud。 */
const hasCloudCompression = (charId: string): boolean => !!getCloudGenJob(charId, 'memory-compress')
    || hasPendingResult('memory-compress', charId) || !!readCloudGenPending('memory-compress-queue', charId);

export interface RegenerateEventBoxSummaryResult {
    box: EventBox;
    summary: MemoryNode;
    sourceCount: number;
}

/**
 * 手动“重新整合全部回忆”。
 *
 * 与自动增量压缩刻意不同：
 * - 原料始终是 archived + live 的全部成员，不使用旧 summary，避免坏总结自我复制；
 * - 成功后归档本次参与的原始节点，新增归档记一次压缩，达到阈值封盒；
 * - 新总结必须先成功生成 Embedding，才会覆盖旧 summary 节点；
 * - 已封盒同样允许执行；
 * - 云端正有这个盒子的自动压缩时，先等它落库再开始：同时改一个盒子，后落库的那份会作废。
 */
export async function regenerateEventBoxSummary(
    boxId: string,
    llmConfig: LightLLMConfig,
    embeddingConfig: EmbeddingConfig,
    charName: string,
    userName?: string,
    remoteVectorConfig?: RemoteVectorConfig,
    onProgress?: (stage: string) => void,
): Promise<RegenerateEventBoxSummaryResult> {
    const box = await EventBoxDB.getById(boxId);
    if (box && hasCloudCompression(box.charId)) {
        const { takeCloudCompression } = await import('./compressionCloud');
        await takeCloudCompression(box, { signal: llmConfig.signal, onWait: () => onProgress?.(CLOUD_WAIT_LABEL) });
        onProgress?.('正在重新整合回忆');
    }
    return withEventBoxCompressionLock(boxId, () => regenerateEventBoxSummaryUnlocked(
        boxId, llmConfig, embeddingConfig, charName, userName, remoteVectorConfig,
    ));
}

async function regenerateEventBoxSummaryUnlocked(
    boxId: string,
    llmConfig: LightLLMConfig,
    embeddingConfig: EmbeddingConfig,
    charName: string,
    userName?: string,
    remoteVectorConfig?: RemoteVectorConfig,
): Promise<RegenerateEventBoxSummaryResult> {
    const box = await EventBoxDB.getById(boxId);
    if (!box) throw new Error('该事件盒已不存在');

    const sourceIds = [...new Set([
        ...box.archivedMemoryIds,
        ...box.liveMemoryIds,
    ])].filter(id => id !== box.summaryNodeId);
    const loaded = await Promise.all(sourceIds.map(id => MemoryNodeDB.getById(id)));
    const sourceNodes = loaded
        .filter((node): node is MemoryNode => Boolean(
            node
            && node.charId === box.charId
            && (!node.eventBoxId || node.eventBoxId === box.id)
            && node.id !== box.summaryNodeId
            && !node.isBoxSummary,
        ))
        .sort((a, b) => effectiveNodeEventTime(a) - effectiveNodeEventTime(b));
    if (sourceNodes.length === 0) throw new Error('盒内没有可用于重新整合的原始记忆');

    // 模型回了内容但不能用（结构不对、没写完、混入推理过程）时再要一次，两次都不行则保持旧总结不动。
    // 请求本身报错不再发第二次：服务商可能已经计费，原因写在原处由用户决定重试。
    let result: CompressionLLMResult | null = null;
    let requestError: unknown;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
        throwIfAborted(llmConfig.signal);
        requestError = undefined;
        const candidate = await callCompressionLLM(
            box,
            null, // 关键：绝不把旧 summary 当原料
            sourceNodes,
            llmConfig,
            charName,
            userName,
            (error, responded) => {
                if (!responded) throw error;
                requestError = error;
            },
        );
        if (candidate && !hasSummaryReasoningLeak(candidate.content)) {
            result = candidate;
            break;
        }
        if (candidate) {
            console.error(`🧹 [Compression] ${box.id} 第 ${attempt} 次重新整合混入推理过程，已拒绝保存`);
        }
    }
    throwIfAborted(llmConfig.signal);
    if (!result) {
        // 请求本身失败（密钥、额度、超时…）和回复不能用分开说
        throw requestError ?? new Error('副 API 两次均未返回有效的整合回忆。原内容已保留，请重试或更换模型。');
    }

    const now = Date.now();
    const sourceRange = computeNodesDateRange(sourceNodes);
    const sourceIdSet = new Set(sourceNodes.map(node => node.id));
    const hasDanglingArchived = box.archivedMemoryIds.some(
        id => id !== box.summaryNodeId && !sourceIdSet.has(id),
    );
    const explicitRange = sourceRange === null
        ? null
        : hasDanglingArchived
            ? sourceRange
            : undefined;
    const existing = box.summaryNodeId
        ? await MemoryNodeDB.getById(box.summaryNodeId)
        : undefined;
    const summaryNode: MemoryNode = existing
        ? {
            ...existing,
            content: result.content,
            room: result.room,
            importance: result.importance,
            mood: result.mood,
            tags: result.tags,
            lastAccessedAt: now,
            embedded: false,
            eventBoxId: box.id,
            isBoxSummary: true,
            archived: false,
            origin: 'system',
            summaryDateRange: explicitRange,
        }
        : {
            ...createSummaryNode(box, result, now),
            ...(explicitRange !== undefined ? { summaryDateRange: explicitRange } : {}),
        };
    if (summaryNode.summaryDateRange === undefined) {
        delete summaryNode.summaryDateRange;
    }

    // Embedding 成功后，在同一事务写总结、向量、归档标记和成员列表。
    // 不预存 summaryNode，任何一步失败都保留原内容。
    const remoteCfg = remoteVectorConfig?.enabled && remoteVectorConfig.initialized
        ? remoteVectorConfig
        : getRemoteVectorConfig();
    let committed: { box: EventBox; archived: MemoryNode[] } | undefined;
    const vectorized = await vectorizeAndStore(
        [summaryNode],
        embeddingConfig,
        remoteCfg,
        { skipDedup: true, commit: async entries => {
            if (entries.length !== 1) throw new Error('整合回忆向量不完整，原内容已保留');
            throwIfAborted(llmConfig.signal);
            committed = await EventBoxDB.commitRegeneration(
                box, sourceNodes, entries[0], result.name, now, undefined,
                box.liveMemoryIds.filter(id => !sourceIdSet.has(id)),
            );
        } },
    );
    if (vectorized.stored !== 1 || !committed) {
        throw new Error('整合回忆已生成，但语义向量写入失败，原内容已保留');
    }

    const freshBox = committed.box;
    if (remoteCfg) await bulkSetArchived(remoteCfg, committed.archived.map(node => node.id), true).catch(() => {});

    // 与自动压缩保持一致：若总结属于门牌房间，让新的干净结论继续沉淀。
    // 门牌失败不影响已经成功落库的总结与向量。
    try {
        const { isPlateRoom, updatePlateFromBoxSummary } = await import('./roomPlates');
        if (isPlateRoom(summaryNode.room)) {
            await updatePlateFromBoxSummary(
                freshBox.charId,
                summaryNode.room,
                summaryNode.content,
                llmConfig,
                charName,
                userName,
            );
        }
    } catch (e: any) {
        console.warn(`🚪 [Compression] 重新整合后的门牌同步失败（总结与向量已生效）: ${e?.message || e}`);
    }

    return {
        box: freshBox,
        summary: { ...summaryNode, embedded: true },
        sourceCount: sourceNodes.length,
    };
}

// ─── 公共 API：扫描 + 触发压缩 ──────────────────────────

/**
 * 检查一组 box 是否达到压缩阈值，达到的逐个压缩。
 * 调用方：pipeline 处理新消息后 / migration 跑完后。
 */
export async function maybeCompressEventBoxes(
    boxIds: Iterable<string>,
    llmConfig: LightLLMConfig,
    embeddingConfig: EmbeddingConfig,
    charName: string,
    userName?: string,
    /**
     * automatic：日常自动整理，允许交给云端代跑（compressionCloud.ts）；手动的等着当场看结果，在本机压，
     * 只有云端正好有这个盒子的一份时排到它后面。
     * cloud: false 是自动整理里已经试过、没交上云端的那种，压缩本身在本机跑。
     */
    { automatic = false, cloud = automatic }: { automatic?: boolean; cloud?: boolean } = {},
): Promise<{
    compressed: number; skipped: number;
    /** 最后一次失败的原始错误 */
    error?: unknown;
    /** 这一次交给云端的那份任务；排队的不算 */
    cloudJobId?: string;
}> {
    let compressed = 0;
    let skipped = 0;
    let error: unknown;
    let cloudJobId: string | undefined;

    for (const id of boxIds) {
        if (llmConfig.signal?.aborted) break;
        try {
            const touched = await EventBoxDB.getById(id);
            if (!touched || touched.liveMemoryIds.length < EVENT_BOX_COMPRESSION_THRESHOLD) { skipped++; continue; }
            if (cloud) {
                // 这一块加载不到（发版后的旧页面）时照常在本机压
                const inCloud = await import('./compressionCloud').catch(error => console.warn('🗜️ [Compression] 云端压缩加载失败，在本机压', error));
                const handed = await inCloud?.compressBoxInCloud(touched, llmConfig, charName, userName);
                cloudJobId ??= handed?.jobId;
                if (handed && handed.route !== 'local') { skipped++; continue; }
            } else if (!automatic && hasCloudCompression(touched.charId)) {
                const { queueBehindCloud } = await import('./compressionCloud');
                if (await queueBehindCloud(touched, charName, userName)) { skipped++; continue; }
            }
            const ok = await withEventBoxCompressionLock(id, async () => {
                const box = await EventBoxDB.getById(id);
                if (!box || box.liveMemoryIds.length < EVENT_BOX_COMPRESSION_THRESHOLD) return false;
                return compressEventBox(box, llmConfig, embeddingConfig, charName, userName, automatic);
            });
            if (ok) compressed++;
            else skipped++;
        } catch (e: any) {
            if (llmConfig.signal?.aborted) break; // 用户停止不是失败
            error = e;
            // 整合期间原料被改是正常的并发，盒子原样保留、下轮再压，不点亮报错胶囊
            if (e instanceof MemoryCommitConflictError) console.warn(`🗜️ [Compression] ${id} 本轮作废，下轮再试: ${e.message}`);
            else if (llmConfig.deferPlateMaintenance) console.warn(`🗜️ [Compression] ${id} 压缩未完成`, e);
            else console.error(`🗜️ [Compression] ${id} 压缩异常: ${e?.message}`);
            skipped++;
            if (isStillBusy(e)) break; // 服务商一直忙：其余盒子原样保留，下次触发再压
        }
    }

    if (compressed > 0) {
        console.log(`🗜️ [Compression] 本轮完成：压缩 ${compressed} 个 box，跳过 ${skipped} 个`);
    }
    return { compressed, skipped, error, cloudJobId };
}

/**
 * 全角色扫一遍，触发所有满足阈值的 box 压缩（手动维护接口）。
 */
export async function compressAllEligibleBoxes(
    charId: string,
    llmConfig: LightLLMConfig,
    embeddingConfig: EmbeddingConfig,
    charName: string,
    userName?: string,
): Promise<{ compressed: number; skipped: number }> {
    const allBoxes = await EventBoxDB.getByCharId(charId);
    const eligible = allBoxes.filter(b => b.liveMemoryIds.length >= EVENT_BOX_COMPRESSION_THRESHOLD);
    return maybeCompressEventBoxes(eligible.map(b => b.id), llmConfig, embeddingConfig, charName, userName);
}
