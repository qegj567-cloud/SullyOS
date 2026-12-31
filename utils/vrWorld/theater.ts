/**
 * 彼方·剧院 —— LLM 编排管线（脚本生成/润色、演员意见收集、导演整合）。
 *
 * 把所有 LLM 调用集中在这里，UI 只管交互。API 通道与彼方其它功能一致：
 * 角色无关的调用走 彼方独立 API（getVRApi）→ 回落聊天默认 apiConfig；演员意见
 * 这种"角色自己说话"的调用，走 buildChatRequestPayload（ContextBuilder + 记忆宫殿）
 * 拿到该角色完整人设上下文，跟 runSession 自由活动一致。
 */

import type {
    CharacterProfile, UserProfile, GroupProfile, APIConfig, Emoji, EmojiCategory,
    VRScript, VRCastAssign, VRActorNote, VRStageMode,
} from '../../types';
import { DB } from '../db';
import { ownOutputLimit, type OutputLimitSource } from '../outputLimit';
import { getVRApi } from './vrApi';
import { resolveAuxiliaryApi } from '../apiSlots';
import { withReasoningEffort } from '../reasoningEffort';
import { buildChatRequestPayload } from '../chatRequestPayload';
import { extractContent, safeFetchJson } from '../safeApi';
import type { ApiCallMeta } from '../apiCallLog';
import { STAGE_BUBBLE_MAX } from './constants';
import {
    buildLLMScriptTurn, buildPolishTurn, parseScriptOutput, type ParsedScript,
    buildActorReviewTurn, parseActorReview,
    buildActorsBatchTurn, parseActorsBatch, hasActorReview,
    buildDirectorTurn, parseDirectorOutput, isStageableScript, type ParsedDirector,
} from './prompts';

export interface TheaterApi extends OutputLimitSource { baseUrl: string; apiKey: string; model: string; reasoningEffort?: APIConfig['reasoningEffort']; }

/** 解析剧院要用的 API（彼方独立 API → 聊天默认）。 */
export async function resolveTheaterApi(apiConfig: APIConfig): Promise<TheaterApi | null> {
    const api = resolveAuxiliaryApi(await getVRApi(), apiConfig);
    if (!api?.baseUrl) return null;
    return { baseUrl: api.baseUrl.replace(/\/+$/, ''), apiKey: api.apiKey || 'sk-none', model: api.model, reasoningEffort: api.reasoningEffort, maxTokens: api.maxTokens, maxTokensSource: api.maxTokensSource };
}

