import { describe, expect, it } from 'vitest';
import { BEAUTY_REPORT_EMAIL, beautyReportMailto } from './beautyReport';

describe('装扮库举报邮件链接', () => {
  it('发往举报邮箱，主题和正文带上作品标识', () => {
    const url = new URL(beautyReportMailto('S-0123456789AB'));
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe(BEAUTY_REPORT_EMAIL);
    expect(url.searchParams.get('subject')).toContain('S-0123456789AB');
    expect(url.searchParams.get('body')).toContain('S-0123456789AB');
  });

  it('作品标识做 URL 编码，带 & 或 # 也不会截断链接', () => {
    const link = beautyReportMailto('a&b=c#d e');
    expect(link).not.toMatch(/[ #]|&b=/);
    expect(new URL(link).searchParams.get('subject')).toContain('a&b=c#d e');
  });
});
