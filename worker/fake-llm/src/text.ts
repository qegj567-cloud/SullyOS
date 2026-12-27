// 读请求、写时间用的小工具。场景（scenarios.ts）和演示示例（demo/）共用，放在叶子文件里避免两边互相引用。

export type Message = { role?: string; content?: unknown; tool_calls?: unknown };

export function messageText(content: unknown): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content.map(part => (part && typeof part === 'object' && typeof (part as any).text === 'string') ? (part as any).text : '').join('');
    }
    return '';
}

/**
 * 用户这轮说的话，像真模型引用时那样只取原话：App 发给模型的 user 消息前面带着
 * 「[2026-11-27 02:23] [聊天] 」这类前缀，原样抄进 [[QUOTE: …]] 的话，里面的 ] 会把标签提前闭合。
 */
export function userWords(lastUser: string): string {
    const line = lastUser.split('\n').map(l => l.trim()).filter(Boolean).pop() ?? '';
    return line.replace(/^(?:\[[^\]]*\]\s*)+/, '').replace(/#fake:\S+\s*/g, '').replace(/[[\]]/g, '').trim().slice(0, 30);
}

// ─── 时间：排程标签必须写未来的时刻，否则解析器直接丢掉 ───

const pad = (n: number) => String(n).padStart(2, '0');
/** 两天后的同一天 09:00，任何时区下都还是未来。 */
export function futureWallClock(now: number, withSeconds: boolean): string {
    const d = new Date(now + 2 * 86_400_000);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    return withSeconds ? `${date} 09:00:00` : `${date} 09:00`;
}
