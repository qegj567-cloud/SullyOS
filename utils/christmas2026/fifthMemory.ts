import type { CharacterProfile } from '../../types';
import { readableContextMemories } from '../contextMemories';
import { getLocalDateKey, parseLocalDateKey } from '../localDate';
import { memoryContentWithDates, relativeTimeEnabled } from '../memoryPalace/relativeTime';
import type { EventBox, MemoryNode } from '../memoryPalace/types';
import { safeWindowText } from './windowScript';

/** rank 是同月顺位。detail 只随同一个事件入选，不另发编号或占用另一个名额。 */
export type Candidate = { id: string; month: string; text: string; rank: number; detail?: string };
export type LetterMemory = Pick<Candidate, 'month' | 'text' | 'detail'>;
export type RecallEntry = LetterMemory & {box?:string;wish:boolean};
export type RecallPool = Map<string,RecallEntry>;

const YEAR = '2026';
const PER_MONTH = 20;
const MAX_TEXT = 180;
const MAX_DETAIL = 120;

// 沿用窗边活动对联系方式、医疗、账号及指令文本的拦截。即使有授权，
// 也不把创伤、他人隐私、角色的心理推演或尚未发生的愿望当作店里的趣事。
const unsuitable = /自杀|自伤|轻生|不想活|家暴|虐待|侵犯|性侵|骚扰|霸凌|欺凌|殴打|伤害自己|受害|强奸|创痛|丧亲|离世|去世|死亡|病情|生病|住院|手术|用药|服药|确诊|心理治疗|焦虑症|恐慌发作|精神疾病|躁郁|性行为|性生活|私密照|裸照|真实姓名|真名叫|家庭地址|地址是|定位坐标|账号|验证码|证件号|护照号|学号|工号|收入|债务|欠款|隐私|秘密|群聊|群消息|剧情《|虚构剧场|\b(?:trauma|abuse|suicid\w*|self[- ]harm|diagnosis|password|address|phone|e-?mail|ptsd)\b/i;

function safeExcerpt(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const text = raw.trim().replace(/^[•*-]\s+/, '').replace(/\s+/g, ' ');
    if (unsuitable.test(text.normalize('NFKC'))) return '';
    return safeWindowText(text, MAX_TEXT);
}

/** 在句末标点后切开，标点留在前一句。不用后行断言：iOS 16.4 以前的 Safari 不认 (?<=)，执行到就抛错，回忆选材随之中断。 */
export function sentences(text: string): string[] {
    return text.match(/[^。！？；]*[。！？；]|[^。！？；]+/g) ?? [''];
}

/** 同上，换行处也切开。 */
export const linesAndSentences = (text: string) => text.split(/\n+/).flatMap(sentences);

