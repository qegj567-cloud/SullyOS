// 轮询模式的整轮编排：成员并行写草稿 → 一次编排排成时间线（顺带写群友的话）→ 被点名的成员依次补改 → 按序播放。
// 纯函数，设计见 docs/group-chat.md「轮询模式」。
import { describeGenerationError } from '../generationRuns';
import type { GroupNpc, Message } from '../../types';
import { splitInlineThinking } from '../assistantThinking';
import { isOutputLimitError, outputLimitIncompleteMessage, outputLimitShortMessage, outputLimitTruncatedNote } from '../outputLimit';
import { describeRevisionBubble } from '../chatRerollPrompt';
import { extractPacketCommands } from './redpacket';
import { stripCustomAppShortcutText } from '../customApps/shortcutText';
import { describeShortcutTags, stripShortcutsInPrivate } from './appShortcuts';

// ─── 草稿 ───

export type DraftKind = 'say' | 'wait' | 'skip';

export interface MemberDraft {
    charId: string;
    name: string;
    /** 这位成员在本轮的字母代号（A、B…），编排和点名都用它指人。 */
    letter: string;
    kind: DraftKind;
    /** kind 为 say 时的发言，一项一个气泡单位，按草稿顺序。 */
    lines: string[];
    /** 只有悄悄话、或只有写坏的快捷方式标签的几条：不编号、不给编排和别人看，播放时放在这位成员第一条群发言之前（没有就放最后）。 */
    privateLines?: string[];
    /** [[WAIT: 理由]] 的理由，只给编排看，不显示。 */
    waitReason?: string;
    /** 草稿请求带回的心象，挂到这位成员在最终时间线里的第一条上。 */
    psyche?: string;
    /** 草稿那次输出被输出上限截断。 */
    truncated?: boolean;
}

const WAIT_PATTERN = /\[\[\s*WAIT\s*(?:[:：]\s*([\s\S]*?))?\]\]/i;
export const GROUP_WAIT_REASON_MAX = 80;

/** 成员在本轮的字母代号：A…Z，再往后用 M27 这类，保证唯一。 */
export function draftLetter(index: number): string {
    return index < 26 ? String.fromCharCode(65 + index) : `M${index + 1}`;
}

/**
 * 草稿正文拆成气泡单位。按行拆，但跨行的块整块留在一起：<翻译>/<翻譯>…</翻译>、<语音>…</语音>、<字幕>…</字幕>、
 * <原文>…</原文>、<译文>…</译文>、[[PRIVATE: …]]、[html]…[/html]；语音后面紧跟的字幕、原文后面紧跟的译文并进同一条
 * （拆开的话后半截会被当成孤立标签剥掉）；单独一行的 [[QUOTE: …]] 跟下一行合并（引用挂在它后面那条气泡上）。
 */
export function splitDraftLines(content: string): string[] {
    const units: string[] = [];
    let current: string[] = [];
    let pendingQuote = '';
    const depth = BLOCK_PAIRS.map(() => 0);
    let privateOpen = false;
    const flush = () => {
        const text = current.join('\n').trim();
        current = [];
        if (!text) return;
        units.push(pendingQuote ? `${pendingQuote}\n${text}` : text);
        pendingQuote = '';
    };
    const track = (line: string) => {
        BLOCK_PAIRS.forEach(([open, close], i) => {
            depth[i] = Math.max(0, depth[i] + (line.match(open) || []).length - (line.match(close) || []).length);
        });
        privateOpen = scanPrivate(line, privateOpen);
    };
    const inBlock = () => privateOpen || depth.some(d => d > 0);
    for (const raw of String(content ?? '').split(/\r?\n/)) {
        const line = raw.trimEnd();
        if (inBlock()) {
            current.push(line);
            track(line);
            if (!inBlock()) flush();
            continue;
        }
        if (!line.trim()) continue;
        // 字幕跟着上一条语音、译文跟着上一条原文：把上一条拿回来接着拼
        const previous = units[units.length - 1];
        if (previous && !pendingQuote && ((/^\s*<字幕/.test(line) && /<\/[语語]音>\s*$/.test(previous))
            || (/^\s*<[译譯]文/.test(line) && /<\/原文>\s*$/.test(previous)))) {
            units.pop();
            current.push(previous);
        } else if (/^\s*\[{1,2}\s*(?:QUOTE|引用)\s*[:：][^\]]*\]{1,2}\s*$/i.test(line)) {
            pendingQuote = pendingQuote ? `${pendingQuote}\n${line.trim()}` : line.trim();
            continue;
        }
        current.push(line);
        track(line);
        if (!inBlock()) flush();
    }
    flush();
    if (pendingQuote) units.push(pendingQuote);
    return units;
}

