import { beforeEach, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', () => ({ trackEvent }));
import { dismissGeneration, runGeneration, stopGeneration } from './generationRuns';

beforeEach(() => { trackEvent.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

it('每轮只报一次结局；失败带固定原因，不带 key 里的编号和报错原文', async () => {
    await runGeneration('checkphone:secret-id:order', '正在生成', async () => { throw Object.assign(new Error('API Error 401: sk-secret'), { httpStatus: 401 }); });
    await runGeneration('checkphone:secret-id:order', '正在生成', async () => 1);
    await runGeneration('checkphone:secret-id:order', '正在生成', async () => 1);
    expect(trackEvent.mock.calls).toEqual([
        ['原处生成', { 功能: '查手机', 结果: '失败', 重试: '否', 自动重试: '无', 原因: '密钥或权限' }],
        ['原处生成', { 功能: '查手机', 结果: '完成', 重试: '是', 自动重试: '无' }],
        ['原处生成', { 功能: '查手机', 结果: '完成', 重试: '否', 自动重试: '无' }],
    ]);
    expect(JSON.stringify(trackEvent.mock.calls)).not.toMatch(/secret/);
});

it('停止报「停止」；没登记的功能报「其他」；关掉失败提示后再发起不算重试', async () => {
    const run = runGeneration('unknown:1', '正在生成', () => new Promise(() => {}));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    stopGeneration('unknown:1');
    await run;
    clock.mockRestore();
    await runGeneration('unknown:1', '正在生成', async () => { throw new Error('模型返回的内容格式有误。'); });
    dismissGeneration('unknown:1');
    await runGeneration('unknown:1', '正在生成', async () => 1);
    expect(trackEvent.mock.calls.map(([, props]) => props)).toEqual([
        { 功能: '其他', 结果: '停止', 重试: '否', 自动重试: '无' },
        { 功能: '其他', 结果: '失败', 重试: '否', 自动重试: '无', 原因: '内容或其他' },
        { 功能: '其他', 结果: '完成', 重试: '否', 自动重试: '无' },
    ]);
});

it('交上云端就结束的一轮不报「完成」，结局由云端生成那边统计；没交上之前失败的照报', async () => {
    await runGeneration('personasim:1', '正在编排演出', async gen => { gen.continuesInCloud = true; return null; });
    expect(trackEvent).not.toHaveBeenCalled();
    await runGeneration('personasim:1', '正在编排演出', async () => { throw new Error('模型返回的内容格式有误。'); });
    expect(trackEvent.mock.calls.map(([, props]) => props.结果)).toEqual(['失败']);
});
