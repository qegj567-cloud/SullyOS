// 举报自定义 App：拼内容、算安装包代码的指纹、发给举报转发点（worker/app-report），发不出去时给出可复制的文字和邮件。
// 说明见 docs/data-flows.md「自定义 App 举报」。
//
// 只发 App 的身份、被拒的那次写入是哪个入口、用户填的原因和应用版本；不带用户名、角色名和设备信息。
// 被拒的内容原文和安装包是附件，用户勾了才带；安装包是代码和 manifest 两个文件。
import { APP_VERSION, BUILD_LABEL } from '../buildInfo';
import { packageHas } from '../iosPackage';
import { LEGAL_CONTACT_EMAIL } from '../legalConsent';
import { PACKAGE_MANIFEST_MAX_BYTES } from './limits';
import type { CustomAppWritePurpose, CustomAppWriteTarget, InstalledCustomApp } from './types';

export const CUSTOM_APP_REPORT_URL = `${(import.meta.env.VITE_APP_REPORT_URL || 'https://report.atsully.to0v0.com').replace(/\/$/, '')}/report`;
export const CUSTOM_APP_REPORT_EMAIL = LEGAL_CONTACT_EMAIL;
/** 每个附件的上限，和 worker/app-report 的 ATTACHMENT_MAX_BYTES 是同一个数。 */
export const REPORT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const REPORT_REASON_MAX_LENGTH = 500;
// 大附件在慢网络上要传一会儿；到点还没回音就按没发出去处理，给后路
const SEND_TIMEOUT_MS = 90_000;
// 邮件链接整条有长度限制（不少邮件客户端两千字符左右就截断或打不开，一个汉字编码后占 9 个字符），
// 邮件正文里的被拒内容只放开头这么多字，完整的在可复制的文字里。
export const REPORT_MAILTO_CONTENT_MAX_CHARS = 150;

export const REPORT_TARGET_TEXT: Record<CustomAppWriteTarget, string> = {
  'chat.text': '私聊消息',
  'chat.html': '私聊卡片',
  'worldbook.entry': '世界书条目',
  'worldbook.character': '挂载至角色的世界书条目',
  'memory.daily': '日度记忆',
  'memory.palace': '记忆宫殿',
  'bank.transaction': '银行收支',
  'life.record': '生活记录',
  'calendar.anniversary': '纪念日',
  'feed.post': '哔哔动态',
};

/** 被拒的那次写入：入口和内容原文。 */
export interface RejectedCustomAppWrite {
  purpose: CustomAppWritePurpose;
  text: string;
}

/** 发给转发点的元数据，字段和 worker/app-report 的校验一一对应。 */
export interface CustomAppReportMeta {
  app: { id: string; name: string; version: string; source: InstalledCustomApp['source']; codeSha256: string };
  write?: { purposeId: string; label: string; target: CustomAppWriteTarget; as?: 'user' | 'character'; trigger: 'user' | 'auto' };
  reason?: string;
  client: { version: string; build: string };
}

export interface PreparedCustomAppReport {
  meta: CustomAppReportMeta;
  /** app.js 的 UTF-8 字节。 */
  code: Uint8Array;
  /**
   * manifest 的 JSON。登记的全部写入入口和图片地址都在里面，审没过审的 App 时要看。
   * 安装时校验过的那份，不超过 PACKAGE_MANIFEST_MAX_BYTES，不受附件上限影响，勾了安装包就带。
   */
  manifest: Uint8Array;
  /** 被拒内容的 UTF-8 字节，从拒绝进来才有。 */
  content?: Uint8Array;
}

export interface CustomAppReportChoices {
  reason: string;
  attachContent: boolean;
  attachPackage: boolean;
}

export type CustomAppReportResult = 'sent' | 'rate-limited' | 'failed';

const encoder = new TextEncoder();

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const reportAttachmentFits = (bytes: Uint8Array | undefined): boolean => !!bytes && bytes.length > 0 && bytes.length <= REPORT_ATTACHMENT_MAX_BYTES;

/** 缩进好读；万一缩进后超出 manifest 的上限就不缩进（安装时校验的是原文件，紧凑写法不会比它长）。 */
function manifestBytes(manifest: InstalledCustomApp['manifest']): Uint8Array {
  const pretty = encoder.encode(JSON.stringify(manifest, null, 2));
  return pretty.length <= PACKAGE_MANIFEST_MAX_BYTES ? pretty : encoder.encode(JSON.stringify(manifest));
}