const BLOCK_PAIRS: [RegExp, RegExp][] = [
    [/<翻[译譯]/g, /<\/翻[译譯]>/g],
    [/<[语語]音/g, /<\/[语語]音>/g],
    [/<字幕/g, /<\/字幕>/g],
    [/<原文/g, /<\/原文>/g],
    [/<[译譯]文/g, /<\/[译譯]文>/g],
    [/\[html\]/gi, /\[\/html\]/gi],
];

/** 逐个找 [[PRIVATE 和它的 ]]，返回这一行结束时悄悄话是否还开着。 */
function scanPrivate(line: string, open: boolean): boolean {
    let rest = line;
    for (;;) {
        if (open) {
            const end = rest.indexOf(']]');
            if (end < 0) return true;
            rest = rest.slice(end + 2);
            open = false;
        }
        const start = rest.search(/\[\[\s*PRIVATE/i);
        if (start < 0) return false;
        rest = rest.slice(start + 2);
        open = true;
    }
}

const PRIVATE_BLOCK = /\[\[\s*PRIVATE\s*[:：][\s\S]*?\]\]/gi;
/** 去掉悄悄话：编排和其他成员只能看到这一部分。 */
export const withoutPrivate = (content: string) => content.replace(PRIVATE_BLOCK, '').trim();

/** 去掉悄悄话、红包命令和应用快捷方式标签后剩下的。 */
const spokenPart = (content: string) => stripCustomAppShortcutText(extractPacketCommands(withoutPrivate(content)).text).trim();

/** 这条会不会在群里落一条气泡（文字、表情或 HTML 卡片）：悄悄话、红包命令和应用快捷方式都不算。心象要挂在这样的一条上。 */
export function lineMakesBubble(content: string): boolean {
    return !!spokenPart(content);
}

/** 这条会不会落一条文字气泡：截断标记只挂在文字气泡上（同 dispatch 的 lastTextId）。 */
export function lineMakesText(content: string): boolean {
    return !!spokenPart(content)
        .replace(/\[html\][\s\S]*?\[\/html\]/gi, '')
        .replace(/\[{1,2}\s*SEND_EMOJI\s*[:：][^\]]*\]{1,2}/gi, '')
        .replace(/\[{1,2}\s*(?:QUOTE|引用)\s*[:：][^\]]*\]{1,2}/gi, '')
        .trim();
}

/**
 * 一位成员的草稿：readRoundRobinReply 已经剥掉思考、[[SKIP]] 和名字前缀。
 * 写了 [[WAIT: 理由]] 就算等待，同一条里的其他正文不发（等待就是想先看别人怎么说）。
 */
export function parseMemberDraft(
    member: { charId: string; name: string; letter: string },
    reply: { skipped: boolean; content: string; psyche?: string },
    truncated = false,
): MemberDraft {
    const base = { ...member, lines: [] as string[], ...(reply.psyche ? { psyche: reply.psyche } : {}), ...(truncated ? { truncated } : {}) };
    if (reply.skipped) return { ...base, kind: 'skip' };
    const wait = reply.content.match(WAIT_PATTERN);
    if (wait) {
        const reason = Array.from((wait[1] || '').trim()).slice(0, GROUP_WAIT_REASON_MAX).join('');
        return { ...base, kind: 'wait', ...(reason ? { waitReason: reason } : {}) };
    }
    const units = splitDraftLines(stripShortcutsInPrivate(reply.content));
    // 只有写坏的快捷方式标签的那条去掉标签就是空的，和悄悄话放一起：不占编号，播放时照样走派发、留下日志
    const isVisible = (unit: string) => !!describeShortcutTags(withoutPrivate(unit));
    const lines = units.filter(isVisible);
    const privateLines = units.filter(unit => !isVisible(unit));
    const withPrivate = privateLines.length ? { privateLines } : {};
    return lines.length ? { ...base, ...withPrivate, kind: 'say', lines } : { ...base, ...withPrivate, kind: 'skip' };
}

