/**
 * Local Context Analyzer。
 *
 * Analyzer 本身不调 LLM、不做检索，只回答：当前话语在这一刻像什么交流动作。
 * 关键词只是一组加分证据，最终连续信号还会同时看长度、论元是否完整、
 * 近邻上下文是否已有明确先行词、整句是否自足，以及表面的互动能量。
 * 配了决策模型时，pipeline 把它对三个提示条件（是否承接、是否报结果、承接对象是否不明）
 * 的判断作为覆盖表传进来（contextDecisions.ts 发请求）；数值信号照旧按规则算，只进 Trace。
 */

import type { Message } from '../../types';
import { sanitizeQuerySourceMessages } from './querySanitizer';

export type RecallGateReason =
    | 'no_current_user_text'
    | 'short_message'
    | 'reference_signal'
    | 'result_predicate'
    | 'missing_explicit_arguments'
    | 'recent_context_insufficient'
    | 'recent_context_sufficient'
    | 'self_contained_structure';

export interface RecallGateFeatures {
    meaningfulLength: number;
    shortMessage: boolean;
    hasReferenceSignal: boolean;
    hasResultPredicate: boolean;
    hasExplicitArgumentStructure: boolean;
    explicitAnchorCount: number;
    missingExplicitArguments: boolean;
    recentContextAnchorCount: number;
    recentContextSufficient: boolean;
    selfContained: boolean;
}

/**
 * 0..1 的结构信号快照。它们共同贡献 Gate 分数；任何单一正则信号都没有否决权。
 */
export interface RecallGateContributions {
    shortness: number;
    missingArguments: number;
    resultPredicate: number;
    deicticReference: number;
    explicitEntity: number;
    recentAntecedent: number;
    querySelfSufficiency: number;
}

export interface ContextSignals {
    /** 当前话语依赖刚才对话或既有事件才能成立的程度。 */
    continuationNeed: number;
    /** 当前话语存在多个可能承接对象的程度。 */
    ambiguity: number;
    /** 当前话语不借助前情也能独立理解的程度。 */
    selfSufficiency: number;
    /** 当前话语像一次结果落地或进展更新的程度。 */
    resultUpdate: number;
    /** 当前话语是否已给出明确、可直接查找的实体。 */
    explicitEntity: number;
    /** 纯表面统计：短促程度。 */
    brevity: number;
    /** 纯表面统计：感叹、重复字符、emoji 与连续气泡共同形成的能量。 */
    energy: number;
}

/** 决策模型能复核的三个提示条件：continuation 对应 shouldGuide，另两个对应【语境承接】里的附加句。 */
export type LocalContextDecisionKey = 'continuation' | 'resultUpdate' | 'ambiguity';
/** 已按置信度挑过的模型答案；表里没有的条件照规则算。 */
export type LocalContextOverrides = Partial<Record<LocalContextDecisionKey, boolean>>;

export interface LocalContextAnalysis {
    analyzable: boolean;
    shouldGuide: boolean;
    score: number;
    reasons: RecallGateReason[];
    features: RecallGateFeatures;
    gateContributions: RecallGateContributions;
    signals: ContextSignals;
    /** 只在用了决策模型答案时出现：采纳了的条件及其取值；revised 是和规则结论不同的条件。 */
    decision?: Partial<Record<LocalContextDecisionKey, boolean>> & { revised: LocalContextDecisionKey[] };
}

export const RECALL_GATE_ROUTE_THRESHOLD = 0.62;
const RESULT_UPDATE_GUIDE_THRESHOLD = 0.4;
const AMBIGUITY_GUIDE_THRESHOLD = 0.5;

