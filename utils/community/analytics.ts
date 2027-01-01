/**
 * 问题反馈的使用统计（docs/analytics.md）。标题、正文、搜索词、帖子编号、昵称一个字都不进上报；
 * 属性按表重新取字面量，后端给的代号不原样带出去。
 */
import { trackEvent } from '../analytics';
import { communityErrorCode } from './account';

const ENTRY = { tab: '标签', notice: '新回复横幅' } as const;
export type FeedbackEntry = keyof typeof ENTRY;
const IDENTITY = { token: '中转令牌', discord: 'Discord 登录', none: '未确认' } as const;

/** 打开问题反馈，看清用什么身份之后报一次。 */
export const trackFeedbackOpened = (entry: FeedbackEntry, identity: keyof typeof IDENTITY): void =>
  trackEvent('打开问题反馈', { 入口: ENTRY[entry], 身份: IDENTITY[identity] });

const REASON: Record<string, string> = {
  network: '网络', timeout: '超时', bad_response: '返回有误', unconfirmed: '结果未知',
  invalid_token: '身份失效', invalid_session: '身份失效', not_member: '不在社区', blocked: '被限制', no_access: '没有权限', read_only: '仅可查看',
  locked: '帖子已锁定', not_found: '帖子不存在', invalid_request: '请求有误', content_blocked: '含违禁词', too_large: '内容过大',
  rate_limited: '过于频繁', quota_exceeded: '次数用完', busy: '上一次未处理完', already: '已反馈过',
  discord_unavailable: '服务出错', not_open: '未开放', unofficial_client: '未开放',
};

const SEND_EVENT = { create: '发布问题反馈', reply: '回复问题反馈', same: '提交相同问题' } as const;
export type FeedbackSendKind = keyof typeof SEND_EVENT;

/** 每次点发布（含重试）报一个结局，失败另带类别。 */
export function trackFeedbackSent(kind: FeedbackSendKind, error?: unknown): void {
  const name = SEND_EVENT[kind];
  if (error === undefined) { trackEvent(name, { 结果: '成功' }); return; }
  const code = communityErrorCode(error);
  trackEvent(name, { 结果: '失败', 原因: Object.prototype.hasOwnProperty.call(REASON, code) ? REASON[code] : '其他' });
}

/** 填写时点开过相似反馈，最后没有发布就离开了。 */
export const trackFeedbackDeflected = (): void => trackEvent('查看相似反馈后未发布');

/** 点了去 Discord 举报或发邮件举报。之后有没有真的举报，应用不知道。 */
const REPORT = { discord: 'Discord', mail: '邮件' } as const;
export const trackFeedbackReport = (way: keyof typeof REPORT): void => trackEvent('举报社区反馈', { 方式: REPORT[way] });
export const trackFeedbackUserBlocked = (blocked: boolean): void => trackEvent('屏蔽社区用户', { 操作: blocked ? '屏蔽' : '取消' });

export const trackFeedbackNoticeOpened = (several: boolean): void => trackEvent('点开反馈新回复横幅', { 帖子数: several ? '多个' : '一个' });
