// 梦境剧本的请求参数、本机直连与校验。本机生成和云端代跑（utils/cloudGen/landers/dream.ts）
// 共用同一份参数和同一个 validateDreamResponse：云端拼回的响应形状与本机 safeResponseJson
// 拿到的一致，两条路校验结果只能一样。导演 prompt 由 DreamTheater 拼好再交进来。
import type { CharacterProfile, DreamArchetype, DreamFragment, DreamScript } from '../types';
import { isDreamType, isLostDream } from './dreamWeave';
import { nextPrinting } from '../apps/dream/dreamLayout';
import type { ApiCallMeta } from './apiCallLog';
import { extractContent, safeFetchJson } from './safeApi';
import { isOutputLimitReason, readFinishReason, taskMaxTokens, type OutputLimitSource } from './outputLimit';

export interface DreamApiConfig extends OutputLimitSource { apiKey: string; baseUrl: string; model: string; }

// 梦境鼓励高幻觉 → 温度拉到安全上限。注意 temperature 封顶 1.0：Anthropic/Claude
// 中转的合法区间是 0~1，>1 会直接报错（OpenAI 虽允许到 2，但 1.0 已足够发散）。
// max_tokens 默认 8192：梦是一堆短碎片，足够用；16000 在 claude-3.5 等输出上限 8192 的
// 模型上会 400，所以只在用户自己填了更大的上限时才放开。仍有「finish_reason==='length' → 截断」兜底。
export const dreamRequestParams = (api: OutputLimitSource) => ({ temperature: 1.0, max_tokens: taskMaxTokens(api, 8192) });

export const dreamApiMeta = (char: Pick<CharacterProfile, 'id' | 'name'>): ApiCallMeta =>
    ({ appId: 'dreamtheater', appName: '潜意识剧场', charId: char.id, charName: char.name, purpose: '梦境剧本生成' });

export function parseDream(raw: string): DreamScript | null {
    if (!raw) return null;
    let s = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
    const first = s.indexOf('{');
    const last = s.lastIndexOf('}');
    if (first === -1 || last === -1) return null;
    s = s.slice(first, last + 1);
    const repair = (str: string) => {
        let inStr = false, esc = false, out = '';
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            if (esc) { out += ch; esc = false; continue; }
            if (ch === '\\') { out += ch; esc = true; continue; }
            if (ch === '"') { inStr = !inStr; out += ch; continue; }
            if (inStr && ch === '\n') { out += '\\n'; continue; }
            if (inStr && ch === '\r') { out += '\\r'; continue; }
            if (inStr && ch === '\t') { out += '\\t'; continue; }
            out += ch;
        }
        return out;
    };
    try { return JSON.parse(s); } catch { /* 允许字符串内有未转义的换行，下面再试一次 */ }
    try { return JSON.parse(repair(s)); } catch (e) { console.warn('dream parse failed', e); return null; }
}

/**
 * 模型响应 → 可播放的梦。不合格就抛错，错误文案直接是给人看的原因。
 * 正文用 extractContent 取：数组形态的 content、开头的 <think> 块都不会把解析带歪。
 */
export function validateDreamResponse(data: any, selected?: DreamArchetype): DreamScript {
    if (isOutputLimitReason(readFinishReason(data))) throw new Error('梦境生成被截断');
    const parsed = parseDream(extractContent(data));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('梦境解析失败');
    // 抽签发生在请求之前。模型写错 key 不得串到另一套收藏册，也不能自行开出隐藏款。
    if (selected) parsed.archetype = selected;
    if (!isDreamType(parsed.archetype)) throw new Error('梦境解析失败');
    if (typeof parsed.title !== 'string') delete parsed.title;
    if (typeof parsed.afterglow !== 'string') delete parsed.afterglow;
    if (parsed.buff) {
        if (typeof parsed.buff.label !== 'string') delete parsed.buff;
        else for (const k of ['name', 'emoji', 'description', 'color'] as const) {
            if (typeof parsed.buff[k] !== 'string') delete parsed.buff[k];
        }
    }
    parsed.fragments = parsed.archetype !== 'deepsleep' && Array.isArray(parsed.fragments)
        ? parsed.fragments.flatMap(readableFragment) : [];
    if (parsed.archetype !== 'deepsleep' && !parsed.fragments.length) throw new Error('梦境为空');
    // 通过校验才抽一次。初次播放、云端待领取、重试保存和重看沿用同一份，模型不能指定画面。
    if (isLostDream(parsed.archetype)) parsed.printing = nextPrinting(parsed.archetype);
    else delete parsed.printing;
    return parsed;
}

const plainKinds = new Set(['line', 'word', 'repeat', 'stage', 'diary', 'message', 'image']);
const listKinds = new Set(['dialogue', 'list', 'screenplay']);
const words = (value: unknown) => typeof value === 'string' ? value.trim() : '';

/** 画面不完整时尽量保留可读的文字，不能给 React 传对象或把整场梦丢掉。 */
function readableFragment(f: DreamFragment): DreamFragment[] {
    if (!f || typeof f !== 'object') return [];
    if (f.kind === 'silence') return [f];
    const lines = (Array.isArray(f.lines) ? f.lines : [f.lines]).map(words).filter(Boolean);
    const text = words(f.text) || words(f.caption);
    if (!text && !lines.length) return [];
    if (listKinds.has(f.kind) && lines.length) return [{ ...f, lines }];
    if (plainKinds.has(f.kind) && text) {
        if (typeof f.date !== 'string') delete f.date;
        if (typeof f.tint !== 'string') delete f.tint;
        if (typeof f.caption !== 'string') delete f.caption;
        if (typeof f.count !== 'number') delete f.count;
        return [{ ...f, text: words(f.text) || text }];
    }
    return [{ kind: 'line', text: [text, ...lines].filter(Boolean).join('\n') }];
}

/** 本机直连生成：messages 与交云端的是同一份。 */
export async function fetchDreamScript(
    apiConfig: DreamApiConfig,
    char: Pick<CharacterProfile, 'id' | 'name'>,
    messages: Array<{ role: string; content: unknown }>,
    signal?: AbortSignal,
    selected?: DreamArchetype,
): Promise<DreamScript> {
    return validateDreamResponse(await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
        body: JSON.stringify({ model: apiConfig.model, messages, ...dreamRequestParams(apiConfig) }),
        signal,
        // validateDreamResponse 自己认「达到输出上限」，本机和云端两边报的错一致
        __sullyAllowEmptyOutput: true,
    }, 0, 0, dreamApiMeta(char)), selected);
}