const REFERENCE_SIGNAL_RE = /(?:那个|这个|那些|这些|那件事|这件事|之前那个|之前的|还是那个|这样|那样|怎么又|果然|又来|又是|\bta\b|她|他|它)/iu;
const RESULT_PREDICATE_RE = /(?:过了|通过了|成了|没成|成功了|失败了|好了|搞定了|结束了|出来了|到了|来了|走了|没了|赢了|输了|批了|拒了|录取了|挂了|崩了|修好了|办好了)(?:[!！?？。…]*)$/u;
// 弱词根只是一名“证人”：允许口语尾缀降低确定度，但不单独决定是否给出语境提示。
const RESULT_PREDICATE_ROOT_RE = /(?:通过|成功|失败|搞定|结束|出来|录取|修好|办好|没成|过|成|赢|输|批|拒|挂|崩)/u;
const CONCRETE_ANCHOR_RE = /(?:考试|成绩|面试|申请|审核|项目|文件|方案|报告|论文|比赛|证书|驾照|订单|快递|手术|检查|作业|任务|账号|数据|照片|视频|合同|工作|学校|公司|医院|课程|活动|会议|行程|车票|机票|房子|租约|offer)/giu;
const QUOTED_ANCHOR_RE = /[「『《“"【]([^」』》”"】]{2,40})[」』》”"】]/gu;
const ALNUM_ANCHOR_RE = /(?:[A-Za-z][A-Za-z0-9._-]{1,30}|\d{2,}(?:[-/.年月日号]\d{1,4})*)/gu;
const DETERMINED_NOUN_RE = /(?:这个|那个|这份|那份|这场|那场|这次|那次)([\p{Script=Han}]{2,6})(?=$|[，。！？、\s]|给|发|交|放|拿|做|改|删|传|提|处|完|好|坏|成)/gu;
const EXPLICIT_ARGUMENT_RE = /(?:我|你|他|她|它|[\p{Script=Han}]{2,8})(?:今天|昨天|刚才|已经|终于|后来|又)?把.{2,24}(?:给|发给|交给|放到|拿到|提交|处理|改完|删掉|传给)/u;
const EXPLICIT_LOCATION_ACTION_RE = /(?:去|来|到|在)[\p{Script=Han}]{2,10}(?:开会|出差|上班|上课|考试|面试|找人|见面|办事|学习|工作)/u;
const COMPETING_ANTECEDENT_RE = /(?:和|还是|或者|或是|以及|、|分别|两个|几个)/u;

function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}

function meaningfulLength(text: string): number {
    return Array.from(text.replace(/[\s\p{P}\p{S}]/gu, '')).length;
}

function collectExplicitAnchors(text: string): string[] {
    const anchors = new Set<string>();
    for (const match of text.matchAll(CONCRETE_ANCHOR_RE)) anchors.add(match[0].toLowerCase());
    for (const match of text.matchAll(QUOTED_ANCHOR_RE)) anchors.add(match[1].trim().toLowerCase());
    for (const match of text.matchAll(ALNUM_ANCHOR_RE)) anchors.add(match[0].toLowerCase());
    for (const match of text.matchAll(DETERMINED_NOUN_RE)) anchors.add(match[1].toLowerCase());
    return [...anchors];
}

function emptyFeatures(): RecallGateFeatures {
    return {
        meaningfulLength: 0,
        shortMessage: false,
        hasReferenceSignal: false,
        hasResultPredicate: false,
        hasExplicitArgumentStructure: false,
        explicitAnchorCount: 0,
        missingExplicitArguments: true,
        recentContextAnchorCount: 0,
        recentContextSufficient: false,
        selfContained: false,
    };
}

function emptyContributions(): RecallGateContributions {
    return {
        shortness: 0,
        missingArguments: 0,
        resultPredicate: 0,
        deicticReference: 0,
        explicitEntity: 0,
        recentAntecedent: 0,
        querySelfSufficiency: 1,
    };
}

function emptySignals(): ContextSignals {
    return {
        continuationNeed: 0,
        ambiguity: 0,
        selfSufficiency: 1,
        resultUpdate: 0,
        explicitEntity: 0,
        brevity: 0,
        energy: 0,
    };
}

function splitCurrentUserBurst(messages: Message[]): { current: Message[]; context: Message[] } {
    if (messages.length === 0) return { current: [], context: [] };
    let end = messages.length - 1;
    // 允许末尾夹一两条隐藏 system 标记，但不跨过 assistant 冒充当前 user 轮。
    while (end >= 0 && messages[end].role === 'system') end -= 1;
    if (end < 0 || messages[end].role !== 'user') return { current: [], context: messages };

    let start = end;
    while (start > 0 && messages[start - 1].role === 'user') start -= 1;
    return {
        current: messages.slice(start, end + 1),
        context: messages.slice(0, start),
    };
}

/**
 * 纯本地闸门。返回值不含原句，所以可以安全写进 Recall Trace。
 */
