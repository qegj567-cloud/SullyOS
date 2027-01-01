import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';
import { describe, expect, it } from 'vitest';
import {
    createOutputLimitError,
    isEmptyCompletionAtOutputLimit,
    isOutputLimitError,
    isOutputLimitReason,
    MIN_FIXED_OUTPUT_TOKENS,
    outputLimitMessage,
    isFixedOutputLimitText,
    outputLimitMessageFixed,
    collaborationOutputLimit,
    nativeLongOutputTokens,
    ownOutputLimit,
    taskMaxTokens,
    outputLimitPushMessage,
    outputLimitShortMessage,
    outputLimitTestMessage,
    OUTPUT_LIMIT_FIXED_MARKER,
    OUTPUT_LIMIT_MARKER,
    shortenOutputLimitText,
    readFinishReason,
    readRequestMaxTokens,
} from './outputLimit';
import { textErrorAdvice } from './errorSelfCheck';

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
        const error = createOutputLimitError({ maxTokens: 512 });
        expect(isOutputLimitError(error)).toBe(true);
        expect(isOutputLimitError(new Error(outputLimitMessage()))).toBe(false);
        expect(error.maxTokens).toBe(512);
        expect(error.message).toContain(OUTPUT_LIMIT_MARKER);
        // 数值不进通用文案：别处按报错文字里的 400/429/5xx 判断重试或降级
        expect(createOutputLimitError({ maxTokens: 400 }).message).not.toMatch(/\d/);
        // 走公共层的功能有的上限能在设置里调、有的写死，通用文案两条路都给
        expect(error.message).toContain('最大生成 Token');
        expect(error.message).toContain('关闭思考');
        expect(error.message).toContain('请向我们反馈');
        expect(outputLimitMessageFixed()).toContain('请向我们反馈');
        expect(outputLimitMessageFixed()).not.toContain('最大生成 Token');
        expect(outputLimitTestMessage()).not.toMatch(/\d/);
    });
    it('提示条用的短提示：一句话、带原因，写死的不提调不到的设置；自检认得出', () => {
        const short = outputLimitShortMessage();
        expect(short).toBe(outputLimitPushMessage());
        expect(short).toContain(OUTPUT_LIMIT_MARKER);
        expect(short.length).toBeLessThan(outputLimitMessage().length * 0.6);
        const fixed = outputLimitShortMessage(true);
        expect(fixed).toContain(OUTPUT_LIMIT_FIXED_MARKER);
        expect(fixed).not.toContain('最大生成 Token');
        expect(fixed.length).toBeLessThan(outputLimitMessageFixed().length);
        expect(textErrorAdvice(short)?.title).toContain('输出上限（max_tokens）太小');
        expect(textErrorAdvice(fixed)?.action).toContain('无法在设置中调整');
    });
    it('提示条兜底：整段说明换成短提示（通用版、带不带数值的短版都认），前缀和其它文字原样', () => {
        expect(shortenOutputLimitText(`点评失败: ${createOutputLimitError().message}`)).toBe(`点评失败: ${outputLimitShortMessage()}`);
        const fixed = createOutputLimitError({ fixed: true, maxTokens: 8000 });
        expect(fixed.message).toBe(outputLimitMessageFixed(8000));
        expect(fixed.fixedLimit).toBe(true);
        expect(shortenOutputLimitText(`归档失败: ${fixed.message}`)).toBe(`归档失败: ${outputLimitShortMessage(true)}`);
        expect(shortenOutputLimitText(outputLimitMessageFixed())).toBe(outputLimitShortMessage(true));
        expect(shortenOutputLimitText('API Error 502')).toBe('API Error 502');
        expect(shortenOutputLimitText(outputLimitShortMessage())).toBe(outputLimitShortMessage());
    });
    // 没更新的 Worker 和已经存下的记录里是旧说法，提示条和自检两种都要认
    it('旧版 Worker 的说法：同样换成短提示，写死的上限仍给「设置调不了」的建议', () => {
        const thinking = '带思考的模型会先把额度用在思考上。';
        const oldGeneral = `模型没有写出正文：${OUTPUT_LIMIT_MARKER}，${thinking}可以调低或关闭思考，或到 API 配置的「高级」里调大「私聊最大生成 Token」；调过仍然出现，请向我们反馈。`;
        const oldFixed = (limit = '') => `模型没有写出正文：${OUTPUT_LIMIT_MARKER}${limit}，${thinking}这项功能的上限是固定的，可以调低或关闭思考；仍然出现，请向我们反馈。`;
        expect(shortenOutputLimitText(`归档失败: ${oldGeneral}`)).toBe(`归档失败: ${outputLimitShortMessage()}`);
        expect(shortenOutputLimitText(oldFixed())).toBe(outputLimitShortMessage(true));
        expect(shortenOutputLimitText(`评估失败: ${oldFixed('（这次是 8000）')}`)).toBe(`评估失败: ${outputLimitShortMessage(true)}`);
        expect(textErrorAdvice(oldFixed('（这次是 8000）'))?.action).toContain('无法在设置中调整');
        expect(textErrorAdvice(oldGeneral)?.action).toContain('最大生成 Token');
        expect(isFixedOutputLimitText(oldFixed())).toBe(true);
        expect(isFixedOutputLimitText(outputLimitMessageFixed())).toBe(true);
        expect(isFixedOutputLimitText(oldGeneral)).toBe(false);
    });
    it('从请求体读 max_tokens', () => {
        expect(readRequestMaxTokens(JSON.stringify({ max_tokens: 5 }))).toBe(5);
        expect(readRequestMaxTokens(JSON.stringify({ max_completion_tokens: 9 }))).toBe(9);
        expect(readRequestMaxTokens('{}')).toBeUndefined();
        expect(readRequestMaxTokens('not json')).toBeUndefined();
        expect(readRequestMaxTokens(undefined)).toBeUndefined();
    });
});

