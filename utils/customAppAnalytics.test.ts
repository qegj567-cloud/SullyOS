/**
 * 自定义 App 的统计：装了哪些 App 是隐私，App 的标识、名字、作者、版本一个字都不能出门，
 * 属性只可能是白名单里的字面量（docs/analytics.md「加新埋点的规矩」）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));

import {
    trackCustomAppCrashNoticeShown,
    trackCustomAppIconChanged,
    trackCustomAppImport,
    trackCustomAppStopped,
    trackCustomAppUninstalled,
} from './customAppAnalytics';

const SECRET = 'xiaoming.private-ledger 小明的记账本 v1.2.3';

beforeEach(() => { trackEvent.mockClear(); });

describe('自定义 App 统计', () => {
    it('导入的每个结局只报固定的结果', () => {
        for (const result of ['invalid', 'review', 'installed', 'updated', 'failed'] as const) trackCustomAppImport(result);
        expect(trackEvent.mock.calls).toEqual([
            ['应用管理导入 App', { 结果: '没通过校验' }],
            ['应用管理导入 App', { 结果: '进入安装页' }],
            ['应用管理导入 App', { 结果: '新装' }],
            ['应用管理导入 App', { 结果: '更新' }],
            ['应用管理导入 App', { 结果: '安装失败' }],
        ]);
    });

    it('认不出的导入结果不报，原型链上的名字也不算', () => {
        trackCustomAppImport(SECRET as any);
        trackCustomAppImport('toString' as any);
        expect(trackEvent).not.toHaveBeenCalled();
    });

    it('停止原因只有四个代号，别的值报其他', () => {
        for (const reason of ['node-limit', 'message-rate', 'worker-error', 'unresponsive', SECRET, 'constructor', 42]) trackCustomAppStopped(reason);
        expect(trackEvent.mock.calls.map(([, data]) => data.原因)).toEqual([
            'node-limit', 'message-rate', 'worker-error', 'unresponsive', '其他', '其他', '其他',
        ]);
    });

    it('换图标只报是换了还是恢复了', () => {
        trackCustomAppIconChanged(false);
        trackCustomAppIconChanged(true);
        expect(trackEvent.mock.calls).toEqual([
            ['应用管理换 App 图标', { 动作: '换图标' }],
            ['应用管理换 App 图标', { 动作: '恢复原图标' }],
        ]);
    });

    it('卸载和崩溃提醒不带属性', () => {
        trackCustomAppUninstalled();
        trackCustomAppCrashNoticeShown();
        expect(trackEvent.mock.calls).toEqual([['应用管理卸载 App'], ['弹出自定义 App 未正常退出提醒']]);
        expect(JSON.stringify(trackEvent.mock.calls)).not.toContain('小明');
    });
});