export function analyzeLocalContext(
    messages: Message[],
    charName?: string,
    userName?: string,
    explicitEntityPresent: boolean = false,
    overrides?: LocalContextOverrides,
): LocalContextAnalysis {
    const { current, context } = splitCurrentUserBurst(messages);
    const safeCurrent = sanitizeQuerySourceMessages(current, charName, userName);
    const currentText = safeCurrent.map(message => message.content.trim()).filter(Boolean).join('\n');
    if (!currentText) {
        return {
            analyzable: false,
            shouldGuide: false,
            score: 0,
            reasons: ['no_current_user_text'],
            features: emptyFeatures(),
            gateContributions: emptyContributions(),
            signals: emptySignals(),
        };
    }

    const length = meaningfulLength(currentText);
    const shortMessage = length <= 12;
    const hasReferenceSignal = REFERENCE_SIGNAL_RE.test(currentText);
    const hasResultPredicate = RESULT_PREDICATE_RE.test(currentText);
    const explicitAnchors = collectExplicitAnchors(currentText);
    const hasExplicitArgumentStructure = EXPLICIT_ARGUMENT_RE.test(currentText)
        || EXPLICIT_LOCATION_ACTION_RE.test(currentText);
    const selfContained = hasExplicitArgumentStructure
        || (explicitAnchors.length > 0 && length >= 7);
    const missingExplicitArguments = !selfContained;

    const safeContext = sanitizeQuerySourceMessages(context.slice(-6), charName, userName);
    const contextText = safeContext.map(message => message.content.trim()).filter(Boolean).join('\n');
    const contextAnchors = collectExplicitAnchors(contextText);
    // 有明确对象但同时列了多个备选，仍然不足以本地消歧。
    const hasCompetingAntecedents = contextAnchors.length > 1
        && COMPETING_ANTECEDENT_RE.test(contextText);
    const recentContextSufficient = contextAnchors.length > 0 && !hasCompetingAntecedents;

    const resultPredicate = hasResultPredicate
        ? 1
        : RESULT_PREDICATE_ROOT_RE.test(currentText) ? 0.45 : 0;
    const deicticReference = hasReferenceSignal ? 1 : 0;
    const explicitEntity = explicitEntityPresent ? 1 : clamp01(explicitAnchors.length);
    const recentAntecedent = recentContextSufficient
        ? 1
        : contextAnchors.length > 0 ? 0.35 : 0;

    // 极短的完整寒暄/反应通常无需检索；一旦有承接证据，就不应用长度把它挡掉。
    const bareShortUtterance = length <= 3 && resultPredicate === 0 && deicticReference === 0;
    const querySelfSufficiency = selfContained
        ? 1
        : explicitAnchors.length > 0 ? 0.55
        : bareShortUtterance ? 0.85
        : length >= 10 ? 0.35
        : 0.15;
    const gateContributions: RecallGateContributions = {
        shortness: clamp01((18 - length) / 16),
        missingArguments: missingExplicitArguments ? 1 : 0,
        resultPredicate,
        deicticReference,
        explicitEntity,
        recentAntecedent,
        querySelfSufficiency,
    };

    // 正则只提供加分。即使没有命中结果词，短、缺参、低自足度的结构组合也能触发语境提示。
    const score = clamp01(
        gateContributions.shortness * 0.22
        + gateContributions.missingArguments * 0.22
        + gateContributions.resultPredicate * 0.18
        + gateContributions.deicticReference * 0.18
        + (1 - gateContributions.querySelfSufficiency) * 0.16
        + (1 - gateContributions.recentAntecedent) * 0.12
        - gateContributions.explicitEntity * 0.22,
    );
    const hasStructuralNeed = gateContributions.missingArguments >= 0.7
        || gateContributions.deicticReference >= 0.35
        || gateContributions.querySelfSufficiency < 0.45;
    const ruleShouldGuide = score >= RECALL_GATE_ROUTE_THRESHOLD
        && !recentContextSufficient
        && hasStructuralNeed;

    const punctuationCount = (currentText.match(/[!！?？]/gu) || []).length;
    const emojiCount = (currentText.match(/\p{Extended_Pictographic}/gu) || []).length;
    const hasRepeatedCharacter = /(.)\1{2,}/u.test(currentText);
    const energy = clamp01(
        punctuationCount * 0.18
        + emojiCount * 0.2
        + (hasRepeatedCharacter ? 0.28 : 0)
        + Math.max(0, current.length - 1) * 0.12
        + (resultPredicate > 0 ? 0.12 : 0),
    );
    const ambiguity = clamp01(
        gateContributions.missingArguments * 0.42
        + gateContributions.deicticReference * 0.24
        + (1 - gateContributions.querySelfSufficiency) * 0.22
        + (hasCompetingAntecedents ? 0.24 : 0)
        - gateContributions.explicitEntity * 0.35
        - gateContributions.recentAntecedent * 0.28,
    );
    const signals: ContextSignals = {
        continuationNeed: score,
        ambiguity,
        selfSufficiency: gateContributions.querySelfSufficiency,
        resultUpdate: gateContributions.resultPredicate,
        explicitEntity: gateContributions.explicitEntity,
        brevity: gateContributions.shortness,
        energy,
    };

    const reasons: RecallGateReason[] = [];
    if (shortMessage) reasons.push('short_message');
    if (hasReferenceSignal) reasons.push('reference_signal');
    if (hasResultPredicate) reasons.push('result_predicate');
    if (missingExplicitArguments) reasons.push('missing_explicit_arguments');
    if (recentContextSufficient) reasons.push('recent_context_sufficient');
    else reasons.push('recent_context_insufficient');
    if (selfContained) reasons.push('self_contained_structure');

    const ruleConditions: Record<LocalContextDecisionKey, boolean> = {
        continuation: ruleShouldGuide,
        resultUpdate: signals.resultUpdate >= RESULT_UPDATE_GUIDE_THRESHOLD,
        ambiguity: signals.ambiguity >= AMBIGUITY_GUIDE_THRESHOLD,
    };
    const decidedKeys = (Object.keys(ruleConditions) as LocalContextDecisionKey[])
        .filter(key => overrides?.[key] !== undefined);
    const decision = decidedKeys.length
        ? {
            ...Object.fromEntries(decidedKeys.map(key => [key, overrides![key]])),
            revised: decidedKeys.filter(key => overrides![key] !== ruleConditions[key]),
        }
        : undefined;

    return {
        analyzable: true,
        shouldGuide: overrides?.continuation ?? ruleShouldGuide,
        score,
        reasons,
        features: {
            meaningfulLength: length,
            shortMessage,
            hasReferenceSignal,
            hasResultPredicate,
            hasExplicitArgumentStructure,
            explicitAnchorCount: explicitAnchors.length,
            missingExplicitArguments,
            recentContextAnchorCount: contextAnchors.length,
            recentContextSufficient,
            selfContained,
        },
        gateContributions,
        signals,
        ...(decision ? { decision } : {}),
    };
}