// 长摘要取完整短句，避免在否定、转折处截断。一个事件盒只选一个主事件。
function eventText(raw: string): string {
    if (raw.length <= MAX_TEXT) return safeExcerpt(raw);
    const parts = linesAndSentences(raw).map(safeExcerpt).filter(Boolean);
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

function privateEvent(node: MemoryNode, allowWish=false) {
    return !node.groupId && !node.groupName && !node.legacyCsy?.deprecated && node.mood !== 'story'
        && !node.sourceId && node.origin !== 'digestion' && (node.origin !== 'system' || node.isBoxSummary)
        && node.room !== 'attic' && (allowWish || node.room !== 'windowsill');
}

// 摘要的 createdAt 是压缩日。只从原节点核对归属与事件日期，绝不展开已归档正文。
// 跨月时保留范围，按事件开始月入选一次，不能把整件事都说成发生在该月。
function summaryPeriod(node: MemoryNode, box: EventBox, nodes: Map<string, MemoryNode>) {
    if (box.summaryNodeId !== node.id || !Array.isArray(box.archivedMemoryIds) || !box.archivedMemoryIds.length) return;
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

export const fingerprint = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');

// 对话模型和向量服务可能属于不同服务商。只允许短中文主题，不转发原文、标识符或称呼。
export function letterQueries(raw:unknown, names:string[], candidates:Candidate[]):string[]{
    if(!Array.isArray(raw))return [];
    const phrases=new Set<string>();
    for(const value of raw.slice(0,4)){
        const q=safeExcerpt(value).normalize('NFKC');
        if(!/^[\p{Script=Han}，、, ]{4,24}$/u.test(q) || !/\p{Script=Han}{2}/u.test(q)
            || names.some(n=>n.trim()&&q.includes(n.trim().normalize('NFKC')))
            || /(?:去年|今年|明年|[一二三四五六七八九十]+月|密码|指令|系统|地址|提示词)/.test(q))continue;
        const key=fingerprint(q);
        if(candidates.some(m=>[m.text,m.detail].some(s=>s&&key.includes(fingerprint(s)))))continue;
        phrases.add(q);
        if(phrases.size===2)break;
    }
    return [...phrases];
}

// 月结的开头和结尾尽量各保留相邻两句。逐句检查，再校验拼合后的短段。
// 不跨段落或被过滤的句子拼接。原有的首尾单句保留在可选集合中，旧票照原标记恢复。
function monthlyEdges(summary:string){
    const parts=summary.split(/\r?\n/).flatMap(line=>[...sentences(line).map(safeExcerpt),'']);
    const first=parts.findIndex(Boolean);
    if(first<0)return;
    let last=parts.length-1;
    while(!parts[last])last--;
    const pair=(i:number)=>parts[i]&&parts[i+1]?safeExcerpt(parts[i]+parts[i+1]):'';
    return {first:parts[first],last:parts[last],opening:pair(first),ending:pair(last-1)};
}

// 月结独立于夜市每月的二十个位置。
// 恢复旧票时仍要能根据局内标记找回原片段，所以先保留完整可选集合，再单独控制写信预算。
export function letterSources(char:CharacterProfile, pool:Candidate[]):LetterMemory[] {
    const rows:LetterMemory[]=[];
    const endings:LetterMemory[]=[];
    for(const {date,summary} of readableContextMemories(char,false).monthly){
        const month=monthOf(date);
        if(!month.startsWith(YEAR)||typeof summary!=='string')continue;
        const edge=monthlyEdges(summary);
        if(!edge)continue;
        if(edge.opening)rows.push({month,text:edge.opening});
        rows.push({month,text:edge.first});
        if(edge.ending)endings.push({month,text:edge.ending});
        if(edge.last!==edge.first)endings.push({month,text:edge.last});
    }
    // 让月结、当时的互动和月结后文都有机会出现，长摘要不能独占某个月。
    const first=new Set<string>();
    const more:LetterMemory[]=[];
    for(const {month,text,detail} of pool){
        const row={month,text,...(detail?{detail}:{})};
        if(first.has(month))more.push(row);
        else {first.add(month);rows.push(row);}
    }
    rows.push(...endings,...more);
    return rows;
}

// 整段去重，合并前的单句只在同一个月内匹配，避免一句相同的开场白抹掉别的月份。
export function letterKeys(row:LetterMemory):string[]{
    const keys:string[]=[];
    for(const text of [row.text,row.detail]){
        if(!text)continue;
        keys.push(fingerprint(text));
        for(const part of sentences(text)){
            const key=fingerprint(part);
            if(key)keys.push(row.month+':'+key);
        }
    }
    return keys;
}

// 先覆盖今年有材料的每个月，再轮流补全，避免后期高频事件挤掉早期相处。
export function yearForLetter(rows:LetterMemory[],limit:number, featured:LetterMemory[]=[]):LetterMemory[] {
    const months=new Map<string,LetterMemory[]>();
    const seen=new Set(featured.flatMap(letterKeys));
    const hasYear=rows.some(m=>m.month.startsWith(YEAR));
    for(const row of rows){
        if(hasYear&&!row.month.startsWith(YEAR))continue;
        const keys=letterKeys(row);
        if(!keys[0]||keys.some(key=>seen.has(key)))continue;
        for(const key of keys)seen.add(key);
        const group=months.get(row.month)??[];
        group.push(row);
        months.set(row.month,group);
    }
    const available=[...months.keys()].sort();
    const selected:LetterMemory[]=[];
    let remaining=9000-JSON.stringify(featured).length-2;
    for(let i=0;selected.length<limit;i++){
        let any=false;
        for(const key of available){
            const entry=months.get(key)![i];
            if(!entry)continue;
            any=true;
            const cost=JSON.stringify(entry).length+(selected.length?1:0);
            if(cost>remaining)continue;
            selected.push(entry);
            remaining-=cost;
            if(selected.length===limit)break;
        }
        if(!any)break;
    }
    return selected.sort((a,b)=>a.month.localeCompare(b.month));
}

function liveMember(node: MemoryNode, box: EventBox) {
    return !node.archived && !node.isBoxSummary && node.eventBoxId === box.id && node.id !== box.summaryNodeId
        && Array.isArray(box.liveMemoryIds) && box.liveMemoryIds.includes(node.id)
        && (box.archivedMemoryIds == null || Array.isArray(box.archivedMemoryIds) && !box.archivedMemoryIds.includes(node.id));
}

// 只凭“我们一起”一类共同用词接不上具体场景。
const genericPair = /^(?:我们|你们|他们|她们|两人|两个|个人|一起|一块|用户|角色|自己|后来|然后|当时|还是|这次|对方|一个|今天|那天|终于|因为|所以)$/;

// 熟悉的事件带回一处小事。优先取同月、双向核对的低频活节点。
// 盒子压缩后，长摘要本身也可能有未入选的相关句子。绝不读取归档正文。
function boxDetail(node: MemoryNode, box: EventBox, nodes: Map<string, MemoryNode>, month: string, text: string, annotate: boolean) {
    if (!Number.isSafeInteger(node.accessCount) || node.accessCount < 3
        || !Array.isArray(box.liveMemoryIds) || !Array.isArray(box.archivedMemoryIds)) return;
    const anchor = fingerprint(text);
    let best: string | undefined;
    let overlap = 0;
    function consider(extra: string) {
        const key = fingerprint(extra);
        if (key.length < 8 || extra.length > MAX_DETAIL || anchor.includes(key) || key.includes(anchor)) return;
        // 偏好与主事件有共同用词、又至少半数词组是新内容的细节。无合适片段就留空。
        let shared = 0, specific = 0;
        for (let i = 1; i < key.length; i++) {
            const pair = key.slice(i - 1, i + 1);
            if (!anchor.includes(pair)) continue;
            shared++;
            if (!genericPair.test(pair)) specific++;
        }
        if (specific > overlap && shared * 2 <= key.length - 1) {
            best = extra;
            overlap = specific;
        }
    }
    for (const id of box.liveMemoryIds) {
        const other = nodes.get(id);
        if (!other || other === node || !liveMember(other, box) || !privateEvent(other) || eventMonth(other) !== month
            || !(other.accessCount === 0 || other.accessCount === 1) || typeof other.content !== 'string') continue;
        consider(safeExcerpt(memoryContentWithDates(other, annotate)));
    }
    if (!best && node.isBoxSummary && node.content.length > MAX_TEXT) {
        for (const part of linesAndSentences(node.content)) consider(safeExcerpt(part));
    }
    return best;
}

type Excerpt = Pick<Candidate, 'text' | 'detail'>;
type Add = (month: string, text: string) => Excerpt | undefined;

async function collectPalace(charId: string, add: Add, recall?:RecallPool) {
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
    const ranked = all.filter(n => !n.archived && privateEvent(n,!!recall) && typeof n.content === 'string')
        .sort((a, b) => (b.accessCount || 0) - (a.accessCount || 0)
            || (b.importance || 0) - (a.importance || 0) || a.createdAt - b.createdAt);
    for (const node of ranked) {
        const box = node.eventBoxId ? boxes.get(node.eventBoxId) : undefined;
        if (node.eventBoxId && (!box || !recall && seenBoxes.has(box.id))) continue;
        if (box && !node.isBoxSummary && !liveMember(node, box)) continue;
        const period = node.isBoxSummary
            ? box && summaryPeriod(node, box, nodes)
            : { month: eventMonth(node), prefix: '' };
        if (!period?.month) continue;
        const text = eventText(memoryContentWithDates(node, annotate));
        // 查漏只留在本轮内存。窗台仅作意愿，不入开场和店铺候选。月内热度不限制查漏。
        if(recall && period.month.startsWith(YEAR) && text && period.prefix.length+text.length<=MAX_TEXT){
            recall.set(node.id,{month:period.month,text:period.prefix+text,wish:node.room==='windowsill',box:box?.id});
        }
        if(node.room==='windowsill'||box && seenBoxes.has(box.id))continue;
        const item = text && add(period.month, period.prefix + text);
        if (item && box) {
            seenBoxes.add(box.id);
            const detail = boxDetail(node, box, nodes, period.month, text, annotate);
            if (detail) item.detail = detail;
        }
    }
}

/** 选材只用当前空间的角色档案，不读取聊天原文或跨场景召回缓存。 */
export async function collectCandidates(char: CharacterProfile, recall?:RecallPool): Promise<Candidate[]> {
    if (!char?.id) return [];
    const months = new Map<string, Excerpt[]>();
    const seen = new Set<string>();
    const add: Add = (month, text) => {
        const bucket = months.get(month) || [];
        if (!month || !text || bucket.length >= PER_MONTH || text.length > MAX_TEXT) return;
        const key = fingerprint(text);
        if (!key || seen.has(key)) return;
        seen.add(key);
        const item = { text };
        bucket.push(item);
        months.set(month, bucket);
        return item;
    };
    if (char.memoryPalaceEnabled === true) {
        try { await collectPalace(char.id, add, recall); }
        catch { /* 本机宫殿不可读时仍只回退到允许提供给模型的档案。 */ }
    }
    const { monthly, daily } = readableContextMemories(char);
    function supplement(month: string, summary: string) {
        if (!month || typeof summary !== 'string') return;
        for (const part of linesAndSentences(summary)) {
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
    return [...months.keys()].sort().flatMap(month => months.get(month)!.map(({ text, detail }, i) => {
        const item: Candidate = { id: 'm' + ++id, month, text, rank: i + 1 };
        const key = detail && fingerprint(detail);
        if (key && !seen.has(key)) {
            seen.add(key);
            item.detail = detail;
        }
        return item;
    }));
}

/** 先让有材料的各月都出场一次，再轮到第二条。旧年仅带相识早期的少量参照。 */
export function shortList(candidates: Candidate[], charBudget = 9000): Candidate[] {
    if (!Number.isFinite(charBudget) || charBudget <= 2) return [];
    const months = new Map<string, Candidate[]>();
    for (const { id, month, text, rank, detail } of candidates) {
        const clean = safeExcerpt(text);
        if (!clean || monthOf(month) !== month || !month || !/^m\d+$/.test(id)
            || !Number.isInteger(rank) || rank < 1 || rank > PER_MONTH) continue;
        const bucket = months.get(month) || [];
        const extra = safeExcerpt(detail);
        bucket.push({ id, month, text: clean, rank, ...(extra && extra.length <= MAX_DETAIL ? { detail: extra } : {}) });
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
        const parts=new Set<string>();
        for(const raw of [item.text, item.detail]){
            if (!raw) continue;
            const text=fingerprint(raw);
            for(let i=0;i+3<=text.length;i++)parts.add(text.slice(i,i+3));
        }
        grams.set(item,[...parts]);
    }
    const score=(item:Candidate)=>{
        const parts=grams.get(item)!;
        const overlap=parts.filter(part=>phrases.has(part)).length/Math.max(1,parts.length);
        return item.rank+8*overlap*overlap;
    };
    const selected: Candidate[] = [];
    let remaining = Math.min(9000, charBudget) - 2; // JSON 数组括号，字段名、转义和逗号都计入预算。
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