export const draftRef = (draft: Pick<MemberDraft, 'letter'>, index: number) => `${draft.letter}${index + 1}`;

// ─── 时间线 ───

export type TimelineLine =
    /** 成员的话。ref 是草稿里的编号；点名时新插入的没有 ref。 */
    | { speaker: 'member'; charId: string; content: string; ref?: string }
    | { speaker: 'npc'; charId: string; content: string };

/** 编排失败或没有可用的主 API 时：成员按顺序发各自的草稿，等待的当沉默，群友这轮不说话。 */
export function fallbackTimeline(drafts: readonly MemberDraft[]): TimelineLine[] {
    return drafts.flatMap(draft => draft.kind === 'say'
        ? draft.lines.map((content, i) => ({ speaker: 'member' as const, charId: draft.charId, content, ref: draftRef(draft, i) }))
        : []);
}

export interface OrchestrationResult {
    timeline: TimelineLine[];
    callbacks: { charId: string; reason: string }[];
}

const stripWrapping = (raw: string) => splitInlineThinking(String(raw ?? '')).content.replace(/```[a-zA-Z]*/g, '').trim();

/** 解析编排输出：{timeline, callbacks}；也认只有一个 timeline 数组的写法。认不出返回 null。 */
export function parseOrchestration(raw: string): { timeline: unknown[]; callbacks: unknown[] } | null {
    const text = stripWrapping(raw);
    const first = text.indexOf('{');
    const last = text.lastIndexOf('}');
    if (first !== -1 && last > first) {
        try {
            const parsed = JSON.parse(text.slice(first, last + 1));
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.timeline)) {
                return { timeline: parsed.timeline, callbacks: Array.isArray(parsed.callbacks) ? parsed.callbacks : [] };
            }
        } catch { /* 试试裸数组 */ }
    }
    const arrStart = text.indexOf('[');
    const arrEnd = text.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
        try {
            const parsed = JSON.parse(text.slice(arrStart, arrEnd + 1));
            if (Array.isArray(parsed)) return { timeline: parsed, callbacks: [] };
        } catch { /* 认不出 */ }
    }
    return null;
}

/**
 * 校验编排结果，拼出时间线：
 * - 成员的话只认草稿编号，未知编号和重复编号丢掉；编排顺手给成员写的内容一律丢掉（成员的话只能是本人写的）；
 * - 每位成员自己的几条保持草稿里的先后（编排排乱了就按原位置换回来）；
 * - 时间线里漏掉的草稿按成员顺序、草稿顺序补在末尾，成员写的话不会丢；
 * - 群友的话只认在场群友；点名只认本群成员，同一人只点一次，按给出的顺序。
 */
export function assembleTimeline(
    drafts: readonly MemberDraft[],
    parsed: { timeline: unknown[]; callbacks: unknown[] },
    npcs: readonly Pick<GroupNpc, 'id' | 'name'>[],
): OrchestrationResult {
    const refs = new Map<string, { draft: MemberDraft; index: number }>();
    for (const draft of drafts) draft.lines.forEach((_, i) => refs.set(draftRef(draft, i), { draft, index: i }));
    const resolveNpc = (value: unknown) => {
        const key = String(value ?? '').trim();
        return npcs.find(npc => npc.id === key) || npcs.find(npc => npc.name === key);
    };
    const used = new Set<string>();
    const timeline: TimelineLine[] = [];
    for (const item of parsed.timeline) {
        if (typeof item === 'string') {
            const ref = item.trim().toUpperCase();
            if (refs.has(ref) && !used.has(ref)) { used.add(ref); timeline.push(memberLine(refs.get(ref)!, ref)); }
            continue;
        }
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        if (o.ref != null) {
            const ref = String(o.ref).trim().toUpperCase();
            if (refs.has(ref) && !used.has(ref)) { used.add(ref); timeline.push(memberLine(refs.get(ref)!, ref)); }
            continue;
        }
        const npc = resolveNpc(o.npc ?? o.charId);
        const content = typeof o.content === 'string' ? o.content.trim() : '';
        if (npc && content) timeline.push({ speaker: 'npc', charId: npc.id, content });
    }
    for (const draft of drafts) {
        draft.lines.forEach((_, i) => {
            const ref = draftRef(draft, i);
            if (!used.has(ref)) timeline.push(memberLine({ draft, index: i }, ref));
        });
    }
    // 每位成员自己的几条按草稿顺序放回他在时间线里占的那些位置（补在末尾的也算在内）
    for (const draft of drafts) {
        const slots = timeline.map((line, i) => (line.speaker === 'member' && line.charId === draft.charId ? i : -1)).filter(i => i >= 0);
        const ordered = slots.map(i => timeline[i]).sort((a, b) => refs.get((a as { ref: string }).ref)!.index - refs.get((b as { ref: string }).ref)!.index);
        slots.forEach((slot, k) => { timeline[slot] = ordered[k]; });
    }
    return { timeline, callbacks: resolveCallbacks(drafts, parsed.callbacks) };
}

function memberLine(entry: { draft: MemberDraft; index: number }, ref: string): TimelineLine {
    return { speaker: 'member', charId: entry.draft.charId, content: entry.draft.lines[entry.index], ref };
}

function resolveCallbacks(drafts: readonly MemberDraft[], raw: unknown[]): { charId: string; reason: string }[] {
    const result: { charId: string; reason: string }[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const o = item as Record<string, unknown>;
        const key = String(o.member ?? o.charId ?? o.name ?? '').trim();
        const draft = drafts.find(d => d.letter === key.toUpperCase() || d.charId === key || d.name === key);
        if (!draft || result.some(cb => cb.charId === draft.charId)) continue;
        result.push({ charId: draft.charId, reason: String(o.reason ?? '').trim().slice(0, 200) });
    }
    return result;
}

// ─── 编排提示词 ───

export interface OrchestratorMember {
    letter: string;
    name: string;
    charId: string;
    hint?: string;
}

/** 编排的稳定段：群、成员、群友、规则与输出格式。不放任何随时刻变化的东西。 */
export function buildOrchestratorSystemPrompt(input: {
    groupName: string;
    userName: string;
    members: readonly OrchestratorMember[];
    npcs: readonly Pick<GroupNpc, 'id' | 'name' | 'persona'>[];
    emojiContextStr: string;
    mixedClock?: boolean;
    /** 应用快捷方式清单（buildGroupShortcutPrompt），只在有群友时传：编排只写群友的话。 */
    shortcutPrompt?: string;
}): string {
    const npcBlock = input.npcs.length
        ? `群友（普通网友，不是主角，由你来写他们的话）：\n${input.npcs.map(npc => `- ${npc.name}（ID: ${npc.id}）：${npc.persona.trim() || '普通群友'}`).join('\n')}`
        : '这个群没有群友，你不写任何人的话。';
    return `【系统：群聊编排】
你是群聊「${input.groupName}」的编排者，不是群里的任何一个人。${input.mixedClock ? `（群聊记录里标的时间是${input.userName}那边的钟。）` : ''}
用户：${input.userName}
成员（每人这一轮已经各自写好了草稿，见末尾）：
${input.members.map(m => `- ${m.letter} = ${m.name}（ID: ${m.charId}）${m.hint ? `：${m.hint}` : ''}`).join('\n')}
${npcBlock}

### 你要做的
把这一轮排成一段真实的群聊时间线。

1. **像真的群聊，不要轮流发言。** 同一个人可以连着发好几条；不同人的话可以穿插；有人回的是更早的某一句而不是最新那句；不是每个人都要说话。严禁排成 A、B、C、A、B、C 这样一人一句的轮流。
2. **成员的话只能用编号引用**（如 A1、B2），按草稿原文发出。你绝不能替成员写话、改成员的话。没排进时间线的草稿会被系统补在末尾，所以不想让某条出现在前面，就把它排到合适的位置。同一位成员自己的几条保持草稿里的先后。
3. **群友的话由你来写**：短、随意、口语化，像 QQ 群里的普通网友，可以接梗、起哄、吐槽、发表情包 \`[[SEND_EMOJI: 表情名称]]\`（可用表情：${input.emojiContextStr}）。群友是配角，不抢成员的戏，大多数时候零到两位开口；可以一句不写，也可以等成员先说再接。群友不发私聊，不发、不抢、不退红包。
4. **点名（callbacks）**：你看过了每个人的草稿和此刻的状态。只有你作为模拟真人的编排者，判断某位成员此刻**应该**开口时才点名：不只是因为有人提到了 TA，还要看事情的先后、TA 的作息和当地时间、TA 这会儿是否在看手机、会不会点开这个群。明确说了要走、要下线的人不要点。写了「等待」的成员是首选。被点名表示你认为 TA 该说话（TA 仍可以不说）。每人每轮最多点一次。点名的人会在你的时间线排好之后，看着整条时间线再决定补什么、放在哪。
5. **全员都在等待或没参与时**，通常要让人说点什么（写群友的话和 / 或点名）；只有真的就该冷场（比如尴尬到没人接得住）时，才什么都不排。${input.shortcutPrompt || ''}

### 输出格式
只输出一个 JSON 对象，不要解释：
{"timeline": [{"ref": "A1"}, {"npc": "群友的ID", "content": "群友的话"}, {"ref": "B1"}], "callbacks": [{"member": "A", "reason": "为什么现在该 TA 说话"}]}
timeline 按发出顺序排；没有要点名的就写 "callbacks": []。`;
}

