import type { CharacterProfile } from '../../types';
import { readableContextMemories } from '../contextMemories';
import { getLocalDateKey, parseLocalDateKey } from '../localDate';
import { memoryContentWithDates, relativeTimeEnabled } from '../memoryPalace/relativeTime';
import type { EventBox, MemoryNode } from '../memoryPalace/types';
import { safeWindowText } from './windowScript';

/** id 只在本次选材里有效。rank 是同月名次，从 1 开始，不是访问次数。 */
export type Candidate = { id: string; month: string; text: string; rank: number };

const YEAR = '2026';
const PER_MONTH = 20;
const MAX_TEXT = 180;

// 沿用窗边活动对联系方式、医疗、账号及指令文本的拦截。即使有授权，
// 也不把创伤、他人隐私、角色的心理推演或尚未发生的愿望当作店里的趣事。
const unsuitable = /自杀|自伤|轻生|不想活|家暴|虐待|侵犯|性侵|骚扰|霸凌|欺凌|殴打|伤害自己|受害|强奸|创痛|丧亲|离世|去世|死亡|病情|生病|住院|手术|用药|服药|确诊|心理治疗|焦虑症|恐慌发作|精神疾病|躁郁|性行为|性生活|私密照|裸照|真实姓名|真名叫|家庭地址|地址是|定位坐标|账号|验证码|证件号|护照号|学号|工号|收入|债务|欠款|隐私|秘密|群聊|群消息|剧情《|虚构剧场|\b(?:trauma|abuse|suicid\w*|self[- ]harm|diagnosis|password|address|phone|e-?mail|ptsd)\b/i;
const action = /一起|两人|俩人|我们|彼此|互相|第一次|初见|遇见|故意|打赌|外号|绰号|笑话|玩笑|玩梗|起名|改名|取名|误会|搞错|认错|写错|画错|叫错|调侃|打趣|逗笑|笑出|送给|偷偷|居然|结果|没想到|把.{1,24}(?:当|叫|画|做|送|写|改|说|认|藏|弄)/;
const detail = (text: string) => (action.test(text) ? 4 : 0) + (/[「“《『]/.test(text) ? 2 : 0);

function safeExcerpt(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const text = raw.trim().replace(/^[•*-]\s+/, '').replace(/\s+/g, ' ');
    if (unsuitable.test(text.normalize('NFKC'))) return '';
    return safeWindowText(text, MAX_TEXT);
}

// 长摘要取完整短句，避免在否定、转折处截断。一个事件盒只选一段。
function eventText(raw: string): string {
    if (raw.length <= MAX_TEXT) return safeExcerpt(raw);
    const parts = raw.split(/(?<=[。！？；])|\n+/).map(safeExcerpt).filter(Boolean);
    return parts.sort((a, b) => detail(b) - detail(a))[0] || '';
}

function monthOf(date: string): string {
    const parts = /^(\d{4})[-/年](\d{1,2})(?:[-/月](\d{1,2})日?|月)?$/.exec(date);
    if (!parts || parts[1] > YEAR) return '';
    const month = parts[1] + '-' + parts[2].padStart(2, '0');
    return parseLocalDateKey(month + '-' + (parts[3] || '1').padStart(2, '0')) ? month : '';
}

function eventMonth(node: MemoryNode): string {
    if (!Number.isFinite(node.createdAt) || node.createdAt <= 0) return '';
    return monthOf(getLocalDateKey(new Date(node.createdAt)));
}

function privateEvent(node: MemoryNode) {
    return !node.groupId && !node.groupName && !node.legacyCsy?.deprecated
        && !node.sourceId && node.origin !== 'digestion' && (node.origin !== 'system' || node.isBoxSummary)
        && node.room !== 'attic' && node.room !== 'windowsill';
}

// 摘要的 createdAt 是压缩日。只从原节点核对归属与事件日期，绝不展开已归档正文。
// 跨月时保留范围，按事件开始月入选一次，不能把整件事都说成发生在该月。
function summaryPeriod(node: MemoryNode, box: EventBox, nodes: Map<string, MemoryNode>) {
    if (box.summaryNodeId !== node.id || !box.archivedMemoryIds?.length) return;
    const months: string[] = [];
    for (const id of box.archivedMemoryIds) {
        const source = nodes.get(id);
        if (!source?.archived || source.isBoxSummary || source.eventBoxId !== box.id || !privateEvent(source)) return;
        const month = eventMonth(source);
        if (!month) return;
        months.push(month);
    }
    months.sort();
    const first = months[0], last = months[months.length - 1];
    const label = (key: string) => key.replace('-', '年') + '月';
    return { month: first, prefix: first === last ? '' : `（跨月 ${label(first)} 至 ${label(last)}，具体月份不详）` };
}

type Add = (month: string, text: string) => boolean;

