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
    // 保留信息较完整的一句，避免专门挑带外号、引号或玩笑的句子。
    return parts.reduce((best, part) => part.length > best.length ? part : best, '');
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
    // 保留月内顺位，轮到一个月时让重复的说法给新信息让位。
    // 三字片段只在本轮内存中比较，不发送，也不跨角色或跨局保存。
    const phrases=new Set<string>();
    const grams=new Map<Candidate,string[]>();
    for(const group of months.values())for(const item of group){
        const text=fingerprint(item.text);
        const parts=new Set<string>();
        for(let i=0;i+3<=text.length;i++)parts.add(text.slice(i,i+3));
        grams.set(item,[...parts]);
    }
    const score=(item:Candidate)=>{
        const parts=grams.get(item)!;
        const overlap=parts.filter(part=>phrases.has(part)).length/Math.max(1,parts.length);
        return item.rank+8*overlap*overlap;
    };
    const selected: Candidate[] = [];
    let remaining = charBudget - 2; // JSON 数组括号，字段名、转义和逗号都计入预算。
    for (let i = 0; i < PER_MONTH; i++) {
        for (const key of order) {
            if (current.length && !key.startsWith(YEAR) && i >= 2) continue;
            const group=months.get(key)!;
            if(!group.length)continue;
            let best=0,lowest=score(group[0]);
            for(let j=1;j<group.length;j++){
                const next=score(group[j]);
                if(next<lowest){lowest=next;best=j;}
            }
            const [item]=group.splice(best,1);
            const cost = JSON.stringify(item).length + (selected.length ? 1 : 0);
            if (cost > remaining) continue;
            for(const part of grams.get(item)!)phrases.add(part);
            selected.push(item);
            remaining -= cost;
        }
    }
    return selected;
}