/** 编排尾段里一位成员的状态：当地时间（关了时间感知的不写）与当前日程。 */
export function describeOrchestratorMemberState(input: {
    letter: string;
    name: string;
    /** 成员那边此刻的墙上时间；关了时间感知传 undefined。 */
    localTime?: Date;
    schedule?: { activity: string; location?: string };
}): string {
    const parts: string[] = [];
    if (input.localTime) {
        const t = input.localTime;
        const week = '日一二三四五六'[t.getDay()];
        parts.push(`当地时间 星期${week} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`);
    }
    if (input.schedule?.activity) parts.push(`日程：${input.schedule.activity}${input.schedule.location ? `（${input.schedule.location}）` : ''}`);
    return `- ${input.letter} ${input.name}：${parts.length ? parts.join('；') : '（不知道 TA 那边几点、在做什么）'}`;
}

/** 编排的尾段：此刻各成员的状态、群里隔了多久、所有草稿（带编号）、等待理由与没参与的人。appStatus 同 shortcutPrompt，只在有群友时传。 */
export function buildOrchestratorTail(input: { groupGap: string; memberStates: readonly string[]; drafts: readonly MemberDraft[]; appStatus?: string }): string {
    const draftBlock = input.drafts.map(draft => {
        if (draft.kind === 'wait') return `${draft.letter} ${draft.name}：【等待】想先看看别人怎么说${draft.waitReason ? `（理由：${draft.waitReason}）` : ''}`;
        if (draft.kind === 'skip') return `${draft.letter} ${draft.name}：【没参与】这会儿不说话`;
        // 悄悄话只给本人和用户，编排看不到；快捷方式标签换成一句说明
        return `${draft.letter} ${draft.name}：\n${draft.lines.map((line, i) => `  ${draftRef(draft, i)}: ${describeShortcutTags(withoutPrivate(line)).replace(/\n/g, '\n      ')}`).join('\n')}`;
    }).join('\n');
    return `### 【本轮实时状态】
（每轮更新。）
${input.groupGap ? `- 群聊时间流逝感知: ${input.groupGap}\n` : ''}#### 成员此刻
${input.memberStates.join('\n')}
${input.appStatus ? `\n${input.appStatus}\n` : ''}
#### 这一轮的草稿（成员彼此看不到对方的草稿）
${draftBlock}`;
}

