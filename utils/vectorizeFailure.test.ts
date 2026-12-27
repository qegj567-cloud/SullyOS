import { expect, it } from 'vitest';
import { describeGenerationError } from './generationRuns';
import { assertVectorizeSucceeded } from './vectorizeFailure';

const shown = (result: unknown, error?: unknown) => {
    try { assertVectorizeSucceeded(result as any, error); } catch (thrown) {
        const failure = describeGenerationError(thrown)!;
        return `${failure.title} ${failure.action}`;
    }
    return '';
};
const unauthorized = Object.assign(new Error('API Error 401: bad key'), { httpStatus: 401 });
const batch = { index: 2, total: 3, extracted: 0, ok: false, error: unauthorized.message, cause: unauthorized };

it('整轮出错时显示真实原因，不显示英文原文；没拿到错误才用笼统说明', () => {
    expect(shown(null, unauthorized)).toContain('Key');
    expect(shown(null, unauthorized)).not.toContain('bad key');
    expect(shown(null)).toContain('记忆处理未完成');
});

it('单批失败时写明第几批和真实原因', () => {
    const text = shown({ batches: [{ ...batch, index: 1, ok: true }, batch] });
    expect(text).toContain('第 2 批处理失败');
    expect(text).toContain('Key');
    // 拦截器已按 API 配置归因的，直接用那份
    expect(shown({ batches: [{ ...batch, cause: Object.assign(new Error('x'), { advice: { title: '记忆副 API 请求失败', action: '检查 Key' } }) }] })).toBe('记忆副 API 请求失败 检查 Key');
});

it('先用了云端那份、其余的没做成：写明云端存入多少，带归因的原因也不盖掉它', () => {
    const cloudPart = { stored: 3, processedMessages: 40, restFailed: true };
    const advised = Object.assign(new Error('x'), { advice: { title: '记忆副 API 请求失败', action: '检查 Key' } });
    const lead = '云端已整理 40 条消息、存入 3 条记忆，其余消息未处理';
    expect(shown({ batches: [], cloudPart }, advised)).toBe(`${lead} 记忆副 API 请求失败。检查 Key`);
    expect(shown({ batches: [{ ...batch, cause: advised }], cloudPart })).toBe(`${lead} 记忆副 API 请求失败。检查 Key`);
    expect(shown({ batches: [], cloudPart })).toBe(`${lead} 请重试。`);
    expect(shown({ batches: [], cloudPart: { stored: 3, processedMessages: 40 } })).toBe('');
});

it('全部成功时不拦', () => {
    expect(shown({ batches: [{ ...batch, ok: true }] })).toBe('');
});
