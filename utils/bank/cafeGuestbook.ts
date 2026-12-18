import type { BankGuestbookItem, CafeShiftStory, CharacterProfile, Message } from '../../types';

export const guestbookRefreshCost = 40;
export const guestbookPageSize = 5;
export const maxGuestbookEntries = 50;

export function pickGuestbookVisitor<T extends Pick<CharacterProfile, 'id' | 'name'>>(
    characters: T[],
    lastVisitorCharId?: string,
    preferredCharId?: string,
    random = Math.random(),
): T | undefined {
    if (!characters.length) return undefined;
    if (preferredCharId) {
        const chosen = characters.find((c) => c.id === preferredCharId);
        if (chosen) return chosen;
    }
    const freshPool = characters.filter((c) => c.id !== lastVisitorCharId);
    const pool = freshPool.length > 0 ? freshPool : characters;
    const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(random * pool.length)));
    return pool[idx];
}

export function summarizeRecentChatForGuestbook(messages: Pick<Message, 'role' | 'type' | 'content' | 'metadata'>[]): string {
    return messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-10)
        .map((m) => {
            const raw = m.type === 'html_card' ? String(m.metadata?.htmlTextPreview || m.content || '') : String(m.content || '');
            return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 56);
        })
        .filter(Boolean)
        .join(' | ');
}

export interface GuestbookPromptInput {
    userName: string;
    shopName: string;
    weatherLabel: string;
    rankTitle: string;
    visitor: Pick<CharacterProfile, 'id' | 'name'>;
    ownedStaffNames: string[];
    allStaffNames: string[];
    menuNames: string[];
    todayShift?: Pick<CafeShiftStory, 'title' | 'genre' | 'setup' | 'body' | 'chosenIndex'>;
    chatSnippet?: string;
    previousGuestbook?: Pick<BankGuestbookItem, 'authorName' | 'content' | 'isChar'>[];
}

export function buildGuestbookPrompt(input: GuestbookPromptInput): string {
    const {
        userName,
        shopName,
        weatherLabel,
        rankTitle,
        visitor,
        ownedStaffNames,
        allStaffNames,
        menuNames,
        todayShift,
        chatSnippet,
        previousGuestbook = [],
    } = input;

    const shiftSummary = todayShift
        ? todayShift.chosenIndex !== undefined
            ? `《${todayShift.title}》：${todayShift.body}`
            : `《${todayShift.title}》（待店长拍板）：${todayShift.setup || todayShift.body}`
        : '两只糯米团子正在吧台后面忙活。';

    const prevLines = previousGuestbook
        .slice(0, 10)
        .map((g) => `- ${g.authorName}${g.isChar ? ' [熟客好友]' : ''}：${g.content.replace(/\s+/g, ' ').slice(0, 120)}`)
        .join('\n');

    return [
        `### 场景：拜访「${userName}」的咖啡馆留言簿（情报志）`,
        `${userName}在记账 App 里经营着一家虚拟甜品咖啡小店「${shopName}」（${rankTitle} · 今日天气：${weatherLabel}）。`,
        `店里的服务员是一群圆滚滚的幻想糯米团子：${allStaffNames.length ? allStaffNames.join('、') : '三花团子'}。`,
        ownedStaffNames.length
            ? `其中「${ownedStaffNames.join('、')}」是挂在你（${visitor.name}）名下的专属打工团子！`
            : '',
        menuNames.length ? `当前本店招牌单：${menuNames.slice(0, 6).join('、')}。` : '目前料理台还在筹备新招牌。',
        `今日店内团子值班动向：${shiftSummary}`,
        chatSnippet ? `你们最近的私聊片段参考：${chatSnippet}` : '',
        '',
        '### 任务',
        '请生成翻开最新一页「小店留言簿」时看到的 4～5 条新留言：',
        `1. **${visitor.name} 本人留言（1 条，isChar: true）**：完全保持你的真实人设、口吻与和${userName}的相处方式，来串门留下一句点评、护短/嫌弃店里的团子、回应今日团子闹出的动静，或者顺着留言簿吵架凑热闹。`,
        '2. **各路客人与路人跟帖（3～4 条，isChar: false）**：',
        '   - 可以是普通食客、互联网乐子人、熬夜常客，也可以是顺着今日团子小剧场乱入的角色（例如戴墨镜的可颂黑手党小弟、窗台蹭饼干的麻雀、隔壁店眼红的烘焙师等）。',
        '   - 风格鲜活有梗：带点冷幽默、无厘头吃瓜、为甜品饮品口味站队吵架，或者被团子晒太阳/盖可丽饼暖到；若旧留言里有悬念或嘴仗，自然接梗续写！',
        '',
        prevLines ? `### 上一页留言簿（可接梗续写）\n${prevLines}\n` : '',
        '### 输出格式（仅输出严格 JSON 数组，不要附加解释）',
        '[',
        `  { "authorName": ${JSON.stringify(visitor.name)}, "content": "你的留言正文", "isChar": true },`,
        '  { "authorName": "路过的可颂帮小弟", "content": "客人吃瓜或吐槽正文", "isChar": false }',
        ']',
    ]
        .filter(Boolean)
        .join('\n');
}