async function collectPalace(charId: string, add: Add) {
    const { MemoryNodeDB, EventBoxDB } = await import('../memoryPalace/db');
    const all = (await MemoryNodeDB.getByCharId(charId)).filter(n => n.charId === charId);
    const nodes = new Map(all.map(n => [n.id, n]));
    const boxes = new Map<string, EventBox>();
    if (all.some(n => n.eventBoxId)) {
        for (const box of await EventBoxDB.getByCharId(charId)) {
            if (box.charId === charId) boxes.set(box.id, box);
        }
    }
    const seenBoxes = new Set<string>();
    const annotate = relativeTimeEnabled();
    // 一次只读排序。常规语义检索会调 embedding，且会增加访问次数、写回执和联想权重。
    const ranked = all.filter(n => !n.archived && privateEvent(n) && typeof n.content === 'string')
        .sort((a, b) => (b.accessCount || 0) - (a.accessCount || 0)
            || (b.importance || 0) - (a.importance || 0) || a.createdAt - b.createdAt);
    for (const node of ranked) {
        const box = node.eventBoxId ? boxes.get(node.eventBoxId) : undefined;
        if (node.eventBoxId && (!box || seenBoxes.has(box.id))) continue;
        if (box && !node.isBoxSummary && !box.liveMemoryIds?.includes(node.id)) continue;
        const period = node.isBoxSummary
            ? box && summaryPeriod(node, box, nodes)
            : { month: eventMonth(node), prefix: '' };
        if (!period?.month) continue;
        const text = eventText(memoryContentWithDates(node, annotate));
        if (text && add(period.month, period.prefix + text) && box) seenBoxes.add(box.id);
    }
}

const fingerprint = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');

/** 调用方先获得本局授权。仅在当前空间的角色数据中取材，不读取聊天原文或跨场景召回缓存。 */
export async function collectCandidates(char: CharacterProfile): Promise<Candidate[]> {
    if (!char?.id) return [];
    const months = new Map<string, string[]>();
    const seen = new Set<string>();
    const add: Add = (month, text) => {
        const bucket = months.get(month) || [];
        if (!month || !text || bucket.length >= PER_MONTH || text.length > MAX_TEXT) return false;
        const key = fingerprint(text);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        bucket.push(text);
        months.set(month, bucket);
        return true;
    };
    if (char.memoryPalaceEnabled === true) {
        try { await collectPalace(char.id, add); }
        catch { /* 本机宫殿不可读时仍只回退到允许提供给模型的档案。 */ }
    }
    const { monthly, daily } = readableContextMemories(char);
    function supplement(month: string, summary: string) {
        if (!month || typeof summary !== 'string') return;
        for (const part of summary.split(/(?<=[。！？；])|\n+/)) {
            if ((months.get(month)?.length || 0) >= PER_MONTH) break;
            add(month, safeExcerpt(part));
        }
    }
    for (const { month, entries } of daily) {
        for (const entry of entries) {
            // 关联档案是旧快照，不得把删改过的内容或被排除的宫殿条目从这里找回来。
            if (entry.mood === 'story' || (char.memoryPalaceEnabled && entry.palaceMemoryId)) continue;
            if (monthOf(entry.date) === month) supplement(month, entry.summary);
        }
    }
    for (const { date, summary } of monthly) supplement(monthOf(date), summary);
    let id = 0;
    return [...months.keys()].sort().flatMap(month => months.get(month)!.map((text, i) =>
        ({ id: 'm' + ++id, month, text, rank: i + 1 })));
}

/** 先让有材料的各月都出场一次，再轮到第二条。旧年仅带相识早期的少量参照。 */
export function shortList(candidates: Candidate[], charBudget = 9000): Candidate[] {
    if (!Number.isFinite(charBudget) || charBudget <= 2) return [];
    const months = new Map<string, Candidate[]>();
    for (const { id, month, text, rank } of candidates) {
        const clean = safeExcerpt(text);
        if (!clean || monthOf(month) !== month || !month || !/^m\d+$/.test(id)
            || !Number.isInteger(rank) || rank < 1 || rank > PER_MONTH) continue;
        const bucket = months.get(month) || [];
        bucket.push({ id, month, text: clean, rank });
        months.set(month, bucket);
    }
    const keys = [...months.keys()].sort();
    const current = keys.filter(key => key.startsWith(YEAR));
    const older = keys.filter(key => !key.startsWith(YEAR));
    const order = current.length ? [...current, ...older.slice(0, 1)] : older;
    const score = (item: Candidate) => item.rank - detail(item.text);
    for (const key of order) months.get(key)!.sort((a, b) => score(a) - score(b) || a.rank - b.rank);

    const selected: Candidate[] = [];
    let remaining = charBudget - 2; // JSON 数组括号，字段名、转义和逗号都计入预算。
    for (let i = 0; i < PER_MONTH; i++) {
        for (const key of order) {
            if (current.length && !key.startsWith(YEAR) && i >= 2) continue;
            const item = months.get(key)![i];
            if (!item) continue;
            const cost = JSON.stringify(item).length + (selected.length ? 1 : 0);
            if (cost > remaining) continue;
            selected.push(item);
            remaining -= cost;
        }
    }
    return selected;
}