/** 编排请求的消息数组：[稳定 system] + 群历史 + [尾段 system] + 「请编排」 (+ 重新生成说明)。 */
export function assembleOrchestratorMessages(input: {
    systemPrompt: string;
    history: readonly { role: 'user' | 'assistant'; content: string }[];
    tail: string;
    rerollPrompt?: string;
}): Array<{ role: string; content: string }> {
    return [
        { role: 'system', content: input.systemPrompt },
        ...input.history,
        { role: 'system', content: input.tail },
        { role: 'user', content: '请按以上规则编排这一轮。' },
        ...(input.rerollPrompt ? [{ role: 'user', content: input.rerollPrompt }] : []),
    ];
}

/** 重新生成时给编排的说明：别排成和旧稿一样，群友也别说同样的话。 */
export function buildOrchestratorRerollPrompt(originals: readonly Message[], nameOf: (message: Message) => string): string {
    const draft = originals.map(row => {
        const type = row.type || 'text';
        const bubble = ['text', 'emoji', 'html_card', 'app_shortcut_card'].includes(type) ? describeRevisionBubble({ ...row, type }) : `[${type}]`;
        return `${nameOf(row)}：${bubble}`;
    });
    return [
        '【本轮重新生成 · 临时说明】用户点击了重新生成。下面是被删掉的上一版这一轮，只作对照，不是群里新发生的对话：',
        JSON.stringify(draft),
        '这次换一种排法，不要排出和旧稿一样的先后；群友不要说和旧稿一样的话。成员的草稿是重新写过的，照常按编号引用。',
    ].join('\n');
}