async function chat(
    api: TheaterApi,
    messages: Array<{ role: string; content: any }>,
    temperature: number,
    meta: Partial<ApiCallMeta> & { purpose: string },
    signal?: AbortSignal,
): Promise<string> {
    const data: any = await safeFetchJson(`${api.baseUrl}/chat/completions`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey}` },
        body: JSON.stringify(withReasoningEffort({ model: api.model, messages, temperature, stream: false, ...ownOutputLimit(api) }, api)),
    }, 2, 0, { appId: 'vrworld', appName: '彼方', ...meta });
    return extractContent(data);
}

/** 角色无关上下文（UI 注入一次）。 */
export interface TheaterCtx {
    characters: CharacterProfile[];
    userProfile: UserProfile;
    groups: GroupProfile[];
    emojis: Emoji[];
    categories: EmojiCategory[];
}

/** 导演用的精简人设：姓名 + 核心指令 + 世界观/补充设定（OOC 已在演员重写台词那步处理）。 */
const directorPersona = (ch: CharacterProfile): string => [
    `姓名：${ch.name}`,
    `核心指令：${(ch.systemPrompt || '').trim() || '（无）'}`,
    (ch.worldview || '').trim() ? `世界观 / 补充设定：${ch.worldview!.trim()}` : '',
].filter(Boolean).join('\n');

/** 较完整人设（核心性格 + 世界观，不切片）—— 给"固定两次"批量模式用，平衡长度。 */
const personaBrief = (ch: CharacterProfile): string =>
    [ch.systemPrompt, ch.worldview && `世界观：${ch.worldview}`].filter(Boolean).join('\n').trim() || '（无设定）';

/** 用户给个 brief（可带写作风格预设），让 LLM 代写一出剧本。 */
export async function generateScript(brief: string, api: TheaterApi, presetPrompt?: string, signal?: AbortSignal): Promise<ParsedScript> {
    const script = parseScriptOutput(await chat(api, [{ role: 'user', content: buildLLMScriptTurn(brief, presetPrompt) }], 0.9, { purpose: '剧院生成剧本' }, signal));
    if (!isStageableScript(script)) throw new Error('模型没有按剧本格式回复。请重试。');
    return script;
}

/** 按写作风格预设 + 额外要求润色重写一份剧本正文。 */
export async function polishScript(body: string, presetPrompt: string, extra: string, api: TheaterApi, signal?: AbortSignal): Promise<ParsedScript> {
    const raw = await chat(api, [{ role: 'user', content: buildPolishTurn(body, presetPrompt, extra) }], 0.9, { purpose: '剧院润色剧本' }, signal);
    // 结果会替换原正文，只认完整的正文标签，不用整段原文兜底
    if (!/<正文>\s*\S[\s\S]*<\/正文>/.test(raw)) throw new Error('模型没有按剧本格式回复，原剧本未改动。请重试。');
    return parseScriptOutput(raw);
}

const castLineOf = (cast: VRCastAssign[]) => cast.map(c => `${c.actorName} 饰 ${c.roleName}`).join('；');

const isNoteOf = (a: VRCastAssign) => (n: VRActorNote) => !n.failed && n.roleName === a.roleName && n.actorId === a.actorId;

/** 按 cast 顺序排好全体意见：没收到的用占位（只给界面看，照原本演），NPC 直接就位。 */
export function arrangeNotes(cast: VRCastAssign[], received: VRActorNote[]): VRActorNote[] {
    return cast.map(a => {
        const base = { actorId: a.actorId, actorName: a.actorName, roleName: a.roleName, attitude: '配合', cooperative: true };
        if (a.isNpc) return { ...base, note: '（NPC 演员就位，听导演调度）' };
        return received.find(isNoteOf(a)) ?? { ...base, note: '（没能读完剧本，先就位了）', failed: true };
    });
}

export interface CollectNotesOptions {
    /** 已经收到的意见；这些演员不再请求 */
    received?: VRActorNote[];
    signal?: AbortSignal;
    /** 每收到一份就调一次，停止或部分失败时已收到的都在 */
    onNote?: (note: VRActorNote) => Promise<void> | void;
}

const toNote = (a: VRCastAssign, p: ReturnType<typeof parseActorReview>): VRActorNote =>
    ({ actorId: a.actorId, actorName: a.actorName, roleName: a.roleName, note: p.note, lines: p.lines, taboo: p.taboo, direction: p.direction, attitude: p.attitude, cooperative: p.cooperative });

/** 逐角色模式：一个 char 演员一次 LLM（带各自 ContextBuilder + 记忆）。 */
async function reviewByRole(script: VRScript, cast: VRCastAssign[], a: VRCastAssign, char: CharacterProfile, ctx: TheaterCtx, api: TheaterApi, signal?: AbortSignal): Promise<VRActorNote> {
    const contextLimit = char.contextLimit || 200;
    const historyMsgs = await DB.getRecentMessagesByCharId(char.id, contextLimit);
    const mates = cast.map(c => c.actorName).filter(n => n !== char.name);
    // 名字权重加重：重复同台演员名 + 显式问关系/印象，便于召回角色之间的过往
    const recallQueryHint = mates.length > 0
        ? `彼方剧院和这些人同台演戏：${mates.join('、')}。\n${mates.join(' ')} ${mates.join(' ')}\n我对${mates.join('、')}的印象、我和 ta 们的关系与过往。`
        : `彼方剧院排戏《${script.title}》。`;
    const payload = await buildChatRequestPayload({
        scene: 'apps.vrTheater',
        char, userProfile: ctx.userProfile, groups: ctx.groups, emojis: ctx.emojis, categories: ctx.categories,
        historyMsgs, contextLimit, recallQueryHint,
    });
    const userTurn = buildActorReviewTurn(script.body, a.roleName, castLineOf(cast), char.name);
    const out = await chat(
        api,
        [{ role: 'system', content: payload.systemPrompt }, ...payload.cleanedApiMessages, { role: 'user', content: userTurn }],
        0.9,
        { charId: char.id, charName: char.name, purpose: '剧院演员审本' },
        signal,
    );
    if (!hasActorReview(out)) throw new Error('模型没有按格式给出演员意见。请重试。');
    return toNote(a, parseActorReview(out));
}

/** 两次调用模式：一次让 LLM 同时扮演所有 char 演员给意见（省，可能 OOC）。 */
async function reviewBatch(script: VRScript, charAssigns: VRCastAssign[], ctx: TheaterCtx, api: TheaterApi, signal?: AbortSignal): Promise<VRActorNote[]> {
    const castForBatch = charAssigns.map(a => {
        const ch = ctx.characters.find(c => c.id === a.actorId);
        return { roleName: a.roleName, actorName: a.actorName, persona: ch ? personaBrief(ch) : '' };
    });
    const sys = '你是一个多角色扮演引擎。下面会给你若干演员各自的人设，请分别站在他们各自的立场和性格回应，保持每人独立、别串味，态度也别整齐划一。';
    const out = await chat(api, [
        { role: 'system', content: sys },
        { role: 'user', content: buildActorsBatchTurn(script.title, script.logline, script.body, castForBatch) },
    ], 0.9, { purpose: '剧院批量审本' }, signal);
    const parsed = parseActorsBatch(out);
    return charAssigns.flatMap(a => parsed[a.actorName] ? [toNote(a, parsed[a.actorName])] : []);
}

/**
 * 收集演员对剧本的意见，经 onNote 逐份交出。NPC 不调 LLM；received 里已有的不重复请求。
 * 有人没给出意见时，等其他人都结束后抛出第一个原因；停止时抛 AbortError。
 */
export async function collectActorNotes(script: VRScript, cast: VRCastAssign[], mode: VRStageMode, ctx: TheaterCtx, api: TheaterApi, { received = [], signal, onNote }: CollectNotesOptions = {}): Promise<void> {
    const pending = cast.filter(a => !a.isNpc && !received.some(isNoteOf(a)) && ctx.characters.some(c => c.id === a.actorId));
    if (pending.length === 0) return;
    const deliver = async (note: VRActorNote) => { signal?.throwIfAborted(); await onNote?.(note); };
    if (mode === 'two-call') {
        const notes = await reviewBatch(script, pending, ctx, api, signal);
        for (const note of notes) await deliver(note);
        if (notes.length < pending.length) throw new Error('模型没有按格式给出全部演员的意见。请重试。');
        return;
    }
    const failures: unknown[] = [];
    await Promise.all(pending.map(async a => {
        try {
            await deliver(await reviewByRole(script, cast, a, ctx.characters.find(c => c.id === a.actorId)!, ctx, api, signal));
        } catch (error) {
            signal?.throwIfAborted();
            if (failures.length) console.warn('[Theater] 演员意见生成失败', error);
            failures.push(error);
        }
    }));
    if (failures.length) throw failures[0];
}

/** char 演员人数（= 这次编排会吃的 LLM 调用基数，导演再 +1）。 */
export function charActorCount(cast: VRCastAssign[]): number {
    return cast.filter(c => !c.isNpc).length;
}

/** 导演整合：原剧本 + 角色本色 + 演员自重写台词 + 用户硬性要求 → 最终演出脚本 + 锐评 + 评级。 */
export async function runDirector(script: VRScript, cast: VRCastAssign[], notes: VRActorNote[], ctx: TheaterCtx, api: TheaterApi, userRequirement?: string, signal?: AbortSignal): Promise<ParsedDirector> {
    // 给导演注入每位演员的本色，避免导演反手把角色写 OOC
    const personas = cast.map(c => {
        if (c.isNpc) return { actorName: c.actorName, roleName: c.roleName, persona: '即兴客串的 NPC，无固定人设，可自由塑造' };
        const ch = ctx.characters.find(x => x.id === c.actorId);
        return { actorName: c.actorName, roleName: c.roleName, persona: ch ? directorPersona(ch) : '（未知）' };
    });
    const out = await chat(api, [{
        role: 'user',
        content: buildDirectorTurn(
            script.title, script.logline, script.body,
            cast.map(c => ({ roleName: c.roleName, actorName: c.actorName })),
            personas, notes.filter(n => !n.failed), STAGE_BUBBLE_MAX, userRequirement,
        ),
    }], 0.85, { purpose: '剧院导演整合' }, signal);
    const directed = parseDirectorOutput(out);
    if (!directed.stage.some(b => (b.kind === 'line' || b.kind === 'narration') && b.text)) throw new Error('没有按格式交出终本。请重试。');
    return directed;
}
