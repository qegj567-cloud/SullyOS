// 情绪评估内核（本地与 amsg Worker 共用）：达到输出上限、正文为空时，reasoning_content 里是一段
// 没写完的思考，不能拿它当评估结果；其余情况的兜底照旧。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emotionEvalTimeoutMs, requestEmotionEval } from './emotionEvalCore';
import { isFixedOutputLimitText, OUTPUT_LIMIT_MARKER } from './outputLimit';

const api = { baseUrl: 'https://llm.test/v1', apiKey: 'sk-test', model: 'm' };
const respond = (finish_reason: string, message: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, json: async () => ({ choices: [{ finish_reason, message }] }),
})));

afterEach(() => vi.unstubAllGlobals());

describe('requestEmotionEval', () => {
    it('达到上限且没有正文：不拿思考兜底，按失败报，并指向能调的那项设置', async () => {
        respond('length', { role: 'assistant', content: '', reasoning_content: '{"changed": true, "buffs": [' });
        const outcome = await requestEmotionEval(api, 'prompt');
        expect(outcome.raw).toBeNull();
        expect(outcome.error).toContain(OUTPUT_LIMIT_MARKER);
        expect(isFixedOutputLimitText(outcome.error!)).toBe(false);
        expect(outcome.error).toContain('私聊最大生成 Token');
    });

    it('按带来的输出上限发，没带时用默认 8000', async () => {
        const sent = async (maxTokens?: number) => {
            respond('stop', { role: 'assistant', content: '{"changed": false}' });
            await requestEmotionEval({ ...api, maxTokens }, 'prompt');
            return JSON.parse((vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string).max_tokens;
        };
        expect(await sent(20000)).toBe(20000);
        expect(await sent()).toBe(8000);
    });

    it('时限随输出上限放宽、最多 5 分钟；默认和调小时仍是 120 秒', () => {
        expect(emotionEvalTimeoutMs(8000)).toBe(120_000);
        expect(emotionEvalTimeoutMs(2000)).toBe(120_000);
        expect(emotionEvalTimeoutMs(12000)).toBe(180_000);
        expect(emotionEvalTimeoutMs(20000)).toBe(300_000);
        expect(emotionEvalTimeoutMs(1_000_000)).toBe(300_000);
    });

    it('正常结束、只有 reasoning_content 的中转：照旧拿它当结果', async () => {
        respond('stop', { role: 'assistant', content: '', reasoning_content: '{"changed": false}' });
        expect((await requestEmotionEval(api, 'prompt')).raw).toBe('{"changed": false}');
    });

    it('有正文时用正文；什么都没有时报原来那句', async () => {
        respond('stop', { role: 'assistant', content: '{"changed": false}' });
        expect((await requestEmotionEval(api, 'prompt')).raw).toBe('{"changed": false}');
        respond('stop', { role: 'assistant', content: '' });
        expect((await requestEmotionEval(api, 'prompt')).error).toBe('评估模型没有输出内容（finish_reason: stop）');
    });
});