// ─── 点名 ───

/**
 * 给被点名成员看的待发时间线：带序号和说话人，本人的几条标出来。别人的悄悄话去掉，只剩悄悄话的那条整条不显示、
 * 也不占序号（TA 不该知道有过）；快捷方式标签只有本人看得到原样，改自己那条时才不会丢。indexMap 把看到的序号对回真实位置，交给 mapCallbackOps。
 */
export function buildCallbackView(
    timeline: readonly TimelineLine[],
    callerId: string,
    nameOf: (charId: string) => string,
): { text: string; indexMap: number[] } {
    const indexMap: number[] = [];
    const rows: string[] = [];
    timeline.forEach((line, i) => {
        const own = line.speaker === 'member' && line.charId === callerId;
        const content = own ? line.content : describeShortcutTags(withoutPrivate(line.content));
        if (!content) return;
        indexMap.push(i);
        rows.push(`${indexMap.length}. ${nameOf(line.charId)}${own ? '（你）' : ''}: ${content.replace(/\n/g, '\n   ')}`);
    });
    return { text: rows.length ? rows.join('\n') : '（目前还没有人要说话）', indexMap };
}

/** 把点名回复里按「看到的序号」写的操作换成真实时间线上的序号；对不上的序号整条作废（越界会被 applyCallbackOps 忽略）。 */
export function mapCallbackOps(ops: readonly CallbackOp[], indexMap: readonly number[], timelineLength: number): CallbackOp[] {
    const real = (v: number) => (v >= 1 && v <= indexMap.length ? indexMap[v - 1] + 1 : -1);
    // 插在看到的最后一条之后 = 插在整条时间线最后
    const anchor = (v: number) => (v === 0 ? 0 : v === indexMap.length ? timelineLength : real(v));
    return ops.map(op => {
        if (op.op === 'insert') return { ...op, after: anchor(op.after) };
        if (op.op === 'move') return { ...op, index: real(op.index), after: anchor(op.after) };
        return { ...op, index: real(op.index) };
    });
}

/** 被点名时的说明，作为请求最后一条 user 消息；稳定段与草稿请求逐字相同。 */
export function buildCallbackPrompt(input: { memberName: string; reason: string; timelineText: string }): string {
    return `【本轮补充 · 被点名】
这一轮大家准备发出的消息还没发，按顺序是：
${input.timelineText}

群里有人觉得「${input.memberName}」此刻该说话了${input.reason ? `：${input.reason}` : ''}。你可以照常说，也可以不说。

规则：
- 大多数时候保留你写过的话：人通常就是想到什么发什么。改写或删掉自己的话应当很少见。
- 别人的话不能改、不能删、不能挪。
- 新说的话可以插在任何位置，不一定在最后。别把你的一句话挪到别人对它的回复后面。
- 不想补充也不想改，只输出 [[SKIP]]。

每个操作单独一行开头，序号指上面的编号（插在最前面用 0）：
[[INSERT 3]] 要说的话 —— 插在第 3 条之后
[[EDIT 5]] 新的内容 —— 改你自己的第 5 条
[[DELETE 5]] —— 删掉你自己的第 5 条
[[MOVE 5 2]] —— 把你自己的第 5 条挪到第 2 条之后
一条话要分几个气泡就分几行写在同一个操作下面，直到下一个操作。不要输出别的解释。`;
}

export type CallbackOp =
    | { op: 'insert'; after: number; content: string }
    | { op: 'edit'; index: number; content: string }
    | { op: 'delete'; index: number }
    | { op: 'move'; index: number; after: number };

