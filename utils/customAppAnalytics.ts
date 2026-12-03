/**
 * 自定义 App 的使用统计（docs/analytics.md「自定义 App」）。
 * 装了哪些 App 是用户的隐私：属性只按白名单重新写成字面量，App 的标识、名字、作者、版本、代码和报错原文一个字都不进上报。
 */
import { trackEvent } from './analytics';

const IMPORT_RESULT = {
    invalid: '没通过校验',
    review: '进入安装页',
    installed: '新装',
    updated: '更新',
    failed: '安装失败',
} as const;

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
 */
export function trackCustomAppImport(result: keyof typeof IMPORT_RESULT): void {
    if (!Object.prototype.hasOwnProperty.call(IMPORT_RESULT, result)) return;
    trackEvent('应用管理导入 App', { 结果: IMPORT_RESULT[result] });
}

/** 卸载在确认之后、真删掉之后才报（docs/destructive-confirmations.md）。 */
export function trackCustomAppUninstalled(): void {
    trackEvent('应用管理卸载 App');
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

export function trackCustomAppCrashNoticeShown(): void {
    trackEvent('弹出自定义 App 未正常退出提醒');
}