export async function prepareCustomAppReport(app: Pick<InstalledCustomApp, 'id' | 'source' | 'code' | 'manifest'>, write?: RejectedCustomAppWrite): Promise<PreparedCustomAppReport> {
  const code = encoder.encode(app.code);
  const manifest = manifestBytes(app.manifest);
  const meta: CustomAppReportMeta = {
    app: { id: app.id, name: app.manifest.name, version: app.manifest.version, source: app.source, codeSha256: await sha256Hex(code) },
    client: { version: APP_VERSION, build: BUILD_LABEL.slice(0, 120) },
  };
  if (!write) return { meta, code, manifest };
  const { purpose } = write;
  meta.write = { purposeId: purpose.id, label: purpose.label, target: purpose.target, trigger: purpose.trigger, ...(purpose.as ? { as: purpose.as } : {}) };
  return { meta, code, manifest, content: encoder.encode(write.text) };
}

/** 用户填的原因：统一换行、去首尾空白、截到上限。 */
export const normalizeReportReason = (reason: string): string =>
  [...reason.replace(/\r\n?/g, '\n').trim()].slice(0, REPORT_REASON_MAX_LENGTH).join('').trim();

export function buildCustomAppReportForm(prepared: PreparedCustomAppReport, choices: CustomAppReportChoices): FormData {
  const reason = normalizeReportReason(choices.reason);
  const form = new FormData();
  form.append('meta', JSON.stringify({ ...prepared.meta, ...(reason ? { reason } : {}) }));
  if (choices.attachContent && reportAttachmentFits(prepared.content)) {
    form.append('content', new Blob([prepared.content as Uint8Array<ArrayBuffer>], { type: 'text/plain;charset=utf-8' }), 'content.txt');
  }
  if (choices.attachPackage) {
    form.append('manifest', new Blob([prepared.manifest as Uint8Array<ArrayBuffer>], { type: 'application/json;charset=utf-8' }), 'manifest.json');
    // 代码可能很大，超过附件上限就只发指纹；manifest 照样带
    if (reportAttachmentFits(prepared.code)) form.append('package', new Blob([prepared.code as Uint8Array<ArrayBuffer>], { type: 'text/javascript;charset=utf-8' }), 'app.js');
  }
  return form;
}

export async function sendCustomAppReport(
  prepared: PreparedCustomAppReport,
  choices: CustomAppReportChoices,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<CustomAppReportResult> {
  // App Store 构建不带自定义 App，不发请求（docs/ios-package.md）
  if (!packageHas('customApps')) return 'failed';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetchImpl(CUSTOM_APP_REPORT_URL, {
      method: 'POST',
      body: buildCustomAppReportForm(prepared, choices),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      // 发不出去时面板自己会说并给后路，不再进全局的报错提示
      __sullyHandlesFailure: true,
    } as RequestInit);
    if (res.ok) return 'sent';
    return res.status === 429 ? 'rate-limited' : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 发不出去时给用户复制或发邮件用的文字：元数据、原因，加上用户勾了的被拒内容原文。
 * 安装包是文件，文字里带不了，勾了的话写明只有指纹。contentMaxChars 只给邮件正文用，超出就截断并写明。
 */
export function customAppReportText(prepared: PreparedCustomAppReport, choices: CustomAppReportChoices, contentMaxChars = Infinity): string {
  const { app, write, client } = prepared.meta;
  const normalized = normalizeReportReason(choices.reason);
  const lines = [
    `App：${app.name}（${app.id}）v${app.version}`,
    `来源：${app.source === 'file' ? '文件导入，未经审核' : '已审核'}`,
    `代码指纹（SHA-256）：${app.codeSha256}`,
  ];
  if (write) {
    const as = write.as ? ` · 以${write.as === 'user' ? '用户' : '角色'}名义` : '';
    lines.push(`被拒绝的写入：${write.label}（${write.purposeId}）· ${REPORT_TARGET_TEXT[write.target]}${as} · ${write.trigger === 'user' ? '用户点按' : '自动'}`);
  }
  lines.push(`原因：${normalized || '未填'}`, `应用版本：${client.version} · ${client.build}`);
  if (choices.attachPackage) lines.push('安装包：无法以文字附上，仅提供以上代码指纹');
  if (choices.attachContent && reportAttachmentFits(prepared.content)) {
    const chars = [...new TextDecoder().decode(prepared.content)];
    const cut = chars.length > contentMaxChars;
    lines.push('被拒绝的内容：', cut ? `${chars.slice(0, contentMaxChars).join('')}……\n（内容较长，完整内容请使用复制的文字）` : chars.join(''));
  }
  return lines.join('\n');
}

export function customAppReportMailto(prepared: PreparedCustomAppReport, choices: CustomAppReportChoices): string {
  const subject = `举报自定义 App ${prepared.meta.app.id}`;
  const body = customAppReportText(prepared, choices, REPORT_MAILTO_CONTENT_MAX_CHARS);
  return `mailto:${CUSTOM_APP_REPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
