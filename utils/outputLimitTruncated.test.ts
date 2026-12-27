// 「有正文、但话说到一半就达到输出上限」：公共判断、JSON 任务报错说明、调用记录。
// 见 docs/api-call-log.md「达到输出上限、回复被截断」。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    describeOutputLimit,
    isEmptyCompletionAtOutputLimit,
    isTruncatedCompletionAtOutputLimit,
    OUTPUT_LIMIT_FIXED_MARKER,
    outputLimitIncompleteMessage,
    outputLimitTruncatedNote,
} from './outputLimit';
import { textErrorAdvice } from './errorSelfCheck';
import { recordApiCall, scanSseForLog } from './apiCallLog';
import { DB } from './db';

const reply = (content: string, finish_reason = 'length', extra: Record<string, unknown> = {}) =>
    ({ choices: [{ finish_reason, message: { role: 'assistant', content, ...extra } }] });

describe('isTruncatedCompletionAtOutputLimit', () => {
    it('有正文、结束原因是上限：算截断（各家叫法都认）', () => {
        expect(isTruncatedCompletionAtOutputLimit(reply('话说到一半'))).toBe(true);
        expect(isTruncatedCompletionAtOutputLimit(reply('话说到一半', 'MAX_TOKENS'))).toBe(true);
        expect(isTruncatedCompletionAtOutputLimit({ choices: [{ native_finish_reason: 'max_output_tokens', message: { content: '半句' } }] })).toBe(true);
    });

    it('空正文、只有思考的归「没写出正文」那一类，不算截断', () => {
        expect(isTruncatedCompletionAtOutputLimit(reply(''))).toBe(false);
        expect(isTruncatedCompletionAtOutputLimit(reply('<think>想了很久</think>'))).toBe(false);
        expect(isEmptyCompletionAtOutputLimit(reply(''))).toBe(true);
    });

    it('带 tool_calls 的中间轮、正常结束、没有响应都不算', () => {
        expect(isTruncatedCompletionAtOutputLimit(reply('我查一下', 'length', { tool_calls: [{ id: 't1' }] }))).toBe(false);
        expect(isTruncatedCompletionAtOutputLimit(reply('完整的一句话。', 'stop'))).toBe(false);
        expect(isTruncatedCompletionAtOutputLimit(undefined)).toBe(false);
    });

    it('统一短文案含「回复被截断」，查看报错的自检据此归类', () => {
        expect(outputLimitTruncatedNote()).toContain('回复被截断');
        expect(outputLimitTruncatedNote()).toContain('max_tokens');
    });
});

describe('describeOutputLimit：JSON 任务解析失败时接在报错后面', () => {
    it('结束原因是上限：带上统一说明', () => {
        expect('总结格式无法解析' + describeOutputLimit(reply('{"title": "半截'))).toBe(`总结格式无法解析（${outputLimitTruncatedNote()}）`);
    });

    it('没被截断的解析失败：原报错一字不变', () => {
        expect('AI 输出格式无法解析，请重试' + describeOutputLimit(reply('不是 JSON', 'stop'))).toBe('AI 输出格式无法解析，请重试');
        expect(describeOutputLimit(undefined)).toBe('');
        expect(describeOutputLimit(reply('', 'length', { tool_calls: [{ id: 't1' }] }))).toBe('');
    });
});

describe('被截断、内容不能用：直接说原因，不说「请重试」', () => {
    it('一句话带原因和去处，自检归到「回复被截断」', () => {
        const text = outputLimitIncompleteMessage();
        expect(text).toContain(outputLimitTruncatedNote());
        expect(text).toContain('私聊最大生成 Token');
        expect(text).not.toContain('请重试');
        expect(text).not.toMatch(/（[^）]*（/); // 括号不套两层
        expect(textErrorAdvice(text)?.title).toContain('回复被截断');
        // 上限写死的不提调不到的设置
        expect(outputLimitIncompleteMessage(true)).toContain(OUTPUT_LIMIT_FIXED_MARKER);
        expect(outputLimitIncompleteMessage(true)).not.toContain('私聊最大生成 Token');
    });

    it('群聊导演模式与话题盒：被截断时换这句，其余原文案不变', () => {
        const group = readFileSync(fileURLToPath(new URL('../apps/GroupChat.tsx', import.meta.url)), 'utf8');
        expect(group).toContain("isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage() : '模型返回的内容格式有误。请重新生成。'");
        expect(group).toContain("isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage(true) : '模型返回的内容格式有误。请重新整理。'");
        // 给用户看的提示不接 describeOutputLimit 的后缀；控制台日志里可以带
        expect(group).not.toMatch(/addToast\([^\n]*describeOutputLimit/);
        expect(group).not.toMatch(/explicitNotices\.push\([^\n]*describeOutputLimit/);
    });
});

describe('气泡下的小字：展开的去处提示深浅装扮下都读得清', () => {
    it('去处提示写死深字，不用浅灰', () => {
        const note = readFileSync(fileURLToPath(new URL('../components/chat/OutputLimitNote.tsx', import.meta.url)), 'utf8');
        const hint = note.match(/sully-chat-output-limit-hint[^"]*"/)?.[0] ?? '';
        expect(hint).toContain('text-slate-600');
        expect(hint).not.toMatch(/text-slate-(?:200|300|400)\b/);
    });
});

describe('调用记录：被截断但有正文', () => {
    afterEach(() => vi.restoreAllMocks());

    const recordAndRead = async (input: Parameters<typeof recordApiCall>[0]) => {
        const append = vi.spyOn(DB, 'appendApiCallLog').mockResolvedValue(undefined as any);
        recordApiCall(input);
        await vi.waitFor(() => expect(append).toHaveBeenCalled());
        return append.mock.calls[0][0] as any;
    };

    it('整包 JSON：仍算成功，带 outputTruncated 标识', async () => {
        const entry = await recordAndRead({ url: 'https://llm.test/v1/chat/completions', status: 200, ok: true, response: reply('话说到一半') });
        expect(entry.ok).toBe(true);
        expect(entry.outputTruncated).toBe(true);
        expect(entry.outputLimit).toBeUndefined();
    });

    it('正常结束的不带标识', async () => {
        const entry = await recordAndRead({ url: 'https://llm.test/v1/chat/completions', status: 200, ok: true, response: reply('完整。', 'stop') });
        expect(entry.ok).toBe(true);
        expect(entry.outputTruncated).toBeUndefined();
    });

    it('流式原文也认得出', () => {
        const sse = [
            'data: {"choices":[{"delta":{"content":"话说"}}]}',
            'data: {"choices":[{"delta":{"content":"到一半"},"finish_reason":"length"}]}',
            'data: [DONE]',
        ].join('\n');
        expect(scanSseForLog(sse)).toMatchObject({ outputTruncated: true });
        expect(scanSseForLog(sse).outputLimit).toBeUndefined();
    });
});

describe('见面、通话：没有私聊气泡，用现有提示说一句', () => {
    const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
    it.each([['../apps/DateApp.tsx', 'data'], ['../apps/CallApp.tsx', 'chatData']])('%s', (path, dataVar) => {
        expect(read(path)).toContain(`if (isTruncatedCompletionAtOutputLimit(${dataVar})) addToast(outputLimitTruncatedNote(), 'info');`);
    });
});
