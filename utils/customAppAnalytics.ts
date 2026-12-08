/**
 * 自定义 App 的使用统计（docs/analytics.md「自定义 App」）。
 * 装了哪些 App 是用户的隐私：属性只按白名单重新写成字面量，App 的标识、名字、作者、版本、代码和报错原文一个字都不进上报。
 */
import { trackEvent } from './analytics';
import type { CustomAppHostEvent } from './customApps/hostApi';

const IMPORT_RESULT = {
    invalid: '没通过校验',
    review: '进入安装页',
    installed: '新装',
    updated: '更新',
    failed: '安装失败',
} as const;

/** 包是从哪来的：选的文件，还是协同工作里让模型做的。 */
const IMPORT_ORIGIN = {
    file: '文件',
    maker: '协同',
} as const;
export type CustomAppImportOrigin = keyof typeof IMPORT_ORIGIN;

// 值和代码里的停止原因同名；仍按表重新取字面量，不把收到的字符串原样带出去。
const STOP_REASON: Record<string, string> = {
    'node-limit': 'node-limit',
    'message-rate': 'message-rate',
    'worker-error': 'worker-error',
    unresponsive: 'unresponsive',
};

/**
 * 从应用管理导入一个包，每走到一个结局报一次。进入安装页之后没有下文的，就是在安装页点了取消或返回，
 * 所以「进入安装页」减去「新装 + 更新 + 安装失败」就是取消的次数，不另记。
 * 带上来源，才分得出协同工作做出来的 App 最后装上了多少。
 */
export function trackCustomAppImport(result: keyof typeof IMPORT_RESULT, origin: CustomAppImportOrigin): void {
    const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
    if (!has(IMPORT_RESULT, result) || !has(IMPORT_ORIGIN, origin)) return;
    trackEvent('应用管理导入 App', { 结果: IMPORT_RESULT[result], 来源: IMPORT_ORIGIN[origin] });
}

/** 卸载在确认之后、真删掉之后才报（docs/destructive-confirmations.md）。 */
export function trackCustomAppUninstalled(): void {
    trackEvent('应用管理卸载 App');
}

const GUIDE_RESULT = { saved: '已保存', cancelled: '取消', failed: '失败' } as const;

/** 在应用管理里下载开发文档，每次点按报一个结局。 */
export function trackCustomAppGuideDownload(result: keyof typeof GUIDE_RESULT): void {
    if (!Object.prototype.hasOwnProperty.call(GUIDE_RESULT, result)) return;
    trackEvent('应用管理下载开发文档', { 结果: GUIDE_RESULT[result] });
}

/** 在详情页给 App 换了图标，或恢复成包里的；写库成功之后才报。 */
export function trackCustomAppIconChanged(reset: boolean): void {
    trackEvent('应用管理换 App 图标', { 动作: reset ? '恢复原图标' : '换图标' });
}

/** App 运行中被宿主自动停掉。分母是「打开自定义 App」。 */
export function trackCustomAppStopped(reason: unknown): void {
    const known = typeof reason === 'string' && Object.prototype.hasOwnProperty.call(STOP_REASON, reason);
    trackEvent('自定义 App 被停止', { 原因: known ? STOP_REASON[reason as string] : '其他' });
}

/** 用户在运行页菜单里进入或退出全屏。 */
export function trackCustomAppFullscreen(on: boolean): void {
    trackEvent('自定义 App 切换全屏', { 动作: on === true ? '进入' : '退出' });
}

export function trackCustomAppCrashNoticeShown(): void {
    trackEvent('弹出自定义 App 未正常退出提醒');
}

// ---- 开放接口（docs/custom-apps.md「开放接口」「调模型」）----

// 文案和界面上的说法一致（应用管理的授权列表、授权弹窗）。
const GRANT_PERMISSION: Record<string, string> = {
    'user.profile': '名字和人设',
    'chat.read': '最近聊天',
    'memory.recall': '记忆',
};

const MODEL_ANSWER: Record<string, string> = {
    once: '同意这一次',
    session: '这次打开期间都同意',
    deny: '拒绝',
    timeout: '超时',
};

// 请求没发出去就被拦下的几种；值和宿主回给 App 的短码同名，仍按表重新取字面量。
const MODEL_BLOCKED: Record<string, string> = {
    limit_reached: 'limit_reached',
    not_user_triggered: 'not_user_triggered',
    busy: 'busy',
    denied: 'denied',
    no_api: 'no_api',
};

const lookup = (table: Record<string, string>, value: unknown, fallback: string) =>
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(table, value) ? table[value] : fallback;

/** 一次运行里调了几次模型。自动触发默认每天 25 次，所以 25 单独切一档。 */
function bucketRunCalls(count: number): string {
    if (count <= 0) return '0';
    if (count === 1) return '1';
    if (count <= 5) return '2-5';
    if (count <= 25) return '6-25';
    return '26+';
}

/**
 * 一次运行的统计：运行页给每次运行造一个，track 交给宿主接口，App 关掉时调 flush。
 * 挑角色、授权、调模型确认是用户亲手点的，逐次报；被拦下的每种原因一次运行只报一次（App 可能在循环里反复撞上限）；
 * 调完的请求一天能有几百次，逐次报会攒出时间线，只在 flush 时报一条本次运行的汇总，一次都没调过就不报。
 */
export function createCustomAppUsageTracker(): { track(event: CustomAppHostEvent): void; flush(): void } {
    const reportedBlocks = new Set<string>();
    let userCalls = 0;
    let autoCalls = 0;
    let failed = false;
    return {
        track(event) {
            switch (event?.type) {
                case 'pick':
                    trackEvent('自定义 App 挑角色', { 结果: event.picked === true ? '挑了' : '取消' });
                    return;
                case 'launch-gate':
                    trackEvent('自定义 App 启动前要权限', { 结果: event.passed === true ? '给全了' : '没给全' });
                    return;
                case 'grant':
                    trackEvent('自定义 App 授权', {
                        权限: lookup(GRANT_PERMISSION, event.permission, '其他'),
                        结果: event.allowed === true ? '允许' : '拒绝',
                    });
                    return;
                case 'model-confirm':
                    trackEvent('自定义 App 调模型确认', { 答复: lookup(MODEL_ANSWER, event.answer, '其他') });
                    return;
                case 'model-blocked': {
                    const reason = lookup(MODEL_BLOCKED, event.code, '其他');
                    if (reportedBlocks.has(reason)) return;
                    reportedBlocks.add(reason);
                    trackEvent('自定义 App 调模型被拦', { 原因: reason });
                    return;
                }
                case 'model-done':
                    if (event.kind === 'user') userCalls += 1;
                    else autoCalls += 1;
                    if (event.ok !== true) failed = true;
                    return;
                default:
            }
        },
        flush() {
            if (userCalls + autoCalls === 0) return;
            trackEvent('自定义 App 调模型', {
                用户触发: bucketRunCalls(userCalls),
                自动触发: bucketRunCalls(autoCalls),
                有失败: failed ? '是' : '否',
            });
            // 报过就清零，重复调 flush 不会把同一批再报一遍。
            userCalls = 0;
            autoCalls = 0;
            failed = false;
        },
    };
}
