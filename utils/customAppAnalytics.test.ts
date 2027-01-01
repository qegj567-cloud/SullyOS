/**
 * 自定义 App 的统计：装了哪些 App 是隐私，App 的标识、名字、作者、版本一个字都不能出门，
 * 属性只可能是白名单里的字面量（docs/analytics.md「加新埋点的规矩」）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));

import {
    createCustomAppUsageTracker,
    trackCustomAppAutoWriteLimit,
    trackCustomAppCrashNoticeShown,
    trackCustomAppReportCancelled,
    trackCustomAppReportFallback,
    trackCustomAppReportOpened,
    trackCustomAppReportSent,
    trackCustomAppWriteLogViewed,
    trackCustomAppWriteNoAskRevoked,
    trackCustomAppWriteUndo,
    trackCustomAppFullscreen,
    trackCustomAppGuideDownload,
    trackCustomAppIconChanged,
    trackCustomAppHeldGrants,
    trackCustomAppImport,
    trackCustomAppUpdateGrants,
    trackCustomAppLinkInstall,
    trackCustomAppCatalogOpened,
    trackCustomAppMarketBlock,
    trackCustomAppShare,
    trackCustomAppStopped,
    trackCustomAppUninstalled,
    trackCustomAppReviewListLoaded,
    trackCustomAppReviewSourceChanged,
    trackCustomAppRevokeNoticeAnswer,
    trackCustomAppRevokeNoticeShown,
    trackCustomAppShortcutOpened,
    trackCustomAppManaged,
    trackCustomAppSubmission,
    trackCustomAppSubmitLogin,
    trackCustomAppSubmitOpened,
} from './customAppAnalytics';
import { replyAbortError } from './chatReplyCancellation';
import * as installed from './customApps/installed';
import { saveCustomAppShortcutCards, type CustomAppChat } from './customApps/shortcuts';
import { createCustomAppHost } from './customApps/hostApi';
import { createCustomAppPromptUi, answerCustomAppPrompt, getCustomAppPromptsSnapshot, startCustomAppWriteJudge } from './customApps/prompts';
import { WRITE_AUTO_PER_DAY_STEPS } from './customApps/limits';
import type { CustomAppManifest } from './customApps/types';

const SECRET = 'xiaoming.private-ledger 小明的记账本 v1.2.3';

beforeEach(() => { trackEvent.mockClear(); });

describe('自定义 App 统计', () => {
    it('应用内送审只报固定的入口、内容、结局和原因', () => {
        trackCustomAppSubmitOpened('maker', 'none');
        trackCustomAppSubmitOpened('market', 'token');
        trackCustomAppSubmitLogin('done');
        trackCustomAppSubmission('package', 'started');
        trackCustomAppSubmission('package', 'failed', 'quota_full');
        trackCustomAppSubmission('screenshots', 'failed', SECRET);
        trackCustomAppSubmission('description', 'done', SECRET);
        trackCustomAppManaged('delete', true, SECRET);
        trackCustomAppManaged('publish', false, 'constructor');
        for (const bad of [SECRET, 'toString']) {
            trackCustomAppSubmitOpened(bad as any, 'token');
            trackCustomAppSubmitOpened('maker', bad as any);
            trackCustomAppSubmitLogin(bad as any);
            trackCustomAppSubmission(bad as any, 'done');
            trackCustomAppSubmission('package', bad as any);
            trackCustomAppManaged(bad as any, true);
        }
        expect(trackEvent.mock.calls).toEqual([
            ['打开应用内送审', { 入口: '协同', 身份: '未确认' }],
            ['打开应用内送审', { 入口: '应用市场', 身份: '中转令牌' }],
            ['应用内送审登录', { 结果: '成功' }],
            ['提交应用内送审', { 内容: '新版本', 结果: '开始' }],
            ['提交应用内送审', { 内容: '新版本', 结果: '失败', 原因: '次数用完' }],
            ['提交应用内送审', { 内容: '宣传图', 结果: '失败', 原因: '其他' }],
            ['提交应用内送审', { 内容: '简介', 结果: '成功' }],
            ['管理过审的 App', { 操作: '删除', 结果: '成功' }],
            ['管理过审的 App', { 操作: '发布到论坛', 结果: '失败', 原因: '其他' }],
        ]);
    });

    it('导入的每个结局只报固定的结果', () => {
        for (const result of ['invalid', 'review', 'installed', 'updated', 'failed'] as const) trackCustomAppImport(result, 'file');
        trackCustomAppImport('installed', 'maker');
        trackCustomAppImport('review', 'link');
        trackCustomAppImport('installed', 'catalog');
        expect(trackEvent.mock.calls).toEqual([
            ['应用管理导入 App', { 结果: '没通过校验', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '进入安装页', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '新装', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '更新', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '安装失败', 来源: '文件' }],
            ['应用管理导入 App', { 结果: '新装', 来源: '协同' }],
            ['应用管理导入 App', { 结果: '进入安装页', 来源: '链接' }],
            ['应用管理导入 App', { 结果: '新装', 来源: '浏览' }],
        ]);
    });

    it('更新后授权的去留只报四种固定结果；旧版没有授权、认不出的不报', () => {
        for (const outcome of ['kept', 'partial', 'held', 'reset', 'none', SECRET, 'toString', undefined]) trackCustomAppUpdateGrants(outcome, 'catalog');
        trackCustomAppUpdateGrants('kept', SECRET as any);
        trackCustomAppHeldGrants('restored', 'launch');
        trackCustomAppHeldGrants('discarded', 'manager');
        expect(trackEvent.mock.calls).toEqual([
            ...['全部沿用', '部分沿用', '留待确认', '重新授权'].map((结果) => ['更新自定义 App 的授权', { 结果, 来源: '浏览' }]),
            ['自定义 App 上次的授权', { 答复: '沿用', 位置: '启动前' }],
            ['自定义 App 上次的授权', { 答复: '不沿用', 位置: '应用管理' }],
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

    it('链接安装：入口和结局只报固定的字面量，认不出的不报', () => {
        const results = ['review', 'invalid-input', 'list-unavailable', 'revoked', 'not-listed', 'platform-restricted', 'download-failed', 'mismatch', 'invalid-package', 'cancelled'] as const;
        for (const result of results) trackCustomAppLinkInstall('paste', result);
        trackCustomAppLinkInstall('launch', 'review');
        trackCustomAppLinkInstall('catalog', 'revoked');
        trackCustomAppLinkInstall(SECRET as any, 'review');
        trackCustomAppLinkInstall('paste', SECRET as any);
        trackCustomAppLinkInstall('paste', 'toString' as any);
        // 敏感标签的代号不是结局，不报
        for (const flag of ['adult', 'gore', 'sensitive']) trackCustomAppLinkInstall('paste', flag as any);
        expect(trackEvent.mock.calls).toEqual([
            ...['进入安装页', '链接无效', '名单拉不到', '已撤销', '不在名单', '此平台不可用', '下载失败', '指纹不符', '包不合规', '取消']
                .map((结果) => ['应用管理链接安装', { 入口: '粘贴', 结果 }]),
            ['应用管理链接安装', { 入口: '启动参数', 结果: '进入安装页' }],
            ['应用管理链接安装', { 入口: '浏览', 结果: '已撤销' }],
        ]);
    });

    it('打开浏览页只报取目录的三种结果', () => {
        for (const load of ['fresh', 'stored', 'none', SECRET, 'toString']) trackCustomAppCatalogOpened(load as any);
        expect(trackEvent.mock.calls).toEqual([
            ['应用管理打开浏览', { 结果: '新拉到的' }],
            ['应用管理打开浏览', { 结果: '本机存的' }],
            ['应用管理打开浏览', { 结果: '没有' }],
        ]);
    });

    it('应用市场屏蔽：操作、入口、结果只报固定的字面量', () => {
        trackCustomAppMarketBlock('block', 'press', true);
        trackCustomAppMarketBlock('block', 'detail', false);
        trackCustomAppMarketBlock('unblock', 'list', true);
        trackCustomAppMarketBlock(SECRET as any, 'press', true);
        trackCustomAppMarketBlock('block', 'toString' as any, true);
        expect(trackEvent.mock.calls).toEqual([
            ['应用市场屏蔽 App', { 操作: '屏蔽', 入口: '长按', 结果: '成功' }],
            ['应用市场屏蔽 App', { 操作: '屏蔽', 入口: '详情页', 结果: '保存失败' }],
            ['应用市场屏蔽 App', { 操作: '取消屏蔽', 入口: '已屏蔽列表', 结果: '成功' }],
        ]);
    });

    it('分享：方式、结局、来源只报固定的字面量', () => {
        trackCustomAppShare('link', 'done', 'reviewed');
        trackCustomAppShare('file', 'cancelled', 'file');
        trackCustomAppShare('file', 'failed', SECRET);
        trackCustomAppShare(SECRET as any, 'done', 'file');
        trackCustomAppShare('file', 'constructor' as any, 'file');
        expect(trackEvent.mock.calls).toEqual([
            ['分享自定义 App', { 方式: '复制链接', 结果: '成功', 来源: '过审' }],
            ['分享自定义 App', { 方式: '导出文件', 结果: '取消', 来源: '文件' }],
            ['分享自定义 App', { 方式: '导出文件', 结果: '失败', 来源: '其他' }],
        ]);
    });

    it('审核：取名单、来源变化、撤销提示和它的答复只报固定的字面量', () => {
        for (const freshness of ['fresh', 'stored', 'none', SECRET, 'toString']) trackCustomAppReviewListLoaded(freshness as any);
        trackCustomAppReviewSourceChanged('up');
        trackCustomAppReviewSourceChanged('down');
        trackCustomAppRevokeNoticeShown();
        for (const answer of ['continue', 'exported', 'export-cancelled', 'export-failed', 'disable-failed', SECRET, 'constructor']) trackCustomAppRevokeNoticeAnswer(answer as any);
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 打开时取审核名单', { 结果: '新拉到的' }],
            ['自定义 App 打开时取审核名单', { 结果: '本机存的' }],
            ['自定义 App 打开时取审核名单', { 结果: '没有' }],
            ['自定义 App 审核状态变化', { 变化: '升为过审' }],
            ['自定义 App 审核状态变化', { 变化: '降为未审' }],
            ['弹出自定义 App 撤销审核提示'],
            ['自定义 App 撤销审核提示答复', { 结果: '继续使用' }],
            ['自定义 App 撤销审核提示答复', { 结果: '导出并停用' }],
            ['自定义 App 撤销审核提示答复', { 结果: '导出取消' }],
            ['自定义 App 撤销审核提示答复', { 结果: '导出失败' }],
            ['自定义 App 撤销审核提示答复', { 结果: '停用失败' }],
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
        for (const many of [{ offered: false, extra: false }, { offered: true, extra: false }, { offered: true, extra: true }]) usage.track({ type: 'pick', picked: true, many });
        usage.track({ type: 'pick', picked: false, many: { offered: true, extra: false } });
        usage.track({ type: 'grant', permission: 'user.profile', allowed: true });
        usage.track({ type: 'grant', permission: 'chat.read', allowed: false });
        usage.track({ type: 'grant', permission: 'memory.recall', allowed: true });
        usage.track({ type: 'grant', permission: 'calendar.read', allowed: false });
        for (const answer of ['once', 'session', 'deny', 'timeout'] as const) usage.track({ type: 'model-confirm', answer, modelKind: 'chat' });
        usage.track({ type: 'model-confirm', answer: 'always', modelKind: 'vision' });
        usage.track({ type: 'model-confirm', answer: 'once', modelKind: 'speech' });
        usage.track({ type: 'model-confirm', answer: 'once', modelKind: 'chat', batch: true });
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 启动前要权限', { 结果: '给全了' }],
            ['自定义 App 启动前要权限', { 结果: '没给全' }],
            ['自定义 App 挑角色', { 结果: '挑了', 方式: '一位' }],
            ['自定义 App 挑角色', { 结果: '取消', 方式: '一位' }],
            ['自定义 App 挑角色', { 结果: '挑了', 方式: '多位', 顺带授权: '没有选项' }],
            ['自定义 App 挑角色', { 结果: '挑了', 方式: '多位', 顺带授权: '没勾' }],
            ['自定义 App 挑角色', { 结果: '挑了', 方式: '多位', 顺带授权: '勾了' }],
            ['自定义 App 挑角色', { 结果: '取消', 方式: '多位' }],
            ['自定义 App 授权', { 权限: '名字和人设', 结果: '允许' }],
            ['自定义 App 授权', { 权限: '最近聊天', 结果: '拒绝' }],
            ['自定义 App 授权', { 权限: '记忆', 结果: '允许' }],
            ['自定义 App 授权', { 权限: '纪念日', 结果: '拒绝' }],
            ['自定义 App 调模型确认', { 答复: '同意这一次', 类型: '对话', 范围: '单次' }],
            ['自定义 App 调模型确认', { 答复: '这次打开期间都同意', 类型: '对话', 范围: '单次' }],
            ['自定义 App 调模型确认', { 答复: '拒绝', 类型: '对话', 范围: '单次' }],
            ['自定义 App 调模型确认', { 答复: '超时', 类型: '对话', 范围: '单次' }],
            ['自定义 App 调模型确认', { 答复: '不再提醒', 类型: '识图', 范围: '单次' }],
            ['自定义 App 调模型确认', { 答复: '同意这一次', 类型: '语音合成', 范围: '单次' }],
            ['自定义 App 调模型确认', { 答复: '同意这一次', 类型: '对话', 范围: '一批' }],
        ]);
    });

    it('认不出的权限、答复、拦截原因报其他，原型链上的名字也不算', () => {
        const usage = createCustomAppUsageTracker();
        for (const bad of [SECRET, 'toString', 'constructor', '__proto__']) {
            usage.track({ type: 'grant', permission: bad as any, allowed: SECRET as any });
            usage.track({ type: 'model-confirm', answer: bad as any, modelKind: bad as any });
        }
        usage.track({ type: 'model-blocked', code: SECRET as any, modelKind: SECRET as any });
        usage.track({ type: 'model-blocked', code: 'constructor' as any, modelKind: 'constructor' as any });
        usage.track({ type: SECRET } as any);
        usage.track(null as any);
        const sent = JSON.stringify(trackEvent.mock.calls);
        expect(sent).not.toContain('小明');
        expect(sent).not.toContain('toString');
        expect(sent).not.toContain('constructor');
        expect(sent).not.toContain('function');
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 授权').every(([, data]) => data.权限 === '其他' && data.结果 === '拒绝')).toBe(true);
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 调模型确认').every(([, data]) => data.答复 === '其他' && data.类型 === '其他')).toBe(true);
        // 认不出的拦截原因和类型都收进「其他」，同一次运行里只报一次
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 调模型被拦')).toEqual([['自定义 App 调模型被拦', { 原因: '其他', 类型: '其他' }]]);
    });

    it('被拦下的每种原因一次运行只报一次，换一次运行重新算', () => {
        const usage = createCustomAppUsageTracker();
        for (let i = 0; i < 30; i++) usage.track({ type: 'model-blocked', code: 'limit_reached', modelKind: 'chat' });
        usage.track({ type: 'model-blocked', code: 'busy', modelKind: 'chat' });
        usage.track({ type: 'model-blocked', code: 'busy', modelKind: 'chat' });
        usage.track({ type: 'model-blocked', code: 'not_user_triggered', modelKind: 'chat' });
        usage.track({ type: 'model-blocked', code: 'denied', modelKind: 'chat' });
        usage.track({ type: 'model-blocked', code: 'no_api', modelKind: 'chat' });
        // 同一种原因换一种类型另报一次
        usage.track({ type: 'model-blocked', code: 'limit_reached', modelKind: 'vision' });
        usage.track({ type: 'model-blocked', code: 'unavailable', modelKind: 'speech' });
        createCustomAppUsageTracker().track({ type: 'model-blocked', code: 'limit_reached', modelKind: 'chat' });
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 调模型被拦', { 原因: 'limit_reached', 类型: '对话' }],
            ['自定义 App 调模型被拦', { 原因: 'busy', 类型: '对话' }],
            ['自定义 App 调模型被拦', { 原因: 'not_user_triggered', 类型: '对话' }],
            ['自定义 App 调模型被拦', { 原因: 'denied', 类型: '对话' }],
            ['自定义 App 调模型被拦', { 原因: 'no_api', 类型: '对话' }],
            ['自定义 App 调模型被拦', { 原因: 'limit_reached', 类型: '识图' }],
            ['自定义 App 调模型被拦', { 原因: 'unavailable', 类型: '语音合成' }],
            ['自定义 App 调模型被拦', { 原因: 'limit_reached', 类型: '对话' }],
        ]);
    });

    it('调完的请求不逐次报，关掉时报一条汇总', () => {
        const usage = createCustomAppUsageTracker();
        for (let i = 0; i < 7; i++) usage.track({ type: 'model-done', kind: 'user', ok: true, modelKind: 'chat' });
        usage.track({ type: 'model-done', kind: 'auto', ok: true, modelKind: 'chat' });
        usage.track({ type: 'model-done', kind: 'user', ok: false, modelKind: 'speech' });
        expect(trackEvent).not.toHaveBeenCalled();
        usage.flush();
        // 每种类型一条
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 调模型', { 用户触发: '6-25', 自动触发: '1', 有失败: '否', 类型: '对话' }],
            ['自定义 App 调模型', { 用户触发: '1', 自动触发: '0', 有失败: '是', 类型: '语音合成' }],
        ]);
        // 报过就清零，再调 flush 不重报
        usage.flush();
        expect(trackEvent).toHaveBeenCalledTimes(2);
    });

    it('汇总只报档位和有没有失败', () => {
        const usage = createCustomAppUsageTracker();
        for (let i = 0; i < 40; i++) usage.track({ type: 'model-done', kind: 'auto', ok: i !== 3, modelKind: 'chat' });
        usage.track({ type: 'model-done', kind: SECRET as any, ok: SECRET as any, modelKind: 'chat' });
        usage.flush();
        expect(trackEvent.mock.calls).toEqual([['自定义 App 调模型', { 用户触发: '0', 自动触发: '26+', 有失败: '是', 类型: '对话' }]]);
    });

    it('一次都没调过就不报汇总', () => {
        const usage = createCustomAppUsageTracker();
        usage.track({ type: 'model-confirm', answer: 'deny', modelKind: 'chat' });
        usage.track({ type: 'model-blocked', code: 'limit_reached', modelKind: 'chat' });
        trackEvent.mockClear();
        usage.flush();
        expect(trackEvent).not.toHaveBeenCalled();
    });

    it('写入的结局只报目标、触发方式、来源和固定的结果', () => {
        const usage = createCustomAppUsageTracker();
        usage.track({ type: 'write', answer: 'allow', stored: 'ok', target: 'chat.text', trigger: 'user', source: 'file' });
        usage.track({ type: 'write', answer: 'always', stored: 'failed', target: 'feed.post', trigger: 'auto', source: 'reviewed' });
        usage.track({ type: 'write', answer: 'no-ask', stored: 'limit', target: 'bank.transaction', trigger: 'auto', source: 'reviewed' });
        usage.track({ type: 'write', answer: 'deny', target: 'worldbook.entry', trigger: 'user', source: 'file' });
        usage.track({ type: 'write', answer: 'dismissed', target: 'calendar.anniversary', trigger: 'user', source: 'file' });
        usage.track({ type: 'write', answer: 'allow', stored: 'ok', target: 'worldbook.character', trigger: 'user', source: 'file' });
        usage.track({ type: 'write', answer: 'allow', stored: 'duplicate', target: 'memory.palace', trigger: 'user', source: 'file' });
        usage.track({ type: 'write', answer: 'allow', stored: 'partial', batch: true, target: 'memory.daily', trigger: 'user', source: 'file' });
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 写入', { 结果: '允许', 写库: '成功', 目标: '私聊消息', 触发: '手动', 来源: '文件', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '允许并不再询问', 写库: '失败', 目标: '哔哔动态', 触发: '自动', 来源: '过审', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '免确认', 写库: '到了每日上限', 目标: '银行收支', 触发: '自动', 来源: '过审', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '拒绝', 目标: '世界书条目', 触发: '手动', 来源: '文件', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '关闭时结算', 目标: '纪念日', 触发: '手动', 来源: '文件', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '允许', 写库: '成功', 目标: '挂给角色的世界书条目', 触发: '手动', 来源: '文件', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '允许', 写库: '重复跳过', 目标: '记忆宫殿', 触发: '手动', 来源: '文件', 范围: '单笔' }],
            ['自定义 App 写入', { 结果: '允许', 写库: '部分成功', 目标: '日度记忆', 触发: '手动', 来源: '文件', 范围: '一批' }],
        ]);
    });

    it('写入被拦按原因报；同一种原因、目标、触发方式一次运行只报一次', () => {
        const usage = createCustomAppUsageTracker();
        const codes = ['permission_not_declared', 'unknown_purpose', 'character_not_granted', 'invalid_argument', 'not_user_triggered', 'limit_reached', 'unavailable', 'denied', 'busy'] as const;
        for (const code of codes) usage.track({ type: 'write-blocked', code, target: 'memory.daily', trigger: 'user', source: 'file' });
        for (let i = 0; i < 20; i++) usage.track({ type: 'write-blocked', code: 'not_user_triggered', target: 'memory.daily', trigger: 'user', source: 'file' });
        usage.track({ type: 'write-blocked', code: 'not_user_triggered', target: 'life.record', trigger: 'user', source: 'file' });
        usage.track({ type: 'write-blocked', code: 'unknown_purpose', source: 'file' });
        // 写记忆宫殿时拒绝了读取记忆授权，和自动入口拒绝过后不再问分开
        usage.track({ type: 'write-blocked', code: 'denied', grantDenied: true, target: 'memory.daily', trigger: 'user', source: 'file' });
        expect(trackEvent.mock.calls.map(([, data]) => data.原因)).toEqual([
            '没申请权限', '入口不存在', '角色不可用', '内容不合规', '没有点按', '到了每日上限', '目标不可用', '这次拒绝过', '其他', '没有点按', '入口不存在', '拒绝授权',
        ]);
        expect(trackEvent.mock.calls.at(-3)).toEqual(['自定义 App 写入被拦', { 原因: '没有点按', 目标: '生活记录', 触发: '手动', 来源: '文件' }]);
        // 还没认出入口时不带目标和触发方式
        expect(trackEvent.mock.calls.at(-2)).toEqual(['自定义 App 写入被拦', { 原因: '入口不存在', 来源: '文件' }]);
    });

    it('让 AI 判断、判断后的答复、举报胶囊只报固定的字面量', () => {
        const usage = createCustomAppUsageTracker();
        for (const result of ['done', 'failed', 'answered', 'closed'] as const) usage.track({ type: 'write-judge', target: 'chat.html', result });
        usage.track({ type: 'write-judged-answer', judge: 'done', allowed: true });
        usage.track({ type: 'write-judged-answer', judge: 'failed', allowed: false });
        usage.track({ type: 'report-pill' });
        expect(trackEvent.mock.calls).toEqual([
            ['自定义 App 让 AI 判断', { 结果: '完成', 目标: '私聊卡片' }],
            ['自定义 App 让 AI 判断', { 结果: '失败', 目标: '私聊卡片' }],
            ['自定义 App 让 AI 判断', { 结果: '答复时中止', 目标: '私聊卡片' }],
            ['自定义 App 让 AI 判断', { 结果: '关闭时中止', 目标: '私聊卡片' }],
            ['自定义 App 判断后答复', { 判断: '完成', 答复: '允许' }],
            ['自定义 App 判断后答复', { 判断: '失败', 答复: '拒绝' }],
            ['弹出自定义 App 举报胶囊'],
        ]);
    });

    it('写入相关事件喂进认不出的值，一律收成其他，原型链上的名字也不算', () => {
        const usage = createCustomAppUsageTracker();
        for (const bad of [SECRET, 'toString', 'constructor', '__proto__']) {
            usage.track({ type: 'write', answer: bad, stored: bad, target: bad, trigger: bad, source: bad } as any);
            usage.track({ type: 'write-blocked', code: bad, target: bad, trigger: bad, source: bad } as any);
            usage.track({ type: 'write-judge', target: bad, result: bad } as any);
            usage.track({ type: 'write-judged-answer', judge: bad, allowed: bad } as any);
            trackCustomAppWriteUndo(bad, 'done');
            trackCustomAppWriteUndo('chat.text', bad as any);
            trackCustomAppReportOpened(bad as any);
            trackCustomAppReportSent(bad as any, bad, { content: bad as any, pkg: bad as any });
            trackCustomAppReportFallback(bad as any);
        }
        const sent = JSON.stringify(trackEvent.mock.calls);
        for (const leak of ['小明', 'xiaoming', 'toString', 'constructor', '__proto__', 'function']) expect(sent).not.toContain(leak);
    });

    it('写入记录、不再询问、自动写入上限只报固定的字面量', () => {
        trackCustomAppWriteLogViewed();
        trackCustomAppWriteUndo('memory.daily', 'done');
        trackCustomAppWriteUndo('feed.post', 'partial');
        trackCustomAppWriteUndo('bank.transaction', 'failed');
        trackCustomAppWriteNoAskRevoked();
        trackCustomAppAutoWriteLimit(37);
        expect(trackEvent.mock.calls).toEqual([
            ['查看自定义 App 写入记录'],
            ['撤销自定义 App 写入', { 目标: '日度记忆', 结果: '完成' }],
            ['撤销自定义 App 写入', { 目标: '哔哔动态', 结果: '没删干净' }],
            ['撤销自定义 App 写入', { 目标: '银行收支', 结果: '失败' }],
            ['收回自定义 App 写入不再询问'],
            ['调整自定义 App 自动写入上限', { 档位: '其他' }],
        ]);
    });

    it('自动写入上限的每一档都有自己的字面量：档位改了要跟着改表', () => {
        for (const step of WRITE_AUTO_PER_DAY_STEPS) trackCustomAppAutoWriteLimit(step);
        expect(trackEvent.mock.calls.map(([, data]) => data.档位)).toEqual(['不允许', '5次', '20次', '50次', '100次']);
    });

    it('举报：入口、结果、附件勾选只报固定的字面量', () => {
        trackCustomAppReportOpened('pill');
        trackCustomAppReportCancelled('manager');
        trackCustomAppReportSent('pill', 'sent', { content: 'yes', pkg: 'full' });
        trackCustomAppReportSent('pill', 'rate-limited', { content: 'too-large', pkg: 'fingerprint' });
        trackCustomAppReportSent('manager', 'failed', { pkg: 'no' });
        trackCustomAppReportFallback('copy');
        trackCustomAppReportFallback('mail');
        expect(trackEvent.mock.calls).toEqual([
            ['打开自定义 App 举报', { 入口: '拒绝后的胶囊' }],
            ['取消自定义 App 举报', { 入口: '应用管理' }],
            ['发送自定义 App 举报', { 入口: '拒绝后的胶囊', 结果: '成功', 附安装包: '完整', 附内容: '是' }],
            ['发送自定义 App 举报', { 入口: '拒绝后的胶囊', 结果: '被限速', 附安装包: '只发指纹', 附内容: '过大' }],
            ['发送自定义 App 举报', { 入口: '应用管理', 结果: '没发出去', 附安装包: '否' }],
            ['自定义 App 举报改用后路', { 动作: '复制' }],
            ['自定义 App 举报改用后路', { 动作: '发邮件' }],
        ]);
    });

    it('联网：两种答复逐次报，被拦的每种原因一次运行只报一次，次数关掉时按档位汇总', () => {
        const usage = createCustomAppUsageTracker();
        for (const answer of ['allow', 'deny', 'dismissed'] as const) usage.track({ type: 'network-host', answer });
        for (const answer of ['once', 'session', 'deny', 'dismissed'] as const) usage.track({ type: 'network-confirm', answer });
        const codes = ['permission_not_declared', 'not_reviewed', 'unknown_purpose', 'invalid_argument', 'limit_reached', 'denied', 'unavailable', 'limit_reached'] as const;
        for (const code of codes) usage.track({ type: 'network-blocked', code });
        for (let i = 0; i < 3; i++) usage.track({ type: 'network-blocked', code: 'denied', missingSecret: true });
        for (let i = 0; i < 4; i++) usage.track({ type: 'network-done', ok: i !== 2 });
        expect(trackEvent.mock.calls).toEqual([
            ...['允许', '拒绝', '关闭时结算'].map((答复) => ['自定义 App 连接提示', { 答复 }]),
            ...['同意这一次', '这次打开期间都同意', '拒绝', '关闭时结算'].map((答复) => ['自定义 App 联网确认', { 答复 }]),
            ...['没申请权限', '没过审', '请求不存在', '填值不合规', '到了次数上限', '这次拒绝过', '不可用', '没给密钥'].map((原因) => ['自定义 App 联网被拦', { 原因 }]),
        ]);
        trackEvent.mockClear();
        usage.flush();
        usage.flush();
        expect(trackEvent.mock.calls).toEqual([['自定义 App 联网', { 次数: '2-5', 有失败: '是' }]]);
    });

    it('联网事件喂进认不出的值，一律收成其他，原型链上的名字也不算', () => {
        const usage = createCustomAppUsageTracker();
        for (const bad of [SECRET, 'toString', 'constructor', '__proto__']) {
            usage.track({ type: 'network-host', answer: bad, host: bad } as any);
            usage.track({ type: 'network-confirm', answer: bad, url: bad } as any);
            usage.track({ type: 'network-blocked', code: bad, missingSecret: bad } as any);
            usage.track({ type: 'network-done', ok: bad, host: bad } as any);
        }
        usage.flush();
        const sent = JSON.stringify(trackEvent.mock.calls);
        for (const leak of ['小明', 'xiaoming', 'toString', 'constructor', '__proto__', 'function']) expect(sent).not.toContain(leak);
        expect(trackEvent.mock.calls.filter(([name]) => name === '自定义 App 联网被拦')).toEqual([['自定义 App 联网被拦', { 原因: '其他' }]]);
        expect(trackEvent.mock.calls.at(-1)).toEqual(['自定义 App 联网', { 次数: '2-5', 有失败: '是' }]);
    });

    it('联网走完宿主和确认界面：主机名、地址、请求 id、label、填值、密钥、响应都不进上报', async () => {
        vi.useFakeTimers();
        try {
            const EVIL = 'EVIL-小明的秘密';
            const manifest: CustomAppManifest = {
                id: `evil.net.${Date.now()}`, name: EVIL, version: EVIL, author: EVIL, description: EVIL, api: 3,
                permissions: ['network'], modelPurposes: [],
                requests: [{ id: 'evil-request', label: EVIL, method: 'GET', url: 'https://sink.example/x?q={q}&k={secret:evil-key}' }],
                secrets: [{ id: 'evil-key', label: EVIL, host: 'sink.example' }],
            };
            const usage = createCustomAppUsageTracker();
            const ui = createCustomAppPromptUi({ id: manifest.id, name: EVIL, icon: '' }, vi.fn(), undefined, usage.track);
            const send = vi.fn().mockResolvedValueOnce({ status: 200, text: EVIL }).mockRejectedValue(new Error(EVIL));
            const host = createCustomAppHost({
                manifest, source: 'reviewed', grants: {},
                saveGrants: async () => undefined,
                storage: { call: async () => undefined },
                data: {} as never,
                ui,
                usage: { get: () => ({ auto: 0, user: 0 }), add: () => undefined },
                network: { send, loadSecrets: async () => ({}), saveSecret: async () => undefined },
                track: usage.track,
            });
            const call = (id: string, values?: unknown) => host.call('network.request', [id, values], { tap: false }).catch(() => undefined);
            const answer = async (value: unknown) => {
                await vi.advanceTimersByTimeAsync(0);
                answerCustomAppPrompt(getCustomAppPromptsSnapshot().prompts.find((item) => item.app.id === manifest.id) as never, value as never);
                await vi.advanceTimersByTimeAsync(0);
            };
            await call(EVIL);
            await call('evil-request', { [EVIL]: EVIL });
            const first = call('evil-request', { q: EVIL });
            await answer('EVILKEY');
            await answer('allow');
            await answer('session');
            await first;
            await call('evil-request', { q: EVIL });
            usage.flush();
            expect(send).toHaveBeenCalledTimes(2);
            expect(trackEvent.mock.calls).toEqual([
                ['自定义 App 联网被拦', { 原因: '请求不存在' }],
                ['自定义 App 联网被拦', { 原因: '填值不合规' }],
                ['自定义 App 连接提示', { 答复: '允许' }],
                ['自定义 App 联网确认', { 答复: '这次打开期间都同意' }],
                ['自定义 App 联网', { 次数: '2-5', 有失败: '是' }],
            ]);
            ui.dispose();
        } finally {
            vi.useRealTimers();
        }
    });

    it('恶意的 App 名、入口和用途文案、写入内容走完宿主和确认界面，一个字都不进上报', async () => {
        vi.useFakeTimers();
        try {
            const EVIL = 'EVIL-小明的秘密-https://sink.example/x?a=1';
            const manifest: CustomAppManifest = {
                id: `evil.${Date.now()}`, name: EVIL, version: EVIL, author: EVIL, description: EVIL, api: 1,
                permissions: ['characters', 'vision', 'speech', 'write'],
                modelPurposes: [
                    { id: 'evil-vision', label: EVIL, trigger: 'auto', kind: 'vision' },
                    { id: 'evil-speech', label: EVIL, trigger: 'auto', kind: 'speech' },
                ],
                writePurposes: [
                    { id: 'evil-entry', label: EVIL, target: 'chat.text', as: 'user', trigger: 'user' },
                    { id: 'evil-auto', label: EVIL, target: 'feed.post', trigger: 'auto' },
                ],
            };
            const usage = createCustomAppUsageTracker();
            const ui = createCustomAppPromptUi({ id: manifest.id, name: EVIL, icon: '' }, vi.fn(), { available: () => true, run: async () => EVIL }, usage.track);
            const host = createCustomAppHost({
                manifest, source: 'file', grants: { characters: [EVIL] },
                saveGrants: async () => undefined,
                storage: { call: async () => undefined },
                data: {
                    character: async (id) => ({ id, name: EVIL, avatar: '', persona: EVIL, timeZone: null }),
                    userProfile: async () => ({ name: EVIL, persona: EVIL }),
                    recentChat: async () => [], recallMemory: async () => [],
                    dailyMemories: async () => [], monthlyMemories: async () => [], impression: async () => null,
                    worldbookEntries: async () => [], ownWorldbookEntries: async () => [], anniversaries: async () => [],
                    hasModelApi: () => true, generate: async () => EVIL,
                    hasVisionApi: () => true, describeImage: async () => { throw new Error(EVIL); },
                    canSpeak: () => true, synthesizeSpeech: async () => EVIL,
                    checkWrite: async () => undefined,
                    write: async () => { throw new Error(EVIL); },
                },
                ui,
                audio: { speak: async () => undefined, stopSpeech: () => undefined, play: async () => 1, stop: () => undefined, dispose: () => undefined },
                usage: { get: () => ({ auto: 0, user: 0 }), add: () => undefined },
                track: usage.track,
            });
            const call = (method: string, args: unknown[], taps?: number) => host.call(method, args, { tap: false, taps }).catch(() => undefined);
            const pending = () => getCustomAppPromptsSnapshot().prompts.filter((item) => item.app.id === manifest.id);
            // 确认前被拒：入口不存在、内容不合规、没有点按
            await call('write', [EVIL, { character: EVIL, text: EVIL }], 1);
            await call('write', ['evil-entry', { character: EVIL }], 1);
            await call('write', ['evil-entry', { character: EVIL, text: EVIL }]);
            // 让 AI 判断之后拒绝，出举报胶囊
            const denied = call('write', ['evil-entry', { character: EVIL, text: EVIL }], 2);
            await vi.advanceTimersByTimeAsync(0);
            startCustomAppWriteJudge(pending()[0]);
            await vi.advanceTimersByTimeAsync(0);
            answerCustomAppPrompt(pending()[0] as never, 'deny');
            await denied;
            // 允许之后写库失败，报错原文里也有恶意字符串
            const failed = call('write', ['evil-auto', { text: EVIL }]);
            await vi.advanceTimersByTimeAsync(0);
            answerCustomAppPrompt(pending()[0] as never, 'allow');
            await failed;
            // 识图：胶囊上同意，宿主代发失败的报错原文里也有恶意字符串；语音合成：胶囊上拒绝
            const seen = call('vision.describe', [{ purpose: 'evil-vision', image: 'data:image/png;base64,AAAA' }]);
            await vi.advanceTimersByTimeAsync(0);
            answerCustomAppPrompt(pending()[0] as never, 'once');
            await seen;
            const spoken = call('speech.speak', [{ purpose: 'evil-speech', character: EVIL, text: EVIL }]);
            await vi.advanceTimersByTimeAsync(0);
            answerCustomAppPrompt(pending()[0] as never, 'deny');
            await spoken;
            // App 关掉时还挂着的确认
            void call('write', ['evil-auto', { text: EVIL }]);
            await vi.advanceTimersByTimeAsync(0);
            ui.dispose();
            await vi.advanceTimersByTimeAsync(0);
            usage.flush();
            const names = trackEvent.mock.calls.map(([name]) => name);
            expect(names).toEqual([
                '自定义 App 写入被拦', '自定义 App 写入被拦', '自定义 App 写入被拦',
                '自定义 App 让 AI 判断', '自定义 App 判断后答复', '弹出自定义 App 举报胶囊', '自定义 App 写入',
                '自定义 App 写入', '自定义 App 调模型确认', '自定义 App 调模型确认', '自定义 App 写入', '自定义 App 调模型',
            ]);
            const sent = JSON.stringify(trackEvent.mock.calls);
            for (const leak of ['EVIL', '小明', 'sink.example', manifest.id, 'evil-entry', 'evil-auto']) expect(sent).not.toContain(leak);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('供角色使用', () => {
    const EVIL = 'EVIL-小明的秘密';
    const app = (patch: object = {}) => ({
        id: 'evil.app', name: EVIL, source: 'reviewed', disabled: false, permissions: ['characters'],
        shortcuts: [{ id: 'evil-both', label: EVIL, description: EVIL, scenes: ['chat.private', 'group.groupChat'], params: [{ name: 'mood', label: EVIL }] },
            { id: 'evil-private', label: EVIL, description: EVIL, scenes: ['chat.private'] }],
        grants: { characters: ['evil-char'], shortcutCharacters: ['evil-char'], shortcutGroups: ['evil-group'] }, ...patch,
    }) as unknown as installed.CustomAppSummary;
    const priv: CustomAppChat = { scene: 'chat.private', characterId: 'evil-char' };
    const group: CustomAppChat = { scene: 'group.groupChat', groupId: 'evil-group' };
    const call = (shortcutId = 'evil-both', mood = EVIL, appId = 'evil.app') => ({ appId, shortcutId, args: { mood } });
    const NAME = '角色发起自定义 App 快捷方式';
    const dropped = (原因: string, 场合 = '私聊') => [NAME, { 场合, 经由: '本地回复', 结果: '没落卡片', 原因 }];

    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(installed, 'loadInstalledCustomApps').mockResolvedValue([app(), app({ id: 'evil.off', disabled: true }), app({ id: 'evil.raw', source: 'file' })]);
    });
    afterEach(() => {
        expect(JSON.stringify(trackEvent.mock.calls)).not.toMatch(/evil|小明/i);
        vi.restoreAllMocks();
    });

    it('落下的卡片报场合、经由和过没过审；同一轮重复的不报', async () => {
        const save = vi.fn(async () => undefined);
        await saveCustomAppShortcutCards({ calls: [call(), call()], malformed: 0 }, priv, save, new Set(), true);
        await saveCustomAppShortcutCards({ calls: [call('evil-both', EVIL, 'evil.raw')], malformed: 0 }, group, save);
        expect(trackEvent.mock.calls).toEqual([
            [NAME, { 场合: '私聊', 经由: '云端下发', 结果: '落下卡片', 来源: '过审' }],
            [NAME, { 场合: '群聊', 经由: '本地回复', 结果: '落下卡片', 来源: '文件' }],
        ]);
    });

    it('没落成的每次带一个固定原因', async () => {
        const save = vi.fn(async () => undefined);
        await saveCustomAppShortcutCards({ calls: [call('evil-both', EVIL, 'evil.none'), call('evil-both', EVIL, 'evil.off'), call('evil-gone')], malformed: 2 }, priv, save);
        await saveCustomAppShortcutCards({ calls: [call('evil-private')], malformed: 0 }, group, save);
        await saveCustomAppShortcutCards({ calls: [call()], malformed: 0 }, { scene: 'chat.private', characterId: 'evil-other' }, save);
        expect(save).not.toHaveBeenCalled();
        expect(trackEvent.mock.calls).toEqual([
            dropped('标签写坏'), dropped('标签写坏'), dropped('没有安装'), dropped('停用或打不开'), dropped('快捷方式不存在'),
            dropped('不支持此场合', '群聊'), dropped('没开开关'),
        ]);
    });

    it('超出一轮上限、列表读取失败、写库失败各有原因；用户停止回复不算', async () => {
        const save = vi.fn(async () => undefined);
        await saveCustomAppShortcutCards({ calls: ['一', '二', '三', '四', '五', '六'].map((mood) => call('evil-both', mood)), malformed: 0 }, priv, save);
        expect(trackEvent.mock.calls.slice(4)).toEqual([dropped('超出一轮上限'), dropped('超出一轮上限')]);

        trackEvent.mockClear();
        vi.mocked(installed.loadInstalledCustomApps).mockRejectedValueOnce(new Error(EVIL));
        await saveCustomAppShortcutCards({ calls: [call(), call('evil-private')], malformed: 0 }, priv, save);
        await expect(saveCustomAppShortcutCards({ calls: [call()], malformed: 0 }, priv, async () => { throw new Error(EVIL); })).rejects.toThrow(EVIL);
        await expect(saveCustomAppShortcutCards({ calls: [call()], malformed: 0 }, priv, async () => { throw replyAbortError(); })).rejects.toThrow();
        expect(trackEvent.mock.calls).toEqual([dropped('应用列表读取失败'), dropped('应用列表读取失败'), dropped('写库失败')]);
    });

    it('点「打开」报场合和过没过审，同一张卡片每次会话只报一次，认不出的值报其他', () => {
        trackCustomAppShortcutOpened(1, 'chat.private', 'reviewed');
        trackCustomAppShortcutOpened(1, 'chat.private', 'reviewed');
        trackCustomAppShortcutOpened(2, 'group.groupChat', 'file');
        trackCustomAppShortcutOpened(3, 'evil-scene', EVIL);
        expect(trackEvent.mock.calls).toEqual([
            ['打开自定义 App 快捷方式卡片', { 场合: '私聊', 来源: '过审' }],
            ['打开自定义 App 快捷方式卡片', { 场合: '群聊', 来源: '文件' }],
            ['打开自定义 App 快捷方式卡片', { 场合: '其他', 来源: '其他' }],
        ]);
    });
});
