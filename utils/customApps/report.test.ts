import { describe, expect, it, vi } from 'vitest';
import {
  CUSTOM_APP_REPORT_EMAIL,
  CUSTOM_APP_REPORT_URL,
  REPORT_ATTACHMENT_MAX_BYTES,
  REPORT_MAILTO_CONTENT_MAX_CHARS,
  buildCustomAppReportForm,
  customAppReportMailto,
  customAppReportText,
  prepareCustomAppReport,
  reportAttachmentFits,
  sendCustomAppReport,
  sha256Hex,
  type CustomAppReportChoices,
} from './report';

const app = {
  id: 'demo.app',
  source: 'file' as const,
  code: 'sully.ui.render("你好")',
  manifest: { id: 'demo.app', name: '小工具', version: '1.2.0', author: '作者', description: '', api: 1, permissions: ['write' as const], modelPurposes: [] },
};
const write = {
  purpose: { id: 'send-card', label: '发卡片', target: 'chat.html' as const, as: 'character' as const, trigger: 'user' as const },
  text: '<b>被拒绝的内容原文</b>',
};
const choices = (over: Partial<CustomAppReportChoices> = {}): CustomAppReportChoices => ({ reason: '', attachContent: false, attachPackage: false, ...over });

describe('举报内容', () => {
  it('指纹是代码 UTF-8 字节的 SHA-256', async () => {
    // "abc" 的标准 SHA-256
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const prepared = await prepareCustomAppReport(app);
    expect(prepared.meta.app.codeSha256).toBe(await sha256Hex(new TextEncoder().encode(app.code)));
  });

  it('元数据只有 App 身份、入口、原因和应用版本', async () => {
    const prepared = await prepareCustomAppReport(app, write);
    const form = buildCustomAppReportForm(prepared, choices({ reason: '  它乱发卡片\r\n第二行 ' }));
    const meta = JSON.parse(form.get('meta') as string);
    expect(Object.keys(meta).sort()).toEqual(['app', 'client', 'reason', 'write']);
    expect(meta.app).toEqual({ id: 'demo.app', name: '小工具', version: '1.2.0', source: 'file', codeSha256: prepared.meta.app.codeSha256 });
    expect(meta.write).toEqual({ purposeId: 'send-card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' });
    expect(meta.reason).toBe('它乱发卡片\n第二行');
    expect(Object.keys(meta.client).sort()).toEqual(['build', 'version']);
  });

  it('不勾选时不带内容原文和代码，用户名、角色名本来就不在里面', async () => {
    const prepared = await prepareCustomAppReport(app, write);
    const form = buildCustomAppReportForm(prepared, choices());
    expect([...form.keys()]).toEqual(['meta']);
    const meta = form.get('meta') as string;
    expect(meta).not.toContain('被拒绝的内容原文');
    expect(meta).not.toContain('sully.ui.render');
  });

  it('勾选了才带附件，原样；安装包是代码和 manifest 两个文件', async () => {
    const withWrites = { ...app, manifest: { ...app.manifest, writePurposes: [write.purpose], imageUrls: ['https://cdn.example/a.png'] } };
    const prepared = await prepareCustomAppReport(withWrites, write);
    const form = buildCustomAppReportForm(prepared, choices({ attachContent: true, attachPackage: true }));
    expect(await (form.get('content') as File).text()).toBe(write.text);
    expect(await (form.get('package') as File).text()).toBe(app.code);
    const manifest = form.get('manifest') as File;
    expect(manifest.name).toBe('manifest.json');
    // 登记的写入入口和图片地址都在里面
    expect(JSON.parse(await manifest.text())).toEqual(withWrites.manifest);
    expect([...form.keys()]).toEqual(['meta', 'content', 'manifest', 'package']);
  });

  it('从应用管理进来没有写入，也就没有内容附件', async () => {
    const prepared = await prepareCustomAppReport(app);
    expect(prepared.meta.write).toBeUndefined();
    const form = buildCustomAppReportForm(prepared, choices({ attachContent: true }));
    expect(form.has('content')).toBe(false);
    expect(JSON.parse(form.get('meta') as string).reason).toBeUndefined();
  });

  it('附件超过上限就不带，只剩指纹', async () => {
    const size = (n: number) => new Uint8Array(n);
    expect(reportAttachmentFits(size(REPORT_ATTACHMENT_MAX_BYTES))).toBe(true);
    expect(reportAttachmentFits(size(REPORT_ATTACHMENT_MAX_BYTES + 1))).toBe(false);
    expect(reportAttachmentFits(size(0))).toBe(false);
    // 多字节字符按 UTF-8 算：每个汉字 3 字节
    const big = { ...app, code: '字'.repeat(Math.floor(REPORT_ATTACHMENT_MAX_BYTES / 3) + 1) };
    const prepared = await prepareCustomAppReport(big);
    expect(reportAttachmentFits(prepared.code)).toBe(false);
    const form = buildCustomAppReportForm(prepared, choices({ attachPackage: true }));
    expect(form.has('package')).toBe(false);
    // manifest 很小，不受附件上限影响，照样带
    expect(JSON.parse(await (form.get('manifest') as File).text())).toEqual(app.manifest);
    expect(JSON.parse(form.get('meta') as string).app.codeSha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('发送结果', () => {
  const respond = (status: number) => vi.fn(async () => new Response(null, { status }));

  it('2xx 算发出去了，429 算被限速，别的都算发送失败', async () => {
    const prepared = await prepareCustomAppReport(app, write);
    const ok = respond(204);
    expect(await sendCustomAppReport(prepared, choices(), ok as never)).toBe('sent');
    // 发不出去时面板自己给后路，请求标明由调用方处理失败，不进全局报错
    expect(ok).toHaveBeenCalledWith(CUSTOM_APP_REPORT_URL, expect.objectContaining({ method: 'POST', credentials: 'omit', __sullyHandlesFailure: true }));
    expect(await sendCustomAppReport(prepared, choices(), respond(429) as never)).toBe('rate-limited');
    for (const status of [400, 403, 413, 502, 503]) {
      expect(await sendCustomAppReport(prepared, choices(), respond(status) as never)).toBe('failed');
    }
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await sendCustomAppReport(prepared, choices(), offline as never)).toBe('failed');
  });

  it('地址是举报转发点的 /report', () => {
    expect(CUSTOM_APP_REPORT_URL).toBe('https://report.atsully.to0v0.com/report');
  });
});

describe('后路', () => {
  it('可复制的文字列出元数据；没勾附件时不含内容原文和代码', async () => {
    const prepared = await prepareCustomAppReport(app, write);
    const text = customAppReportText(prepared, choices({ reason: '乱发卡片' }));
    expect(text).toContain('小工具（demo.app）v1.2.0');
    expect(text).toContain(prepared.meta.app.codeSha256);
    expect(text).toContain('发卡片（send-card）· 私聊卡片 · 以角色名义 · 用户点按');
    expect(text).toContain('原因：乱发卡片');
    expect(text).not.toContain('被拒绝的内容原文');
    expect(text).not.toContain('sully.ui.render');
    expect(text).not.toContain('安装包');
  });

  it('勾了被拒的内容就带上原文全文；勾了安装包写明文字里只有指纹', async () => {
    const prepared = await prepareCustomAppReport(app, write);
    const text = customAppReportText(prepared, choices({ attachContent: true, attachPackage: true }));
    expect(text).toContain(`被拒绝的内容：\n${write.text}`);
    expect(text).toContain('安装包：无法以文字附上，仅提供以上代码指纹');
    expect(text).not.toContain('sully.ui.render');
  });

  it('邮件正文里过长的内容截断并写明，可复制的文字是全文', async () => {
    const long = '长'.repeat(REPORT_MAILTO_CONTENT_MAX_CHARS + 50);
    const prepared = await prepareCustomAppReport(app, { ...write, text: long });
    const picked = choices({ attachContent: true });
    expect(customAppReportText(prepared, picked)).toContain(long);
    const body = new URLSearchParams(new URL(customAppReportMailto(prepared, picked)).search).get('body')!;
    expect(body).not.toContain(long);
    expect(body).toContain(`${'长'.repeat(REPORT_MAILTO_CONTENT_MAX_CHARS)}……\n（内容较长，完整内容请使用复制的文字）`);
    // 没超长的照原样
    const short = await prepareCustomAppReport(app, write);
    expect(new URLSearchParams(new URL(customAppReportMailto(short, picked)).search).get('body')).toBe(customAppReportText(short, picked));
  });

  it('没写原因、没有写入时照样能拼', async () => {
    const text = customAppReportText(await prepareCustomAppReport(app), choices({ reason: '  ', attachContent: true }));
    expect(text).toContain('原因：未填');
    expect(text).not.toContain('被拒绝的写入');
  });

  it('邮件链接发给联系邮箱，主题带 App 标识，正文就是那段文字', async () => {
    const prepared = await prepareCustomAppReport(app, write);
    const url = new URL(customAppReportMailto(prepared, choices({ reason: '原因' })));
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe(CUSTOM_APP_REPORT_EMAIL);
    const params = new URLSearchParams(url.search);
    expect(params.get('subject')).toBe('举报自定义 App demo.app');
    expect(params.get('body')).toBe(customAppReportText(prepared, choices({ reason: '原因' })));
  });
});
