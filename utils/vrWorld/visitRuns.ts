/** 用户手动发起的彼方活动：状态 key、重试用的原请求，以及没成功时给用户看的原因。自动活动不经过这里。 */
import type { VRSARActivity } from '../../types';
import { VRScheduler } from './scheduler';

export interface VisitRequest { charId: string; room?: string; letterId?: string; sarActivity?: VRSARActivity }

/** 指定回信按信记状态，失败写在那封信下面；其余按角色。 */
export const vrVisitKey = ({ charId, letterId }: Pick<VisitRequest, 'charId' | 'letterId'>): string =>
    letterId ? `vr:letter:${letterId}` : `vr:visit:${charId}`;

const requests = new Map<string, VisitRequest>();

export function requestVisit(request: VisitRequest): void {
    requests.set(vrVisitKey(request), request);
    VRScheduler.triggerNow(request.charId, request.room, request.letterId, request.sarActivity);
}

/** 用上一次的房间、活动和角色再来一次。 */
export function retryVisit(key: string): void {
    const request = requests.get(key);
    if (request) requestVisit(request);
}

const REASONS: Record<string, string> = {
    busy: '角色正在进行另一项活动。请稍后再试。',
    'no-api': '尚未配置可用的 API。请在彼方「API」或设置中配置后重试。',
    'not-enabled': '角色未接入彼方。请先在「角色接入」中开启。',
    'no-content': '没有可进行的活动。请换一个去处。',
    'no-readable-novel': '当前阅读范围内没有书。请先上传书籍或调整阅读偏好。',
    'no-module': '模块商店暂时没有合适的模块。',
    empty: '模型没有返回可用的内容。请重试。',
    truncated: '模型回复被长度上限截断。请调高 API 的输出上限后重试。',
    'fishing-format': '回复缺少有效的鱼获去向或反应。请重试。',
    'market-format': '回复未给出完整的布告板动作。请重试。',
    'letter-changed': '来信已有回信或已删除，这次的内容未保存。',
    gone: '角色已删除，这次活动未保存。',
};

/** 换成交给生成状态显示的错误：请求失败带原错误（内含原因说明），其余给中文说明。 */
export function visitError({ reason = '', detail, error }: { reason?: string; detail?: string; error?: unknown }): unknown {
    if (error) return error;
    if (detail) return new Error(detail);
    return new Error(REASONS[reason] || (/^[\u4e00-\u9fff]/.test(reason) ? reason : '这次活动未完成。请重试。'));
}
