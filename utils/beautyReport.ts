// 公开装扮库的举报入口：只在页面里给出联系邮箱和作品标识，不发任何请求。见 docs/beauty-share.md。
import { LEGAL_CONTACT_EMAIL } from './legalConsent';

export const BEAUTY_REPORT_EMAIL = LEGAL_CONTACT_EMAIL;

/** 举报邮件的 mailto 链接，主题和正文都带上作品标识（分享码）。 */
export function beautyReportMailto(workId: string): string {
  const subject = `举报装扮库作品 ${workId}`;
  const body = `作品标识：${workId}\n举报原因：`;
  return `mailto:${BEAUTY_REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
