import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async importOriginal => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent }));

// 三家合成都先查缓存，这里一律当没有命中。
vi.mock('./ttsCache', () => ({ hashTtsParams: () => 'key', getCachedTts: async () => null, saveCachedTts: async () => undefined }));

const SECRET = 'PRIVATE_小明';
const load = async () => { vi.resetModules(); return import('./sessionOutcomeAnalytics'); };
let hide: () => void;

beforeEach(() => {
    trackEvent.mockClear();
    let onChange = () => {};
    vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: (_: string, fn: () => void) => { onChange = fn; } });
    hide = () => onChange();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('本次会话回复结果', () => {
    it('平时一条都不发，切到后台才按场景报一次档位；没变化不重报', async () => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('私聊', 'done');
        noteReplyOutcome('私聊', 'stopped');
        noteReplyOutcome('私聊', 'failed', Object.assign(new Error(`API Error 429: ${SECRET}`), { httpStatus: 429 }));
        noteReplyOutcome('群聊', 'done');
        expect(trackEvent).not.toHaveBeenCalled();
        hide();
        hide();
        expect(trackEvent.mock.calls).toEqual([
            ['本次会话回复结果', { 场景: '私聊', 轮数: '1-10', 失败轮数: '1', 停止轮数: '1', 最近失败原因: '限流', 构建日期: '1970-01-01' }],
            ['本次会话回复结果', { 场景: '群聊', 轮数: '1-10', 失败轮数: '0', 停止轮数: '0', 最近失败原因: '无', 构建日期: '1970-01-01' }],
        ]);
        expect(JSON.stringify(trackEvent.mock.calls)).not.toContain('PRIVATE');
    });

    it('没点停止却遇到 AbortError 照样算失败；没同意发送内容的不计', async () => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('群聊', 'failed', { name: 'ProviderConsentDeclinedError', providerConsentDeclined: true });
        hide();
        expect(trackEvent).not.toHaveBeenCalled();
        noteReplyOutcome('群聊', 'failed', new DOMException('', 'AbortError'));
        hide();
        expect(trackEvent.mock.calls[0][1]).toMatchObject({ 轮数: '1-10', 失败轮数: '1' });
    });

    it('旧内核缺少方法时归为「程序错误」，不混进网络或内容', async () => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('私聊', 'failed', new TypeError('e.signal.throwIfAborted is not a function'));
        hide();
        expect(trackEvent.mock.calls[0][1]).toMatchObject({ 失败轮数: '1', 最近失败原因: '程序错误' });
    });

    it.each([
        [new TypeError('Failed to fetch'), '网络'],
        [new TypeError('Load failed'), '网络'],
        [new TypeError('network error'), '网络'],
        [new TypeError('The Internet connection appears to be offline.'), '网络'],
        [new TypeError('The request timed out.'), '超时'],
        [Object.assign(new Error('似乎已断开与互联网的连接。'), { unreachable: true }), '网络'],
        [new Error('API返回了空响应 (HTTP 200)'), '内容或其他'],
        [new Error('API Error 401: no key'), '密钥或权限'],
        [new DOMException('x', 'QuotaExceededError'), '本机存储'],
        [new Error('外层说明', { cause: new DOMException('x', 'TransactionInactiveError') }), '本机存储'],
        [new SyntaxError('Unexpected token'), '内容或其他'],
        [new Error('模型返回的内容格式有误。'), '内容或其他'],
    ])('%s 归为 %s', async (error, reason) => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('通话', 'failed', error);
        hide();
        expect(trackEvent.mock.calls[0][1].最近失败原因).toBe(reason);
    });
});

describe('本次会话语音合成', () => {
    it('成功和失败都计数，失败原样抛给调用方', async () => {
        const { measureSpeech } = await load();
        await expect(measureSpeech('fishaudio', async () => 'audio')).resolves.toBe('audio');
        const error = new Error(`鱼声 TTS 失败 (HTTP 402)：${SECRET}`);
        await expect(measureSpeech('fishaudio', async () => { throw error; })).rejects.toBe(error);
        hide();
        expect(trackEvent.mock.calls).toEqual([
            ['本次会话语音合成', { 服务商: 'fishaudio', 次数: '1-10', 失败次数: '1', 最近失败原因: '余额', 构建日期: '1970-01-01' }],
        ]);
    });

    it('三家服务商的合成入口都会计数', async () => {
        await load();
        const { synthesizeSpeechDetailed } = await import('./ttsRouter');
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: SECRET }), { status: 401, headers: { 'Content-Type': 'application/json' } })));
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const char = { id: 'c', name: SECRET, voiceProfile: { voiceId: 'v', fishReferenceId: 'a'.repeat(32), elevenLabsVoiceId: 'EXAVITQu4vr4xnSDxMaL' } } as any;
        const config = { minimaxApiKey: 'k', fishAudioApiKey: 'k', elevenLabsApiKey: 'k' } as any;
        for (const ttsProvider of ['minimax', 'fishaudio', 'elevenlabs']) {
            await expect(synthesizeSpeechDetailed('你好', char, { ...config, ttsProvider })).rejects.toThrow();
        }
        hide();
        expect(trackEvent.mock.calls.map(([, props]) => [props.服务商, props.失败次数, props.最近失败原因]))
            .toEqual([['minimax', '1', '密钥或权限'], ['fishaudio', '1', '密钥或权限'], ['elevenlabs', '1', '密钥或权限']]);
        expect(JSON.stringify(trackEvent.mock.calls)).not.toContain('PRIVATE');
        vi.mocked(console.log).mockRestore();
    });

    it('中途取消的不计', async () => {
        const { measureSpeech } = await load();
        await expect(measureSpeech('minimax', async () => { throw new DOMException('', 'AbortError'); })).rejects.toThrow();
        const stopped = new AbortController();
        stopped.abort(new Error('换了一句'));
        await expect(measureSpeech('minimax', async () => { throw stopped.signal.reason; }, stopped.signal)).rejects.toThrow();
        hide();
        expect(trackEvent).not.toHaveBeenCalled();
    });
});

it('MiniMax 用 HTTP 200 回的业务错误换成对应的状态码', async () => {
    const { minimaxHttpStatus } = await import('./minimaxTts');
    expect([1004, 2049, 1008, 2067, 1002, 1039, 2056, 2062, 2066, 1000, 2064, 2013, 0, undefined].map(code => minimaxHttpStatus(200, code)))
        .toEqual([401, 401, 402, 402, 429, 429, 429, 429, 408, 500, 503, 400, undefined, undefined]);
    expect(minimaxHttpStatus(502)).toBe(502);
});

it('ElevenLabs 额度用尽回的是 401，归为余额而不是密钥', async () => {
    const { elevenLabsError } = await import('./elevenLabsTts');
    expect(elevenLabsError(401, '{"detail":{"status":"quota_exceeded"}}')).toMatchObject({ httpStatus: 402 });
    expect(elevenLabsError(401, '{"detail":{"status":"invalid_api_key"}}')).toMatchObject({ httpStatus: 401 });
});