const OP_LINE = /^\s*\[\[\s*(INSERT|EDIT|DELETE|MOVE|插入|修改|删除|移动)\s+(\d+)(?:\s+(\d+))?\s*\]\]\s?(.*)$/i;
const OP_NAMES: Record<string, CallbackOp['op']> = { insert: 'insert', 插入: 'insert', edit: 'edit', 修改: 'edit', delete: 'delete', 删除: 'delete', move: 'move', 移动: 'move' };

/**
 * 解析点名回复。'skip' = 保持原样（[[SKIP]]、空回复、认不出格式都算）。
 * 没写任何操作标记、只写了几句话的，当作补在末尾的话（被点名的人最常这样回）；
 * 但看起来是在复述带序号的时间线时不收，免得把别人的话当成 TA 的。
 */
export function parseCallbackOps(raw: string, timelineLength: number): CallbackOp[] | 'skip' {
    const text = stripShortcutsInPrivate(stripWrapping(raw)).replace(/\[\[\s*SKIP\s*\]\]/gi, '').trim();
    if (!text || WAIT_PATTERN.test(text)) return 'skip';
    const ops: CallbackOp[] = [];
    let current: { op: CallbackOp['op']; a: number; b?: number; content: string[] } | null = null;
    const close = () => {
        if (!current) return;
        const content = current.content.join('\n').trim();
        if (current.op === 'insert' && content) ops.push({ op: 'insert', after: current.a, content });
        if (current.op === 'edit') ops.push(content ? { op: 'edit', index: current.a, content } : { op: 'delete', index: current.a });
        if (current.op === 'delete') ops.push({ op: 'delete', index: current.a });
        if (current.op === 'move' && current.b !== undefined) ops.push({ op: 'move', index: current.a, after: current.b });
        current = null;
    };
    let sawMarker = false;
    const loose: string[] = [];
    for (const line of text.split(/\r?\n/)) {
        const m = line.match(OP_LINE);
        if (m) {
            close();
            sawMarker = true;
            current = { op: OP_NAMES[m[1].toLowerCase()] ?? OP_NAMES[m[1]], a: Number(m[2]), b: m[3] !== undefined ? Number(m[3]) : undefined, content: m[4] ? [m[4]] : [] };
        } else if (current) {
            current.content.push(line);
        } else {
            loose.push(line);
        }
    }
    close();
    if (sawMarker) return ops.length ? ops : 'skip';
    const plain = loose.join('\n').trim();
    // 两行以上写成「序号. 名字: 内容」才当在复述时间线；「1.5倍速看完了」这种正常的话照收
    if (!plain || (plain.match(/^\s*\d+\.\s*[^\n:：]{1,24}[:：]/gm) || []).length >= 2) return 'skip';
    return [{ op: 'insert', after: timelineLength, content: plain }];
}

/**
 * 应用点名操作。序号都指操作前那份时间线；只能编辑、删除、挪动本人的话，别人的话一律不动；
 * 越界的序号整条忽略。
 */
export function applyCallbackOps(timeline: readonly TimelineLine[], callerId: string, ops: readonly CallbackOp[]): TimelineLine[] {
    const n = timeline.length;
    const own = (index: number) => Number.isInteger(index) && index >= 1 && index <= n
        && timeline[index - 1].speaker === 'member' && timeline[index - 1].charId === callerId;
    const validAnchor = (after: number) => Number.isInteger(after) && after >= 0 && after <= n;
    const items = timeline.map(line => ({ line: { ...line }, deleted: false, moved: false }));
    // 每个锚点后面要放的：新说的话，或挪过来的原第几条
    const slots: Array<Array<TimelineLine | number>> = Array.from({ length: n + 1 }, () => []);
    for (const op of ops) {
        if (op.op === 'insert') {
            if (validAnchor(op.after)) slots[op.after].push({ speaker: 'member', charId: callerId, content: op.content });
        } else if (op.op === 'edit') {
            if (own(op.index)) items[op.index - 1].line.content = op.content;
        } else if (op.op === 'delete') {
            if (own(op.index)) items[op.index - 1].deleted = true;
        } else if (own(op.index) && validAnchor(op.after) && op.after !== op.index && !items[op.index - 1].moved) {
            items[op.index - 1].moved = true;
            slots[op.after].push(op.index - 1);
        }
    }
    const result: TimelineLine[] = [];
    const emit = (entry: TimelineLine | number) => {
        if (typeof entry !== 'number') { result.push(entry); return; }
        if (!items[entry].deleted) result.push(items[entry].line);
    };
    slots[0].forEach(emit);
    items.forEach((item, i) => {
        if (!item.deleted && !item.moved) result.push(item.line);
        slots[i + 1].forEach(emit);
    });
    return result;
}

