/** 原处生成的结局统计（docs/analytics.md「原处生成」）。只上报下面写死的字面量，key 里的 id、报错原文都不上报。 */
import { trackEvent } from './analytics';
import { isOutputLimitError } from './outputLimit';
import type { RequestFailure } from './requestFailure';

/** key 冒号前那一段 → 功能。新入口要单独看就在这里登记，认不出的报「其他」。 */
const AREAS = new Map(Object.entries({
    chat: '私聊', groupchat: '群聊', collaboration: '协同', 'story-archive': '见面',
    schedule: '日程', 'home-schedule': '日程', 'schedule-theater': '小剧场', 'time-contract': '时光契约',
    checkphone: '查手机', personasim: '人格模拟', dream: '梦境', friendfeed: '哔哔', spark: 'Spark',
    character: '记忆', palace: '记忆', journal: '交换日记', handbook: '手账', gallery: '相册',
    study: '自习室', novel: '小说', song: '写歌', music: '音乐', guidebook: '攻略本', game: '跑团', lifesim: '都市人生', xhs: '自由活动',
    room: '小屋', world: '家园', vr: '彼方', sar: '彼方', theater: '彼方',
    'life-record': '生活记录', bank: '存钱罐', companion: '陪伴桌面', 'sully-help': '使用帮助',
    valentine: '特别时光', whiteday: '特别时光', like520: '特别时光',
}));

function failureReason(error: unknown): string {
    const { httpStatus, advice, name = '', message = '', cause } = (error ?? {}) as RequestFailure & { name?: string; message?: string; cause?: RequestFailure };
    if (isOutputLimitError(error) || isOutputLimitError(cause)) return '输出上限';
    const status = httpStatus ?? cause?.httpStatus;
    if (status === 401 || status === 403) return '密钥或权限';
    if (status === 402) return '余额';
    if (status === 429) return '限流';
    if (status && status >= 500) return '服务商错误';
    if (status) return '请求不被接受';
    if (name === 'TimeoutError' || /timeout/i.test(message)) return '超时';
    // 拦截器归过因、又没有状态码的，是没连上或中途断开
    if (advice || cause?.advice) return '网络';
    return '内容或其他';
}

/** retrying：上一轮失败后再次发起。autoRetried：这一轮里因服务繁忙自动重试过（utils/llmRetry.ts）。 */
export function trackGenerationOutcome(key: string, outcome: 'done' | 'failed' | 'stopped', retrying: boolean, autoRetried = false, error?: unknown): void {
    trackEvent('原处生成', {
        功能: key.startsWith('chat:schedule:') ? '日程' : AREAS.get(key.split(':', 1)[0]) ?? '其他',
        结果: outcome === 'done' ? '完成' : outcome === 'stopped' ? '停止' : '失败',
        重试: retrying ? '是' : '否',
        自动重试: !autoRetried ? '无' : outcome === 'done' ? '重试后完成' : outcome === 'stopped' ? '重试后停止' : '重试后失败',
        ...(outcome === 'failed' ? { 原因: failureReason(error) } : {}),
    });
}
