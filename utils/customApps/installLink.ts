// 用安装链接装过审的 App：认出链接里的指纹、按名单确认过审、下载托管的包、重算指纹核对。
// 粘贴安装链接和带着 ?install-app= 打开网页走同一条路，下载到的包之后照导入文件一样进安装页。
// 设计见 docs/custom-apps.md「安装的几条路」。
import { PACKAGE_MAX_BYTES } from './limits';
import { CUSTOM_APP_INSTALL_PARAM, CUSTOM_APP_RESTRICTED_MESSAGE, CUSTOM_APP_UNSUPPORTED_MESSAGE, FINGERPRINT_PATTERN, customAppFingerprint, customAppInstallLink, customAppPackageUrl, customAppReviewStatus } from './review';
import { packageHas } from '../iosPackage';
import { fetchCustomAppReviewList } from './reviewList';
import type { CustomAppPackage } from './types';

const LINK_PARAM_PATTERN = new RegExp(`[?&]${CUSTOM_APP_INSTALL_PARAM}=([0-9a-f]{64})(?![0-9a-f])`, 'i');

/**
 * 从用户粘贴的文字里认出指纹：整段就是 64 位十六进制，或者其中有一个带 install-app 参数的链接。
 * 不看域名：自部署、镜像站发出的链接都能用，真正的把关是后面的名单和重算指纹。认不出返回 null。
 */
export function parseCustomAppInstallInput(input: string): string | null {
  const text = input.trim();
  if (/^[0-9a-f]{64}$/i.test(text)) return text.toLowerCase();
  return LINK_PARAM_PATTERN.exec(text)?.[1].toLowerCase() ?? null;
}

/**
 * 读启动参数 ?install-app=，读到就立刻从地址栏去掉（刷新不再触发，收藏、截图也带不走）。
 * 格式不对的照样去掉、返回 null。
 */
/** 地址里还有没读走的安装链接。 */
export const hasCustomAppInstallParam = (): boolean => new URL(window.location.href).searchParams.has(CUSTOM_APP_INSTALL_PARAM);

export function takeCustomAppInstallParam(): string | null {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(CUSTOM_APP_INSTALL_PARAM)) return null;
  const value = (url.searchParams.get(CUSTOM_APP_INSTALL_PARAM) ?? '').trim().toLowerCase();
  url.searchParams.delete(CUSTOM_APP_INSTALL_PARAM);
  // 带上原来的 history.state：浏览器返回守卫的标记记在里面
  window.history.replaceState(window.history.state, '', url.toString());
  return FINGERPRINT_PATTERN.test(value) ? value : null;
}

/** 复制一个过审版本的安装链接，返回复制成没成。 */
export async function copyCustomAppInstallLink(fingerprint: string): Promise<boolean> {
  try {
    // 非安全上下文里没有 clipboard，按失败处理
    if (!navigator.clipboard) throw new Error('此环境没有 clipboard');
    await navigator.clipboard.writeText(customAppInstallLink(fingerprint));
    return true;
  } catch (error) {
    console.warn('[customApps] 复制安装链接失败', error);
    return false;
  }
}

export type CustomAppLinkFailure = 'list-unavailable' | 'revoked' | 'not-listed' | 'platform-restricted' | 'download-failed' | 'mismatch' | 'invalid-package';

export class CustomAppLinkError extends Error {
  constructor(readonly reason: CustomAppLinkFailure, message: string, readonly revokeReason?: string, options?: { cause: unknown }) {
    super(message, options);
  }
}

const MESSAGES: Record<CustomAppLinkFailure, string> = {
  'list-unavailable': '审核名单获取失败，请稍后再试',
  revoked: '此 App 的审核已撤销',
  'not-listed': '此 App 未通过审核',
  'platform-restricted': CUSTOM_APP_RESTRICTED_MESSAGE,
  'download-failed': '下载失败，请稍后再试',
  mismatch: '下载的包与链接不符',
  'invalid-package': 'App 包不合规',
};

const fail = (reason: CustomAppLinkFailure, message = MESSAGES[reason], revokeReason?: string, cause?: unknown) =>
  new CustomAppLinkError(reason, message, revokeReason, cause === undefined ? undefined : { cause });

/** 下载托管的包。边读边数字节，超过包的上限就断开：响应里声明的长度不可信。 */
async function downloadPackage(fingerprint: string, signal?: AbortSignal): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(customAppPackageUrl(fingerprint), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal,
      // 失败由安装弹窗自己写明，不进全局的报错提示
      __sullyHandlesFailure: true,
    } as RequestInit);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw fail('download-failed', undefined, undefined, error);
  }
  // 拉名单和下载之间被撤销了：托管端对撤销的包回 410
  if (response.status === 410) throw fail('revoked');
  if (!response.ok || !response.body) throw fail('download-failed', undefined, undefined, `HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > PACKAGE_MAX_BYTES) {
        void reader.cancel().catch(() => {});
        throw fail('invalid-package', `App 包最多 ${PACKAGE_MAX_BYTES / 1024 / 1024} MB`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof CustomAppLinkError || signal?.aborted) throw error;
    throw fail('download-failed', undefined, undefined, error);
  }
  return new Blob(chunks as BlobPart[]);
}

/**
 * 按指纹取一个过审的包：先拉名单 → 必须在过审里（带标的只在网页版与安卓包算） → 下载 → 按导入文件的规则读包 → 重算指纹必须和链接里的一样。
 * 不合规抛 CustomAppLinkError；signal 中止时抛出的是中止本身，调用方按取消处理。
 */
export async function fetchReviewedCustomAppPackage(fingerprint: string, signal?: AbortSignal): Promise<CustomAppPackage> {
  if (!packageHas('customApps')) throw fail('platform-restricted', CUSTOM_APP_UNSUPPORTED_MESSAGE);
  // 只认这次新拉到的名单：本机存的那份可能是撤销之前的，拿它放行等于让撤销的包还能装
  const list = await fetchCustomAppReviewList();
  signal?.throwIfAborted();
  if (!list) throw fail('list-unavailable');
  const status = customAppReviewStatus(fingerprint, list);
  if (status === 'revoked') throw fail('revoked', MESSAGES.revoked, list.revoked[fingerprint]);
  // 带敏感标签的包这个构建（iOS 安装包）不收，不下载
  if (status === 'restricted' && !packageHas('restrictedCustomApps')) throw fail('platform-restricted');
  // 没过审的包没有链接，只能传文件（安装页照样能看源码、按未审装）
  if (status !== 'reviewed' && status !== 'restricted') throw fail('not-listed');

  const blob = await downloadPackage(fingerprint, signal);
  let pkg: CustomAppPackage;
  try {
    // 按需加载：PhoneShell 启动时就会引入本文件读取地址栏参数，避免把解包和 JS 语法解析器带进首屏主包。
    const { readCustomAppPackage } = await import('./package');
    pkg = await readCustomAppPackage(blob);
  } catch (error) {
    throw fail('invalid-package', error instanceof Error && error.message ? error.message : MESSAGES['invalid-package'], undefined, error);
  }
  // 托管端给的东西也当不可信输入：内容和指纹对不上，就不是审核人看过的那个包
  if (await customAppFingerprint(pkg) !== fingerprint) throw fail('mismatch');
  signal?.throwIfAborted();
  return pkg;
}