/**
 * 回归守卫：代码里写死的输出上限不低于 MIN_FIXED_OUTPUT_TOKENS（理由见 outputLimit.ts 里这个常量的注释）。
 * 扫源码里「上限字段: 数字」「上限字段: 用户设置 ?? 数字（或三元的另一支）」「Math.min(…, 数字)」
 * 「XXX_MAX_TOKENS = 数字」几种写法；按位置传给自己封装的请求函数的扫不到，靠评审。先粗剥注释，免得注释里提到的旧数值误报。
 */
describe('写死的输出上限', () => {
    const ROOT = join(__dirname, '..');
    const SRC_DIRS = ['utils', 'apps', 'components', 'hooks', 'features', 'context'];
    const LIMIT_KEY = String.raw`(?:max_tokens|max_completion_tokens|max_output_tokens|maxTokens|maxOutputTokens)`;
    const PATTERNS = [
        new RegExp(String.raw`\b${LIMIT_KEY}['"]?\s*:\s*(\d[\d_]*)\b(?!\s*[*/+-])`, 'g'),
        new RegExp(String.raw`\b${LIMIT_KEY}['"]?\s*:[^,}\n]*?(?:\?\?|\s:)\s*(\d[\d_]*)\b`, 'g'),
        new RegExp(String.raw`\b${LIMIT_KEY}['"]?\s*:\s*Math\.min\([^\n]*?,\s*(\d[\d_]*)\s*\)`, 'g'),
        new RegExp(String.raw`\btaskMaxTokens\([^,()]+,\s*(?:Math\.min\()?(\d[\d_]*)`, 'g'),
        new RegExp(String.raw`Math\.min\(\s*dialogueMaxTokens\([^)]*\)\s*,\s*(\d[\d_]*)\s*\)`, 'g'),
        new RegExp(String.raw`\b[A-Z_]*MAX_TOKENS\s*=\s*(\d[\d_]*)\b`, 'g'),
    ];
    // 有理由留在 4000 以下的，按「文件 → 允许的数值」登记，写明理由。
    const EXCEPTIONS: Record<string, number[]> = {
        // 豆包视频理解：请求里已经关掉思考，额度不会被思考吃掉
        // 自定义视频接口的默认值：接的是什么模型不确定，部分视觉模型的输出上限本身就低于 4000，调大可能直接 400
        'utils/companion/videoProviders.ts': [1200, 1000],
    };

    const walk = (dir: string, out: string[] = []): string[] => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) {
                if (name !== 'node_modules') walk(full, out);
            } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
                out.push(full);
            }
        }
        return out;
    };
    const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

    it(`源码里写死的上限都不低于 ${MIN_FIXED_OUTPUT_TOKENS}`, () => {
        const offenders: string[] = [];
        for (const file of SRC_DIRS.flatMap(dir => walk(join(ROOT, dir)))) {
            const rel = relative(ROOT, file).split(sep).join('/');
            const src = stripComments(readFileSync(file, 'utf8'));
            for (const pattern of PATTERNS) {
                for (const match of src.matchAll(pattern)) {
                    const value = Number(match[1].replace(/_/g, ''));
                    if (value >= MIN_FIXED_OUTPUT_TOKENS || EXCEPTIONS[rel]?.includes(value)) continue;
                    offenders.push(`${rel}: ${match[0]}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    /**
     * 请求体里的 max_tokens 不直接写数：写死了，用户在 API 面板里填的上限就不起作用，也没有任何提示。
     * 功能只报默认值，由 taskMaxTokens 折算；角色回复用 dialogueMaxTokens。
     */
    it('请求体里的 max_tokens 都经公共取值，不直接写数', () => {
        // 请求体里不是现场调公共取值的，按文件登记，写明那个数从哪来
        const REGISTERED = new Set([
            // 确实不跟设置走的
            'utils/visionApi.ts', // 识图输出短，部分视觉模型的上限本身就低，不跟着主 API 放大
            'utils/companion/vision.ts', // 同上
            'utils/companion/videoProviders.ts', // 各家视频接口自己的限制
            'utils/companion/apiTests.ts', // 识图的连接测试，与识图发一样的值
            'utils/christmas2026/windowWriter.ts', // 每一幕的篇幅预算，用户填得更小时跟用户
            'utils/christmas2026/fifthWriter.ts', // 用户填了就按填的发，没填不带
            'utils/anthropicApi.ts', // 协议转换层：上层没带时补 Anthropic 的必填字段
            // 前面已经经公共取值算好，这里只是往下传
            'hooks/useChatAI.ts', 'utils/awayMessage.ts', 'utils/groupChat/requestPipeline.ts', // resolveDialogueLlmParams
            'utils/groupChat/gameModel.ts', // dialogueMaxTokens；猜图用识图 API
            'utils/friendFeedRefresh.ts', 'utils/friendFeedReplies.ts', // 同一个数还要写进提示词
            'utils/emotionEvalCore.ts', // 前端算好随评估配置带来
            'utils/customApps/hostData.ts', // 宿主按 dialogueMaxTokens 封顶
            'utils/storyTheater.ts', // 剧情预设自己的「最大输出」
            'utils/outputLimit.ts',
            // 写的是任务默认值，发出前过 withMemoryLlmParams
            'apps/GroupChat.tsx', 'utils/memoryPalace/requestParams.ts', 'utils/memoryPalace/digestion.ts',
            'utils/memoryPalace/eventBoxCompression.ts', 'utils/memoryPalace/externalMemory.ts', 'utils/memoryPalace/extraction.ts',
            'utils/memoryPalace/links.ts', 'utils/memoryPalace/migration.ts', 'utils/memoryPalace/roomPlateCloud.ts', 'utils/memoryPalace/roomPlates.ts',
        ]);
        const offenders: string[] = [];
        const unused = new Set(REGISTERED);
        for (const file of SRC_DIRS.flatMap(dir => walk(join(ROOT, dir)))) {
            const rel = relative(ROOT, file).split(sep).join('/');
            const src = stripComments(readFileSync(file, 'utf8'));
            for (const match of src.matchAll(/\b(?:max_tokens|max_completion_tokens|max_output_tokens)['"]?\??\s*(?::|=(?!=))\s*([^,;}\n]+)/g)) {
                // 类型声明不算
                if (/^(?:number|string)\b/.test(match[1]) || /^(?:taskMaxTokens|dialogueMaxTokens)\(/.test(match[1])) continue;
                if (REGISTERED.has(rel)) unused.delete(rel);
                else offenders.push(`${rel}: ${match[0]}`);
            }
        }
        expect(offenders).toEqual([]);
        expect([...unused], '登记了却已经用不着的，从名单里去掉').toEqual([]);
    });
});

describe('nativeLongOutputTokens', () => {
    it('4.5 及以后的 Claude 流式给 64000、非流式给 16000', () => {
        for (const model of ['claude-opus-4-5-20251101', 'claude-haiku-4-5', 'claude-sonnet-4.6', 'anthropic/claude-opus-5', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2']) {
            expect(nativeLongOutputTokens(model, true), model).toBe(64000);
            expect(nativeLongOutputTokens(model, false), model).toBe(16000);
        }
    });
    it('更早的、认不出的模型保持 8000，不超过它们的上限', () => {
        for (const model of ['claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022', 'claude-opus-4-1', 'claude-sonnet-4-20250514', 'deepseek-chat', '']) {
            expect(nativeLongOutputTokens(model, true), model).toBe(8000);
        }
    });
});

describe('上限归协同设置管时的提示', () => {
    it('没写出正文、测试连接、提示条、自检都指向「单次最大输出」', () => {
        const error = createOutputLimitError({ owner: 'collaboration' });
        expect(error.limitOwner).toBe('collaboration');
        const texts = [error.message, outputLimitTestMessage('collaboration'), shortenOutputLimitText(`生成失败：${error.message}`), textErrorAdvice(error.message)!.action];
        for (const text of texts) { expect(text).toContain('「单次最大输出」'); expect(text).not.toContain('最大生成 Token'); }
        expect(shortenOutputLimitText(`生成失败：${error.message}`)).not.toContain('请向我们反馈');
    });
    it('没写归属的照旧指向「最大生成 Token」', () => {
        expect(createOutputLimitError()).not.toHaveProperty('limitOwner');
        for (const text of [outputLimitMessage(), outputLimitTestMessage(), outputLimitShortMessage()]) { expect(text).toContain('最大生成 Token'); expect(text).not.toContain('单次最大输出'); }
    });
});

describe('collaborationOutputLimit', () => {
    const openai = { native: false, model: 'model', stream: true }, native = { native: true, model: 'claude-opus-5-6', stream: true };
    it('填了就发填的，最少 8000；不是正整数当作没填', () => {
        expect(collaborationOutputLimit(2000, openai)).toEqual({ max_tokens: 8000 });
        expect(collaborationOutputLimit(32000, openai)).toEqual({ max_tokens: 32000 });
        expect(collaborationOutputLimit(2000, native)).toEqual({ max_tokens: 8000 });
        for (const bad of [0, -1, 1.5, NaN, undefined]) expect(collaborationOutputLimit(bad, openai)).toEqual({});
    });
    it('没填时原生接口按型号给，其他接口不带', () => {
        expect(collaborationOutputLimit(undefined, native)).toEqual({ max_tokens: 64000 });
        expect(collaborationOutputLimit(undefined, openai)).toEqual({});
    });
});

describe('taskMaxTokens / ownOutputLimit', () => {
    it('功能自己的 API 面板填了就按填的发，填小也照发', () => {
        expect(taskMaxTokens({ maxTokens: 20000, maxTokensSource: 'own' }, 8000)).toBe(20000);
        expect(taskMaxTokens({ maxTokens: 3000, maxTokensSource: 'own' }, 8000)).toBe(3000);
    });
    it('跟随主 API 时取大的：调大一起放开，照聊天填小的不截断长输出', () => {
        expect(taskMaxTokens({ maxTokens: 20000 }, 8000)).toBe(20000);
        expect(taskMaxTokens({ maxTokens: 2000 }, 8000)).toBe(8000);
    });
    it('数是从主 API 借来的、这次用的是另一套连接：用功能默认值，不把别家的上限发过去', () => {
        expect(taskMaxTokens({ maxTokens: 64000, maxTokensSource: 'inherited' }, 8000)).toBe(8000);
        expect(ownOutputLimit({ maxTokens: 64000, maxTokensSource: 'inherited' })).toEqual({});
    });
    it('没填或不是正整数时用功能默认值', () => {
        for (const maxTokens of [undefined, 0, -1, 1.5, NaN, '9000' as any]) {
            expect(taskMaxTokens({ maxTokens }, 8000)).toBe(8000);
            expect(taskMaxTokens({ maxTokens, maxTokensSource: 'own' }, 8000)).toBe(8000);
        }
    });
    it('原来不设限的功能只在自己面板填了时才带上限', () => {
        expect(ownOutputLimit({ maxTokens: 20000, maxTokensSource: 'own' })).toEqual({ max_tokens: 20000 });
        expect(ownOutputLimit({ maxTokens: 2000 })).toEqual({});
        expect(ownOutputLimit({})).toEqual({});
    });
});
