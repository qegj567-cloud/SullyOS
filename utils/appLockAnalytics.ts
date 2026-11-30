/**
 * 应用内锁的使用统计（docs/analytics.md「应用锁」）。
 * 属性全部按白名单重新写成字面量：目标名、角色名、留言、分钟数都来自模型输出或用户数据，一个字都不进上报。
 */
import { bucketFewCount, trackEvent } from './analytics';
import type { AppLockExecResult } from './appLock';
import type { AppLockDirective } from './appLockParse';

const SKIP_REASON: Record<string, string> = {
    disabled: '角色没开',
    'unknown-target': '目标对不上',
    'not-lockable': '不在名单里',
    expired: '送到时已过期',
    'not-locked': '本来没锁',
};

const kindLabel = (kind: unknown): string => (kind === 'app' ? 'App' : kind === 'chat' ? '联系人窗口' : '全部');

const durationBucket = (minutes: number): string => {
    if (minutes <= 30) return '30分钟内';
    if (minutes <= 60) return '30分钟-1小时';
    if (minutes <= 180) return '1-3小时';
    if (minutes <= 480) return '3-8小时';
    return '8小时以上';
};

/**
 * 每一轮里每条锁指令的结局各报一次；写坏、没认出参数的标签也各报一次，它们是静默丢掉的。
 * 判为重复的不报：那是同一把锁被重放或照抄，用户和角色都感知不到，报了会把一把锁数成两次。
 */
export function trackAppLockResults({ directives, results, fromCloud, malformedCount }: {
    directives: AppLockDirective[];
    results: AppLockExecResult[];
    fromCloud: boolean;
    malformedCount: number;
}): void {
    const 来源 = fromCloud ? '云端下发' : '本地回复';
    results.forEach((result, i) => {
        const directive = directives[i];
        if (!directive || (result.status === 'skipped' && result.reason === 'duplicate')) return;
        const data: Record<string, string> = {
            操作: directive.op === 'lock' ? '上锁' : '解锁',
            类型: kindLabel(directive.kind),
            来源,
            结果: result.status === 'applied' ? '已生效' : '没执行',
        };
        if (result.status === 'skipped') data.原因 = Object.prototype.hasOwnProperty.call(SKIP_REASON, result.reason) ? SKIP_REASON[result.reason] : '其他';
        if (directive.op === 'lock') data.时长 = durationBucket(directive.minutes);
        trackEvent('角色执行应用锁', data);
    });
    for (let i = 0; i < malformedCount; i++) trackEvent('角色执行应用锁', { 来源, 结果: '没执行', 原因: '标签写坏' });
}

export function trackAppLockScreenShown(kind: unknown): void {
    trackEvent('撞上应用锁遮罩页', { 类型: kindLabel(kind) });
}

export function trackAppLockVisitLocker(kind: unknown): void {
    trackEvent('在应用锁遮罩页点去找TA', { 类型: kindLabel(kind) });
}

/** 一键解除在确认之后才报（docs/destructive-confirmations.md）。锁数只报档位。 */
export function trackAppLockReleaseAll(lockCount: number, notesSaved: boolean): void {
    trackEvent('一键解除应用锁', { 锁数: bucketFewCount(lockCount), 结果: notesSaved ? '完成' : '记录没写进去' });
}
