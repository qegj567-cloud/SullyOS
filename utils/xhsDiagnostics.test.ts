import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackEvent } from './analytics';
import { XhsMcpClient } from './xhsMcpClient';
import { describeLiteTest, readSharedXhsNote, resolveSharedXhsLink } from './xhsShareRead';
import { SHOWN_IN_PLACE } from './requestFailure';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

const server = 'https://bridge.test/api';
const cookie = 'a1=PRIVATE; web_session=PRIVATE';
const link = { noteId: 'a'.repeat(24), url: 'https://www.xiaohongshu.com/explore/' + 'a'.repeat(24) + '?xsec_token=PRIVATE' };
const test = async (input = '') => {
    const start = performance.now();
    const result = await XhsMcpClient.testConnection(server, cookie, undefined, true);
    return describeLiteTest(result, server, input, start, cookie);
};

describe('小红书 Lite 分步检查', () => {
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
    afterEach(() => {
        expect(JSON.stringify([vi.mocked(console.error).mock.calls, vi.mocked(trackEvent).mock.calls])).not.toMatch(/PRIVATE|xsec_token|web_session|bridge\.test|xhslink\.cn/);
        XhsMcpClient.setCookie('');
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it('代理失败时不测试账号和笔记，HTML 落地页不算连通', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('PRIVATE', { status: 503 }))
            .mockResolvedValueOnce(new Response('<html>PRIVATE</html>'));
        expect(await test(link.url)).toMatch(/代理 · 连接失败.*HTTP 503.*\n账号 · 未检查\n笔记 · 未测试/);
        expect(await test(link.url)).toContain('格式异常');
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it.each([
        [{ logged_in: false }, '登录校验未通过'],
        [{ logged_in: false, raw: { http_status: 429, msg: 'PRIVATE' } }, '上游 HTTP 429'],
        [{ error: 'cookie 缺少 a1 字段 PRIVATE' }, 'Cookie 不完整'],
        [{ logged_in: 'false' }, '格式异常'],
    ])('代理连通但账号校验失败，不取笔记', async (payload, reason) => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ status: 'ok' }))
            .mockResolvedValueOnce(Response.json(payload));
        const status = await test(link.url);
        expect(status).toContain('代理 · 已连通\n账号 · 校验失败');
        expect(status).toContain(reason);
        expect(status).toContain('笔记 · 未测试');
        expect(status).not.toMatch(/PRIVATE|成功/);
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('测试失败不替换聊天正在使用的登录凭据', async () => {
        XhsMcpClient.setCookie('a1=old');
        const fetch = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(Response.json({ status: 'ok' }))
            .mockResolvedValueOnce(Response.json({ logged_in: false }))
            .mockResolvedValueOnce(Response.json({ data: { note: { desc: 'ok' } } }));
        await test();
        await readSharedXhsNote(link, '', server);
        expect(new Headers(fetch.mock.calls[1][1]?.headers).get('x-xhs-cookie')).toBe(cookie);
        expect(new Headers(fetch.mock.calls[2][1]?.headers).get('x-xhs-cookie')).toBe('a1=old');
    });

    it('登录成功后只读取明确粘贴的笔记，使用真实分享参数，跳过评论和发消息', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
            switch (new URL(String(input)).pathname) {
                case '/api/health': return Response.json({ status: 'ok' });
                case '/api/check-login': return Response.json({ logged_in: true, nickname: 'PRIVATE', platform: 'xhs' });
                case '/api/list-feeds': return Response.json({ feeds: [{ xsec_token: 'not-the-share-token' }] });
                case '/expand-url': return Response.json({ success: true, data: { finalUrl: link.url } });
                case '/api/get-feed-detail': return Response.json({ success: true, data: { note: { desc: 'PRIVATE' } } });
                default: throw new Error('unexpected request');
            }
        });
        expect(await test()).toContain('笔记 · 未测试');
        expect(fetch).toHaveBeenCalledTimes(3);
        expect(await test('PRIVATE https://xhslink.cn/o/demo')).toBe('代理 · 已连通\n账号 · 已登录小红书\n笔记 · 读取成功');
        expect(fetch).toHaveBeenCalledTimes(8);
        const expand = fetch.mock.calls[6][1]!;
        expect(new Headers(expand.headers).has('x-xhs-cookie')).toBe(false);
        expect(new Headers(fetch.mock.calls[7][1]?.headers).get('x-xhs-cookie')).toBe(cookie);
        expect(JSON.parse(String(fetch.mock.calls[7][1]?.body))).toMatchObject({
            feed_id: link.noteId, xsec_token: 'PRIVATE', load_all_comments: false,
        });
        expect(trackEvent).toHaveBeenCalledTimes(1);
        expect(trackEvent).toHaveBeenCalledWith('测试小红书笔记读取', { 结果: '已读到' });
    });

    it.each([
        [401, {}, '登录校验未通过'],
        [403, {}, '访问被拒绝'],
        [429, {}, '请求过于频繁'],
        [504, {}, '超时'],
        [200, { success: false, raw_error: { http_status: 429, code: -104, msg: 'PRIVATE' } }, '上游 HTTP 429，接口码 -104'],
        [200, { success: false, msg: '小红书未返回笔记详情' }, '没有返回笔记内容'],
        [200, { data: { note: { title: 'PRIVATE' } } }, '只返回了标题'],
    ] as const)('详情错误只展示安全原因，HTTP %i %j', async (status, payload, expected) => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload, { status }));
        const response = await readSharedXhsNote(link, 'PRIVATE', server);
        expect(response.error).toContain(expected);
        expect(response.error).not.toContain('PRIVATE');
        expect(response.note).toEqual({ ...link, title: 'PRIVATE', likesKnown: false, detailStatus: 'unavailable' });
        expect(console.error).toHaveBeenCalledWith(SHOWN_IN_PLACE, '小红书 · 笔记详情', expect.stringMatching(/\d+ms/));
    });

    it('短链超时、中断、返回非笔记、上游拒绝访问分别报告', async () => {
        const short = 'https://xhslink.cn/o/PRIVATE';
        vi.spyOn(globalThis, 'fetch')
            .mockRejectedValueOnce(new DOMException('Fetch is aborted', 'AbortError'))
            .mockResolvedValueOnce(Response.json({ error: '展开超时' }, { status: 504 }))
            .mockResolvedValueOnce(Response.json({ success: true, data: { finalUrl: 'https://example.com/PRIVATE' } }))
            .mockResolvedValueOnce(Response.json({ error: '展开失败: 短链服务返回 HTTP 403' }, { status: 502 }));
        for (const reason of ['中止', '超时', '没有找到笔记地址', '上游 HTTP 403']) {
            const result = await resolveSharedXhsLink(short);
            expect(result.error).toContain(reason);
            expect(result.error).not.toContain('接口码');
        }
        expect(console.error).toHaveBeenCalledTimes(4);
    });

    it('到达 12 秒期限时即使设备只报 AbortError，仍按超时提示', async () => {
        const controller = new AbortController();
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
        vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
            controller.abort(new DOMException('Timeout', 'TimeoutError'));
            throw new DOMException('Fetch is aborted', 'AbortError');
        });
        const result = await resolveSharedXhsLink('https://xhslink.cn/o/PRIVATE');
        expect(timeout).toHaveBeenCalledWith(12_000);
        expect(result.error).toContain('超时');
        expect(result.error).not.toContain('中止');
    });
});
