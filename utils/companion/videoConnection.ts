import type { CompanionVideoApiConfig } from '../../types';
import { companionVideoDirectEndpoint, videoNeedsOwnEndpoint } from './videoProviders';
import { IS_PACKAGED_APP } from '../iosPackage';
import { hasProviderConsent, ProviderConsentDeclinedError, providerHostOf } from '../providerConsent';

const CLIENT = IS_PACKAGED_APP ? 'App' : '浏览器';
type VideoAddress = Pick<CompanionVideoApiConfig, 'baseUrl'>;

/** Describe the same route used by both the sample and real video requests. */
export function companionVideoRouteLabel(api: VideoAddress) {
  try {
    if (videoNeedsOwnEndpoint(api.baseUrl)) return '需要自配跨域地址，当前仅本机预览';
    return `${CLIENT} → ${new URL(api.baseUrl).host}（不经应用 Worker）`;
  } catch { return '填写视频接口地址后显示'; }
}

/** An empty request checks CORS without submitting media or starting inference.
 * Use the draft key because providers may apply different CORS headers to auth errors.
 * HTTP errors are readable responses, NOT proof of valid credentials or video support.
 */
export async function testCompanionVideoDirect(api: VideoAddress & Pick<CompanionVideoApiConfig, 'apiKey'>, signal: AbortSignal) {
  signal.throwIfAborted();
  const url = new URL(api.baseUrl.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('请填写不含账号、查询参数或片段的 HTTP(S) API Base URL');
  }
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15_000);
  const endpoint = companionVideoDirectEndpoint(api);
  try {
    const response = await fetch(endpoint, {
      method: 'POST', mode: 'cors', credentials: 'omit', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
      body: '{}',
      __sullyHandlesFailure: true,
      __sullyMeta: { appId: 'companion', appName: '同行', purpose: '测试连接' },
    } as RequestInit);
    signal.throwIfAborted();
    if (timedOut) throw new Error('timeout');
    if (!response.status || response.type === 'opaque' || response.type === 'opaqueredirect') throw new Error('不可读响应');
    void response.body?.cancel().catch(() => {});
    return {
      summary: `直连响应可读（HTTP ${response.status}），仅表示${IS_PACKAGED_APP ? '此 App ' : '浏览器'}能读取响应`,
      detail: '本次发送空请求，未提交视频、未指定模型。400 / 401 等错误也可用于检查跨域，但不代表 Key、额度或视频功能可用。请用样片核对画面内容。',
    };
  } catch (error) {
    signal.throwIfAborted();
    // iOS 包：这家服务商还没同意，请求没有发出去，不是网络或跨域问题
    if (!hasProviderConsent(endpoint)) throw new ProviderConsentDeclinedError(providerHostOf(endpoint)!);
    if (timedOut) throw new Error('直连检查超时（15 秒）。未改走代理，也未发送视频；请检查网络后重试。');
    throw new Error(`${IS_PACKAGED_APP ? '' : '浏览器'}未能读取直连响应，可能是跨域限制、网络、证书或地址问题；仅凭此结果无法区分。未改走代理，也未发送视频。`);
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
}
