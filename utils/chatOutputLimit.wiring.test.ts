// 私聊「达到输出上限、没写出正文」的接线守卫（源码级，同 amsg2ChatLoop.wiring.test.ts 的做法：
// useChatAI 是绑死 React 的大 hook，这里只防接线被误删 / 改回去）。
//
// 钉住三件事：
//   1. 首轮回复请求不放行空正文：公共层抛出的错误落进外层 catch，弹出报错自检（完整说明），聊天里只落一句短的
//      系统消息（outputLimitChatNote）；其它错误照旧存成「[回复处理失败: …]」；
//   2. 工具循环里后面跟着空回补救的续写轮放行空正文，补救那一跳不放行——攒下的开场白不会被一个报错丢掉，
//      补救之后还空就明说是上限；
//   3. 情绪评估遇到上限不再非流式重发一遍（重发只会再空一次、再计一次费）。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { formatUnknownError, textErrorAdvice } from './errorSelfCheck';
import { createOutputLimitError, outputLimitChatNote, outputLimitMessage, OUTPUT_LIMIT_MARKER } from './outputLimit';

const src = readFileSync(fileURLToPath(new URL('../hooks/useChatAI.ts', import.meta.url)), 'utf8');

/** 取某个 purpose 的那次 safeFetchJson 调用（往前看到最近的 safeFetchJson 开头）。 */
const callFor = (purpose: string): string => {
    const at = src.indexOf(`purpose: ${purpose} }`);
    expect(at, purpose).toBeGreaterThan(0);
    return src.slice(src.lastIndexOf('safeFetchJson(', at), at);
};

describe('私聊：达到输出上限没写出正文', () => {
    it('首轮回复不放行，外层 catch 弹出报错自检，聊天里只落一句短的', () => {
        expect(callFor("'聊天回复'")).not.toContain('__sullyAllowEmptyOutput');
        expect(src).toMatch(/showError && \(\(e as any\)\?\.__sullyUpstreamStreamError \|\| isOutputLimitError\(e\)/);
        // 输出上限落短句，其它错误照旧
        expect(src).toContain('showError && isOutputLimitError(e) ? outputLimitChatNote() : `[回复处理失败: ${errMsg}]`');
        // 自检看到的是完整的统一文案
        expect(formatUnknownError(createOutputLimitError({ maxTokens: 2000 }), '')).toContain(OUTPUT_LIMIT_MARKER);
    });

    it('没弹窗、请求拦截器也没记过的失败，把原始错误记进「查看报错」', () => {
        expect(src).toMatch(/showError\('聊天回复失败', errMsg, effectiveApi\);\s*\} else if \(!readFailureAdvice\(e\)\) \{[^}]*logShownInPlace\('\[Chat\] 私聊回复失败', e\);/);
    });

    it('聊天里那句短的：有原因、指向「查看报错」，不重复完整说明，自检仍认得出是输出上限', () => {
        const note = outputLimitChatNote();
        expect(note).toContain(OUTPUT_LIMIT_MARKER);
        expect(note).toContain('查看报错');
        expect(note).not.toContain('回复处理失败');
        expect(note.length).toBeLessThan(outputLimitMessage().length / 2);
        expect(textErrorAdvice(note)?.title).toContain('输出上限（max_tokens）太小');
    });

    it('后面有空回补救的续写轮放行，补救那一跳不放行', () => {
        for (const purpose of ["'麦当劳点餐回复'", "'瑞幸点单回复'", 'loopPurpose', 'textLoopPurpose', "'MCP 工具续写'", "'MCP 工具收尾回复'"]) {
            expect(callFor(purpose), purpose).toContain('__sullyAllowEmptyOutput: true');
        }
        for (const purpose of ["'排程后补充回复'", "'点单后补充回复'"]) {
            expect(callFor(purpose), purpose).not.toContain('__sullyAllowEmptyOutput');
        }
    });

    it('情绪评估遇到上限不再非流式重发', () => {
        expect(src).toContain('if (!api.stream || isOutputLimitError(e) || !isStreamingRejected(e)) throw e;');
    });
});
