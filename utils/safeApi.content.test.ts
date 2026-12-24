import { describe, expect, it } from 'vitest';
import { extractContent, safeResponseJson } from './safeApi';

describe('extractContent structured responses', () => {
    it('does not publish a reasoning-only response as an answer', () => {
        expect(extractContent({choices:[{message:{content:null,reasoning_content:'只想了，还没有回答'}}]})).toBe('');
        expect(extractContent({choices:[{message:{content:[{thought:true,text:'摘要'}]}}]})).toBe('');
    });
    it('reads string content', () => {
        expect(extractContent({ choices: [{ message: { content: ' hello ' } }] })).toBe('hello');
    });

    it('joins OpenAI-style structured text parts', () => {
        expect(extractContent({ choices: [{ message: { content: [
            { type: 'text', text: '你' },
            { type: 'text', text: '好' },
        ] } }] })).toBe('你好');
    });

    it('accepts object content without calling string methods on the object', () => {
        expect(extractContent({ choices: [{ message: { content: { text: 'pong' } } }] })).toBe('pong');
    });
});

describe('解析不了的响应体：错误会进日志，2xx 的可能就是模型写的正文，不带内容', () => {
    const failOf = (body: string, status: number, type = 'application/json') =>
        safeResponseJson(new Response(body, { status, headers: { 'content-type': type } })).then(() => '', (error: Error) => error.message);

    it.each([
        ['纯文字', '小梨在海边哭了一场', 'application/json', 'API返回了无效JSON (HTTP 200): 共 9 字，以文字开头'],
        ['截断的 JSON', '{"content":"小梨在海边哭了', 'application/json', '以「{」开头'],
        ['认不出的事件流', 'data: 小梨在海边哭了一场\n\n', 'text/event-stream', 'API流式响应未返回有效数据 (HTTP 200): 1 行事件'],
    ])('%s：只写长度和开头的样子', async (_name, body, type, expected) => {
        const message = await failOf(body, 200, type);
        expect(message).toContain(expected);
        expect(message).not.toContain('小梨');
    });

    it('非 2xx 的是服务商给的说明，照带', async () => {
        expect(await failOf('upstream quota exceeded', 502)).toContain('upstream quota exceeded');
    });
});
