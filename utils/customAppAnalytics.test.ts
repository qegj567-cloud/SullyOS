/**
 * 自定义 App 的统计：装了哪些 App 是隐私，App 的标识、名字、作者、版本一个字都不能出门，
 * 属性只可能是白名单里的字面量（docs/analytics.md「加新埋点的规矩」）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));

import {
    createCustomAppUsageTracker,
    trackCustomAppCrashNoticeShown,
    trackCustomAppFullscreen,
    trackCustomAppGuideDownload,
    trackCustomAppIconChanged,
    trackCustomAppImport,
    trackCustomAppStopped,
    trackCustomAppUninstalled,
} from './customAppAnalytics';

const SECRET = 'xiaoming.private-ledger 小明的记账本 v1.2.3';

beforeEach(() => { trackEvent.mockClear(); });

describe('自定义 App 统计', () => {
    it('导入的每个结局只报固定的结果', () => {
        for (const result of ['invalid', 'review', 'installed', 'updated', 'failed'] as const) trackCustomAppImport(result, 'file');
        trackCustomAppImport('installed', 'maker');
        expect(trackEvent.mock.calls).toEqual([
            ['应用管理导入 App', { 结果: '没通过校验', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '进入安装页', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '新装', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '更新', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '安装失败', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '新装', 来源: '协同' }],
        ]);
    });

    it('认不出的导入结果或来源不报，原型链上的名字也不算', () => {
        trackCustomAppImport(SECRET as any, 'file');
        trackCustomAppImport('toString' as any, 'file');
        trackCustomAppImport('installed', SECRET as any);
        trackCustomAppImport('installed', 'toString' as any);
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

    it('下载开发文档只报三种结局', () => {
        for (const result of ['saved', 'cancelled', 'failed', SECRET, 'toString']) trackCustomAppGuideDownload(result as any);
        expect(trackEvent.mock.calls).toEqual([
            ['应用管理下载开发文档', { 结果: '已保存' }],
            ['应用管理下载开发文档', { 结果: '取消' }],
            ['应用管理下载开发文档', { 结果: '失败' }],
        ]);
    });

    it('切换全屏只报进入还是退出', () => {
        trackCustomAppFullscreen(true);
        trackCustomAppFullscreen(false);
        expect(trackEvent.mock.calls).toEqual([['自定义 App 切换全屏', { 动作: '进入' }], ['自定义 App 切换全屏', { 动作: '退出' }]]);
    });

    it('卸载和崩溃提醒不带属性', () => {
        trackCustomAppUninstalled();
        trackCustomAppCrashNoticeShown();
        expect(trackEvent.mock.calls).toEqual([['应用管理卸载 App'], ['弹出自定义 App 未正常退出提醒']]);
        expect(JSON.stringify(trackEvent.mock.calls)).not.toContain('小明');
    });

    it('挑角色、授权、调模型确认逐次报，只报固定的字面量', () => {
        const usage = createCustomAppUsageTracker();
        usage.track({ type: 'launch-gate', passed: true });
        usage.track({ type: 'launch-gate', passed: false });
        usage.track({ type: 'pick', picked: true });
        usage.track({ type: 'pick', picked: false });
        usage.track({ type: 'grant', permission: 'user.profile', allowed: true });
        usage.track({ type: 'grant', permission: 'chat.read', allowed: false });
        usage.track({ type: 'grant', permission: 'memory.recall', allowed: true });
        for (const answer of ['once', 'session', 'deny', 'timeout'] as const) usage.track({ type: 'model-confirm', answer });
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 启动前要权限', { 结果: '给全了' }],
            ['自定义 App 启动前要权限', { 结果: '没给全' }],
            ['自定义 App 挑角色', { 结果: '挑了' }],
            ['自定义 App 挑角色', { 结果: '取消' }],
            ['自定义 App 授权', { 权限: '名字和人设', 结果: '允许' }],
            ['自定义 App 授权', { 权限: '最近聊天', 结果: '拒绝' }],
            ['自定义 App 授权', { 权限: '记忆', 结果: '允许' }],
            ['自定义 App 调模型确认', { 答复: '同意这一次' }],
            ['自定义 App 调模型确认', { 答复: '这次打开期间都同意' }],
            ['自定义 App 调模型确认', { 答复: '拒绝' }],
            ['自定义 App 调模型确认', { 答复: '超时' }],
        ]);
    });

    it('认不出的权限、答复、拦截原因报其他，原型链上的名字也不算', () => {
        const usage = createCustomAppUsageTracker();
        for (const bad of [SECRET, 'toString', 'constructor', '__proto__']) {
            usage.track({ type: 'grant', permission: bad as any, allowed: SECRET as any });
            usage.track({ type: 'model-confirm', answer: bad as any });
        }
        usage.track({ type: 'model-blocked', code: SECRET as any });
        usage.track({ type: 'model-blocked', code: 'constructor' as any });
        usage.track({ type: SECRET } as any);
        usage.track(null as any);
        const sent = JSON.stringify(trackEvent.mock.calls);
        expect(sent).not.toContain('小明');
        expect(sent).not.toContain('toString');
        expect(sent).not.toContain('constructor');
        expect(sent).not.toContain('function');
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 授权').every(([, data]) => data.权限 === '其他' && data.结果 === '拒绝')).toBe(true);
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 调模型确认').every(([, data]) => data.答复 === '其他')).toBe(true);
        // 认不出的拦截原因都收进「其他」，同一次运行里只报一次
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 调模型被拦')).toEqual([['自定义 App 调模型被拦', { 原因: '其他' }]]);
    });

    it('被拦下的每种原因一次运行只报一次，换一次运行重新算', () => {
        const usage = createCustomAppUsageTracker();
        for (let i = 0; i < 30; i++) usage.track({ type: 'model-blocked', code: 'limit_reached' });
        usage.track({ type: 'model-blocked', code: 'busy' });
        usage.track({ type: 'model-blocked', code: 'busy' });
        usage.track({ type: 'model-blocked', code: 'not_user_triggered' });
        usage.track({ type: 'model-blocked', code: 'denied' });
        usage.track({ type: 'model-blocked', code: 'no_api' });
        createCustomAppUsageTracker().track({ type: 'model-blocked', code: 'limit_reached' });
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 调模型被拦', { 原因: 'limit_reached' }],
            ['自定义 App 调模型被拦', { 原因: 'busy' }],
            ['自定义 App 调模型被拦', { 原因: 'not_user_triggered' }],
            ['自定义 App 调模型被拦', { 原因: 'denied' }],
            ['自定义 App 调模型被拦', { 原因: 'no_api' }],
            ['自定义 App 调模型被拦', { 原因: 'limit_reached' }],
        ]);
    });

    it('调完的请求不逐次报，关掉时报一条汇总', () => {
        const usage = createCustomAppUsageTracker();
        for (let i = 0; i < 7; i++) usage.track({ type: 'model-done', kind: 'user', ok: true });
        usage.track({ type: 'model-done', kind: 'auto', ok: true });
        expect(trackEvent).not.toHaveBeenCalled();
        usage.flush();
        expect(trackEvent.mock.calls).toEqual([['自定义 App 调模型', { 用户触发: '6-25', 自动触发: '1', 有失败: '否' }]]);
        // 报过就清零，再调 flush 不重报
        usage.flush();
        expect(trackEvent).toHaveBeenCalledTimes(1);
    });

    it('汇总只报档位和有没有失败', () => {
        const usage = createCustomAppUsageTracker();
        for (let i = 0; i < 40; i++) usage.track({ type: 'model-done', kind: 'auto', ok: i !== 3 });
        usage.track({ type: 'model-done', kind: SECRET as any, ok: SECRET as any });
        usage.flush();
        expect(trackEvent.mock.calls).toEqual([['自定义 App 调模型', { 用户触发: '0', 自动触发: '26+', 有失败: '是' }]]);
    });

    it('一次都没调过就不报汇总', () => {
        const usage = createCustomAppUsageTracker();
        usage.track({ type: 'model-confirm', answer: 'deny' });
        usage.track({ type: 'model-blocked', code: 'limit_reached' });
        trackEvent.mockClear();
        usage.flush();
        expect(trackEvent).not.toHaveBeenCalled();
    });
});
