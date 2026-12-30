/**
 * 主动来电与见面邀请的使用统计（docs/analytics.md「主动来电与见面邀请」）。
 * 属性全部是这里写死的字面量：角色名、地点、理由来自模型输出，一个字都不进上报。
 */
import { trackEvent } from './analytics';

const SAVE_RESULT = {
    saved: { 结果: '已发出' },
    'not-allowed': { 结果: '没执行', 原因: '不允许发起' },
    malformed: { 结果: '没执行', 原因: '标签写坏' },
} as const;

export function trackCharInviteSaved(kind: 'call' | 'meet', fromCloud: boolean, result: keyof typeof SAVE_RESULT): void {
    trackEvent('角色发起邀约', { 类型: kind === 'call' ? '来电' : '见面', 来源: fromCloud ? '云端下发' : '本地回复', ...SAVE_RESULT[result] });
}

const CALL_OUTCOME = {
    accepted: { 结局: '接听' },
    declined: { 结局: '拒接' },
    timeout: { 结局: '响铃未接' },
    late: { 结局: '没响铃', 原因: '送达太晚' },
    hidden: { 结局: '没响铃', 原因: '应用不在前台' },
    busy: { 结局: '没响铃', 原因: '通话或见面中' },
    locked: { 结局: '没响铃', 原因: '锁屏或应用锁' },
    unavailable: { 结局: '没响铃', 原因: '页面加载失败' },
} as const;
export type IncomingCallOutcome = keyof typeof CALL_OUTCOME;

/** 每通来电报一次结局；它们都会在聊天里留下「未接来电」，只有这里看得出是没人接还是根本没响。 */
export function trackIncomingCallOutcome(outcome: IncomingCallOutcome): void {
    trackEvent('角色来电结局', { ...CALL_OUTCOME[outcome] });
}

export function trackCallReturned(): void { trackEvent('回拨角色来电'); }

export function trackMeetInviteAnswer(answer: 'accepted' | 'declined'): void {
    trackEvent('回应见面邀请', { 回应: answer === 'accepted' ? '赴约' : '婉拒' });
}

export function trackInviteSwitch(kind: 'callDefault' | 'call' | 'meet', state: 'on' | 'off' | 'follow'): void {
    const name = { callDefault: '默认主动来电', call: '角色主动来电', meet: '角色邀请见面' }[kind];
    trackEvent('切换角色邀约开关', { 开关: name, state });
}