// ─── 播放 ───

/**
 * 最终时间线转成派发动作：
 * - 心象挂在这位成员第一条会落群气泡的话上（只有悄悄话、红包命令的不算），一条都没有就不要了；
 * - 截断标记挂在 TA 最后一条文字气泡上；
 * - 只有悄悄话的几条放在 TA 第一条群发言之前，TA 这轮在群里没说话就放在最后。
 */
export function timelineToActions(
    timeline: readonly TimelineLine[],
    drafts: readonly MemberDraft[],
    truncatedIds: ReadonlySet<string> = new Set(),
): { charId: string; content: string; psyche?: string; truncated?: boolean }[] {
    type Action = { charId: string; content: string; psyche?: string; truncated?: boolean };
    const actions: Action[] = timeline.map(line => ({ charId: line.charId, content: line.content }));
    for (const draft of drafts) {
        const own = actions.filter(action => action.charId === draft.charId);
        if (draft.psyche) {
            const first = own.find(action => lineMakesBubble(action.content));
            if (first) first.psyche = draft.psyche;
        }
        if (truncatedIds.has(draft.charId)) {
            const last = [...own].reverse().find(action => lineMakesText(action.content));
            if (last) last.truncated = true;
        }
    }
    for (const draft of drafts) {
        if (!draft.privateLines?.length) continue;
        const privateActions = draft.privateLines.map(content => ({ charId: draft.charId, content }));
        const at = actions.findIndex(action => action.charId === draft.charId);
        actions.splice(at < 0 ? actions.length : at, 0, ...privateActions);
    }
    return actions;
}

/**
 * 草稿是并行的，几位成员可能同时在调 MCP：每人一条状态，结束时（status 为空）只清自己那条，
 * 不把别人还在进行的「正在调用」一起抹掉。
 */
export function createMemberStatusBoard(onChange: (text: string) => void): (name: string, status: string) => void {
    const statuses = new Map<string, string>();
    return (name, status) => {
        if (status) statuses.set(name, `${name}：${status}`); else statuses.delete(name);
        onChange([...statuses.values()].join('；'));
    };
}

// ─── 失败提示 ───

/** 配置错误：没填 API 这类，提示要说清原因。 */
export class GroupConfigError extends Error {
    readonly groupConfig = true;
}

/**
 * 失败给用户看的口吻：网络、超时、服务端出错这类偶发的说得轻一点（像信号不好没接上）；
 * 没配 API、鉴权、地址错、额度和输出上限这类要用户动手的，照实说原因。
 */
export function roundFailureTone(error: unknown): 'soft' | 'explicit' {
    if (error instanceof GroupConfigError || (error as { groupConfig?: boolean })?.groupConfig || isOutputLimitError(error)) return 'explicit';
    const status = Number((error as { httpStatus?: number })?.httpStatus) || Number(String((error as Error)?.message ?? '').match(/API Error (\d{3})/)?.[1]) || 0;
    return status >= 400 && status < 500 && status !== 408 ? 'explicit' : 'soft';
}

/**
 * 失败原因的那半句，英文原始报错换成中文说明。输出上限分两种说：回复写到一半被截断（编排解析不出来时抛的就是这种）说截断，
 * 一个字没写出来说没写出回复。
 */
export function describeRoundError(error: unknown): string {
    if (isOutputLimitError(error)) {
        return error.message.includes(outputLimitTruncatedNote())
            ? outputLimitIncompleteMessage(error.fixedLimit)
            : outputLimitShortMessage(error.fixedLimit);
    }
    const advice = describeGenerationError(error);
    return advice ? [advice.title, advice.action].filter(Boolean).join('。') : '请求已中断';
}

/** 一轮只弹一条提示，几段用「；」接起来；每段末尾自带的句号去掉，免得接成「。；」。 */
export function joinRoundNotices(parts: string[]): string {
    return parts.map(part => part.replace(/[。；;\s]+$/u, '')).filter(Boolean).join('；');
}
