/**
 * 信号坠落处纪念馆。沿用邮局的匿名身份读取诗集，恢复参与者的句子归属。
 */

import { SignalBooklet, SignalPoem } from '../../types';
import { getPostOfficeBase, getDeviceId } from './postOffice';
import { recoverSignalOwnership } from './signalRecovery';
import { formatUnknownError } from '../errorSelfCheck';
import { summarizeHtmlErrorBody } from '../networkFailureDiagnosis';
import { packageHas } from '../iosPackage';

export interface SignalState {
    booklet: SignalBooklet;
    /** 落幕时尚未封卷的诗，也收在纪念馆。 */
    poem: SignalPoem | null;
}

// 精确到角色的署名只存本机，可随备份恢复。
const AUTHOR_KEY = 'signal_my_authorship';
type AuthorMap = Record<string, Record<string, string>>;
/** 取某首诗里「我这台机器写的句子」→ {seq: charName}。 */
export function getMyAuthorship(poemId: string): Record<string, string> {
    try { return (JSON.parse(localStorage.getItem(AUTHOR_KEY) || '{}') as AuthorMap)[poemId] || {}; }
    catch { return {}; }
}
const MY_LINES_KEY = 'signal_my_lines';
const NOTICE_ACK_KEY = 'signal_notice_ack';
const BACKUP_KEYS = [AUTHOR_KEY, MY_LINES_KEY, NOTICE_ACK_KEY] as const;
export function importSignalLocal(data: Record<string, string> | null | undefined): void {
    if (!data || typeof data !== 'object') return;
    try {
        for (const k of BACKUP_KEYS) if (typeof data[k] === 'string' && data[k]) localStorage.setItem(k, data[k]);
    } catch { /* ignore */ }
}

async function call<T>(path: string, opts: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
    // iOS 安装包不带信号坠落处（docs/ios-package.md）：所有 /poem/* 请求在这里拦下，本机的句子归属记录原样保留。
    if (!packageHas('signalPoetry')) throw new Error('此版本不提供信号坠落处');
    const base = getPostOfficeBase();
    const qs = opts.query ? '?' + new URLSearchParams(opts.query).toString() : '';
    const res = await fetch(`${base}${path}${qs}`, {
        method: opts.method || 'GET',
        headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers as Record<string, string> || {}) },
        body: opts.body,
    });
    const rawText = await res.text().catch(() => '');
    let data: any = {};
    try { data = rawText ? JSON.parse(rawText) : {}; } catch { /* non-json */ }
    if (!res.ok || (data && data.ok === false)) {
        const msg = formatUnknownError(data?.error ?? data, '')
            || (/^\s*<(?:!doctype|html|head|body)\b/i.test(rawText) ? summarizeHtmlErrorBody(rawText).headline : rawText.trim().slice(0, 160))
            || `HTTP ${res.status}`;
        const err: any = new Error(msg);
        err.status = res.status; err.body = data;
        throw err;
    }
    return data as T;
}

export const Signal = {
    /** 后端是否可达（拉当前态成功即视为可达）。 */
    async ping(): Promise<boolean> {
        try { await call('/poem/current'); return true; } catch { return false; }
    },

    /** 读册子与未封卷的诗，句子按本机身份标出 mine。 */
    async current(): Promise<SignalState> {
        void recoverSignalOwnership();
        return await call<SignalState>('/poem/current', { query: { device: getDeviceId() } });
    },

    /** 翻阅诗集：已封存的诗（含全文），最近优先。mineOnly = 只看本机 char 参与过的；带 device → 句子回 mine 标记。 */
    async feed(limit = 30, opts?: { mineOnly?: boolean; bookletId?: string }): Promise<SignalPoem[]> {
        void recoverSignalOwnership();
        const r = await call<{ poems: SignalPoem[] }>('/poem/feed', {
            query: {
                limit: String(limit), device: getDeviceId(),
                ...(opts?.mineOnly ? { mine: '1' } : {}),
                ...(opts?.bookletId ? { booklet: opts.bookletId } : {}),
            },
        });
        return r.poems || [];
    },

    // ── 管理（凭 ADMIN_TOKEN，与漂流瓶同一个 token）──
    /** [管理] 列出后端全部诗（open 在前）+ 当前暂停态。 */
    async adminList(token: string): Promise<{ poems: SignalPoem[]; paused: boolean }> {
        const r = await call<{ poems: SignalPoem[]; paused: boolean }>('/poem/admin-list', { headers: { Authorization: `Bearer ${token}` } });
        return { poems: r.poems || [], paused: !!r.paused };
    },
    /** [管理] 删一整首诗（只给 poemId）或删单句（poemId + seq）。 */
    async adminDelete(token: string, target: { poemId: string; seq?: number }): Promise<void> {
        await call('/poem/admin-delete', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(target) });
    },
};