/**
 * 把本地数字翻译成主模型能自然使用的当轮理解提示。只描述应如何读这句话，
 * 不替模型指定具体事件，不改变角色身份、立场或语言人格。
 */
export function renderLocalContextGuidance(analysis: LocalContextAnalysis | undefined): string {
    if (!analysis?.analyzable || !analysis.shouldGuide) return '';

    const lines = [
        '### 【语境承接】',
        '对方这轮在承接刚才或既有事件（可能省略了对象）。请结合紧邻对话和已召回记忆理解，不要因句子短就当成无关新话题。',
    ];
    if (analysis.decision?.resultUpdate ?? (analysis.signals.resultUpdate >= RESULT_UPDATE_GUIDE_THRESHOLD)) {
        lines.push('这像一次结果落地或进展更新。先按你的性格接住结果和对方此刻的情绪，再决定是否追问细节，不要先输出分析报告。');
    }
    if (analysis.decision?.ambiguity ?? (analysis.signals.ambiguity >= AMBIGUITY_GUIDE_THRESHOLD)) {
        // ambiguity 是指代/对象不明确的信号，不代表确实查到了相互冲突的记忆。
        lines.push('若现有线索互相冲突，保留不确定或按你的方式自然确认，不要擅自补成唯一答案。');
    }
    lines.push('（本条只影响理解与反应顺序，你的性格、立场和惯用表达不变。）');
    return `${lines.join('\n')}\n\n`;
}