function tryExtractJsonArray(raw: string): unknown[] | null {
    const cleaned = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start >= 0 && end > start) {
        try {
            const parsed = JSON.parse(cleaned.slice(start, end + 1));
            if (Array.isArray(parsed)) return parsed;
        } catch {
            // Fall through to object-by-object extraction.
        }
    }
    const objects: unknown[] = [];
    const objectPattern = /\{[^{}]*"(?:authorName|author|name)"[^{}]*\}/g;
    for (const match of cleaned.matchAll(objectPattern)) {
        try {
            objects.push(JSON.parse(match[0]));
        } catch {
            // Ignore malformed fragment.
        }
    }
    return objects.length > 0 ? objects : null;
}

function parseLineFallback(raw: string, visitorName: string): Array<{ authorName: string; content: string; isChar: boolean }> {
    const cleaned = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '');
    const items: Array<{ authorName: string; content: string; isChar: boolean }> = [];
    for (const rawLine of cleaned.split(/\r?\n/)) {
        const line = rawLine.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, '').trim();
        if (!line || line.startsWith('#') || line.startsWith('[') || line.startsWith(']')) continue;
        const match = line.match(/^\*{0,2}([^:：*]{1,24})\*{0,2}\s*[:：]\s*(.+)$/);
        if (!match) continue;
        const authorName = match[1].replace(/（.*?）|\(.*?\)/g, '').trim();
        const content = match[2].replace(/^["「『]|["」』]$/g, '').trim();
        if (authorName && content) {
            items.push({ authorName, content, isChar: authorName === visitorName });
        }
    }
    return items;
}

export function parseGuestbookResponse(
    raw: string,
    visitor: { id: string; name: string; avatar?: string },
    now = Date.now(),
): BankGuestbookItem[] {
    const jsonItems = tryExtractJsonArray(raw);
    const rawEntries: Array<{ authorName: string; content: string; isChar: boolean }> = jsonItems
        ? jsonItems.flatMap((item) => {
              if (!item || typeof item !== 'object') return [];
              const rec = item as Record<string, unknown>;
              const authorName = String(rec.authorName ?? rec.author ?? rec.name ?? '').trim();
              const content = String(rec.content ?? rec.message ?? rec.text ?? '').trim();
              if (!authorName || !content) return [];
              return [{ authorName, content, isChar: Boolean(rec.isChar) }];
          })
        : parseLineFallback(raw, visitor.name);

    if (!rawEntries.length) {
        throw new Error('没有读出有效的留言内容，甜点币未扣除');
    }

    let charClaimed = false;
    const normalized = rawEntries.slice(0, 6).map((entry, idx): BankGuestbookItem => {
        const matchesVisitor = entry.isChar || (!charClaimed && entry.authorName === visitor.name);
        const isChar = !charClaimed && matchesVisitor;
        if (isChar) charClaimed = true;
        return {
            id: `gb-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            authorName: (isChar ? visitor.name : entry.authorName).slice(0, 28),
            content: entry.content.slice(0, 280),
            isChar,
            ...(isChar ? { charId: visitor.id, ...(visitor.avatar ? { avatar: visitor.avatar } : {}) } : {}),
            timestamp: now + idx,
        };
    });

    // If the model forgot isChar:true and used a nickname on the first line, promote the first line when author matches loosely;
    // otherwise keep NPC entries intact if at least one valid entry exists.
    return normalized;
}
