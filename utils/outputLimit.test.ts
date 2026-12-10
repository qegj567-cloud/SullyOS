import { describe, expect, it } from 'vitest';
import {
    createOutputLimitError,
    isEmptyCompletionAtOutputLimit,
    isOutputLimitError,
    isOutputLimitReason,
    outputLimitMessage,
    outputLimitMessageFixed,
    OUTPUT_LIMIT_MARKER,
    readFinishReason,
    readRequestMaxTokens,
} from './outputLimit';

describe('isOutputLimitReason', () => {
    it.each(['length', 'max_tokens', 'max_output_tokens', 'MAX_TOKENS', 'Length', ' length '])('认 %s', reason => {
        expect(isOutputLimitReason(reason)).toBe(true);
    });
    it.each(['stop', 'content_filter', 'tool_calls', 'end_turn', '', null, undefined, 1])('不认 %s', reason => {
        expect(isOutputLimitReason(reason)).toBe(false);
    });
});

describe('readFinishReason', () => {
    it('先看 finish_reason，没有时看 native_finish_reason', () => {
        expect(readFinishReason({ choices: [{ finish_reason: 'length', native_finish_reason: 'MAX_TOKENS' }] })).toBe('length');
        expect(readFinishReason({ choices: [{ finish_reason: null, native_finish_reason: 'MAX_TOKENS' }] })).toBe('MAX_TOKENS');
        expect(readFinishReason({ choices: [{}] })).toBeUndefined();
        expect(readFinishReason(null)).toBeUndefined();
    });
});

describe('isEmptyCompletionAtOutputLimit', () => {
    const at = (message: any, finish_reason = 'length') => ({ choices: [{ message, finish_reason }] });
    it('正文为空、只有思考、只有内联 think 都算没写出正文', () => {
        expect(isEmptyCompletionAtOutputLimit(at({ content: '' }))).toBe(true);
        expect(isEmptyCompletionAtOutputLimit(at({ content: null, reasoning_content: '想了很久' }))).toBe(true);
        expect(isEmptyCompletionAtOutputLimit(at({ content: '<think>想到一半' }))).toBe(true);
        expect(isEmptyCompletionAtOutputLimit(at({ content: '' }, 'MAX_TOKENS'))).toBe(true);
    });
    it('有正文、有工具调用、结束原因不是上限都不算', () => {
        expect(isEmptyCompletionAtOutputLimit(at({ content: '话说到一半' }))).toBe(false);
        expect(isEmptyCompletionAtOutputLimit(at({ content: '', tool_calls: [{ id: 'c' }] }))).toBe(false);
        expect(isEmptyCompletionAtOutputLimit(at({ content: '' }, 'stop'))).toBe(false);
        expect(isEmptyCompletionAtOutputLimit({ data: [] })).toBe(false);
    });
});

describe('错误与文案', () => {
    it('带标记，消息里说清原因和去哪调', () => {
        const error = createOutputLimitError({ finishReason: 'length', maxTokens: 512 });
        expect(isOutputLimitError(error)).toBe(true);
        expect(isOutputLimitError(new Error(outputLimitMessage()))).toBe(false);
        expect(error.maxTokens).toBe(512);
        expect(error.message).toContain(OUTPUT_LIMIT_MARKER);
        // 数值不进通用文案：别处按报错文字里的 400/429/5xx 判断重试或降级
        expect(createOutputLimitError({ maxTokens: 400 }).message).not.toMatch(/\d/);
        expect(error.message).toContain('私聊最大生成 Token');
        expect(outputLimitMessageFixed()).toContain('请向我们反馈');
        expect(outputLimitMessageFixed()).not.toContain('私聊最大生成 Token');
    });
    it('从请求体读 max_tokens', () => {
        expect(readRequestMaxTokens(JSON.stringify({ max_tokens: 5 }))).toBe(5);
        expect(readRequestMaxTokens(JSON.stringify({ max_completion_tokens: 9 }))).toBe(9);
        expect(readRequestMaxTokens('{}')).toBeUndefined();
        expect(readRequestMaxTokens('not json')).toBeUndefined();
        expect(readRequestMaxTokens(undefined)).toBeUndefined();
    });
});
