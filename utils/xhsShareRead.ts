import { trackEvent } from './analytics';
import { logShownInPlace } from './requestFailure';
import { detectXhsShortUrl, expandShortUrl, extractXhsNoteLink, ShortLinkError } from './webpageExtractor';
import { classifyXhsFailure, describeXhsFailure, type XhsFailure } from './xhsDiagnostics';
import { normalizeXhsLiteDetail, XhsMcpClient, type LiteTestSession } from './xhsMcpClient';

export type ShareLink = NonNullable<ReturnType<typeof extractXhsNoteLink>>;
type Stage = '连接测试' | '代理探活' | '登录校验' | '短链展开' | '笔记详情' | '测试笔记' | '重新获取';

// 保留在当前运行的「查看报错」，不用把诊断放进消息、备份或角色上下文。
export function reportXhsFailure(stage: Stage, failure: XhsFailure, start: number) {
    const description = describeXhsFailure(failure);
    const elapsed = Math.round(performance.now() - start);
    logShownInPlace(`小红书 · ${stage}`, [
        description, failure.reason, failure.http && `服务 HTTP ${failure.http}`, `${elapsed}ms`,
    ].filter(Boolean).join(' · '));
    return description;
}

export async function resolveSharedXhsLink(text: string) {
    const full = extractXhsNoteLink(text);
    if (full) return { link: full };
    const short = detectXhsShortUrl(text);
    if (!short) return { error: '请粘贴完整的小红书笔记链接或分享文案' };
    const start = performance.now();
    try {
        const link = extractXhsNoteLink(await expandShortUrl(short));
        if (link) return { link };
        return { error: reportXhsFailure('短链展开', { reason: 'link', http: 200 }, start) };
    } catch (error) {
        const failure = error instanceof ShortLinkError ? error.failure : classifyXhsFailure(error);
        return { error: reportXhsFailure('短链展开', failure, start) };
    }
}

/** 发送、手动补卡与设置里的测试共用同一套可读标准。测试不加载评论。 */
export async function readSharedXhsNote(link: ShareLink, shareTitle: string, serverUrl?: string,
    stage: '笔记详情' | '测试笔记' | '重新获取' = '笔记详情', testSession?: LiteTestSession) {
    const base = { ...link, title: shareTitle, likesKnown: false };
    if (!serverUrl) return { note: { ...base, detailStatus: 'not_requested' as const }, error: undefined };
    const start = performance.now();
    const failed = (failure: XhsFailure, title?: string) => ({
        note: { ...base, title: shareTitle || title || '', detailStatus: 'unavailable' as const },
        error: reportXhsFailure(stage, failure, start),
    });
    const signal = AbortSignal.timeout?.(60_000);
    try {
        const result = await XhsMcpClient.getNoteDetail(serverUrl, link.url, link.xsecToken, {
            loadAllComments: stage !== '测试笔记', diagnose: true, testSession,
        }, signal);
        if (!result.success || !result.data) {
            return failed(result.failure ?? classifyXhsFailure(result.error, undefined, 'empty'));
        }
        const { likes, detailReadStatus, ...detail } = normalizeXhsLiteDetail(result.data);
        if (detailReadStatus !== 'loaded') {
            return failed({ reason: detailReadStatus === 'title_only' ? 'title' : 'empty' }, detail.title);
        }
        return { error: undefined, note: {
            ...detail, noteId: link.noteId, url: link.url,
            xsecToken: detail.xsecToken || link.xsecToken,
            xsecSource: link.xsecSource || detail.xsecSource,
            title: shareTitle || detail.title,
            ...(detail.likesKnown && { likes }),
            detailStatus: 'loaded' as const,
        } };
    } catch (error) {
        return failed(signal?.aborted ? { reason: 'timeout' } : classifyXhsFailure(error));
    }
}

type Connection = Awaited<ReturnType<typeof XhsMcpClient.testConnection>>;

export async function describeLiteTest(connection: Connection, serverUrl: string, input: string, start: number, cookie: string) {
    if (!connection.connected) {
        const reason = reportXhsFailure('代理探活', connection.failure ?? { reason: 'network' }, start);
        return `代理 · 连接失败，${reason}\n账号 · 未检查\n笔记 · 未测试`;
    }
    if (!connection.loggedIn) {
        const reason = reportXhsFailure('登录校验', connection.failure ?? { reason: 'login' }, start);
        return `代理 · 已连通\n账号 · 校验失败，${reason}\n笔记 · 未测试`;
    }
    const platform = connection.platform === 'rednote' ? 'RedNote' : '小红书';
    const ok = `代理 · 已连通\n账号 · 已登录${platform}\n笔记 · `;
    if (!input.trim()) return ok + '未测试，填入分享链接可检查详情';
    const { link, error } = await resolveSharedXhsLink(input);
    if (!link) {
        trackEvent('测试小红书笔记读取', { 结果: '链接失败' });
        return ok + `链接解析失败，${error}`;
    }
    const result = await readSharedXhsNote(link, '', serverUrl, '测试笔记', { cookie, platform: connection.platform });
    const loaded = result.note.detailStatus === 'loaded';
    trackEvent('测试小红书笔记读取', { 结果: loaded ? '已读到' : '未读到' });
    return ok + (loaded ? '读取成功' : `详情读取失败，${result.error}`);
}
