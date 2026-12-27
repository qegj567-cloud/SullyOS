// 一键部署联网代理：用户给一枚 Cloudflare API Token，把 worker/mcp-proxy/worker.js 装进他自己的账号。
// 调 Cloudflare 的部分（经主代理的 /cf-api、令牌校验、找账号、上传）全部复用 utils/cfProvision.ts。
//
// Token 只在这次调用里用，不保存、不写进 Worker。密钥在本地生成，随上传脚本的同一次请求写入，
// 代理从上线那一刻起就只认带密钥的请求。
import proxySource from '../../worker/mcp-proxy/worker.js?raw';
import { throwIfAborted } from '../abortSignal';
import {
  MAIN_MODULE,
  cfApi,
  checkRelayAvailable,
  deriveWorkerUrl,
  ensureSubdomain,
  findUsableAccounts,
  uploadWorkerScript,
  verifyToken,
  type ProvisionFailure,
  type ProvisionFailureCode,
  type ProvisionInput,
  type ProvisionStepId,
} from '../cfProvision';

export const NETWORK_PROXY_SCRIPT_NAME = 'sullyos-proxy';

const READY_TIMEOUT_MS = 90_000;

export interface DeployNetworkProxyInput
  extends Pick<ProvisionInput, 'token' | 'accountId' | 'desiredSubdomain' | 'onProgress'> {
  /** 脚本一上传成功就调：这时线上已经换成新密钥，后面即使失败或取消也要把它存下来。 */
  onUploaded?: (deployed: { url: string; key: string }) => void;
  /** 取消时抛 AbortError；已经发给 Cloudflare 的那一步不会撤回，重新部署会覆盖。 */
  signal?: AbortSignal;
}

export type DeployNetworkProxyResult = { ok: true; url: string; key: string } | ProvisionFailure;

const fail = (code: ProvisionFailureCode, message: string): ProvisionFailure => ({ ok: false, code, message });

/**
 * 等代理真的能用：不带密钥要 403，带密钥、不带目标要 400。
 * 只验后一条的话，密钥没写进去的代理也会通过。
 * 新地址在各个边缘节点上断续生效，连着两轮都对才算（同 cfProvision 的 waitForWorkerReady）。
 */
async function waitForProxyReady(url: string, key: string, signal?: AbortSignal): Promise<boolean> {
  // 403 / 400 是这里期望的回应，生效前的失败也会重试，都不进全局报错提示。
  const statusOf = async (headers?: Record<string, string>) =>
    (await fetch(url, { cache: 'no-store', headers, signal, __sullyHandlesFailure: true } as RequestInit)).status;

  const deadline = Date.now() + READY_TIMEOUT_MS;
  let streak = 0;
  let delay = 1000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const ready = await statusOf() === 403 && await statusOf({ 'X-Proxy-Key': key }) === 400;
      streak = ready ? streak + 1 : 0;
      if (streak >= 2) return true;
    } catch (error) {
      // 新地址生效前连不上是常态，接着试；一直不成时把最后一次的原因留在日志里
      lastError = error;
      streak = 0;
    }
    throwIfAborted(signal);
    await new Promise((resolve) => setTimeout(resolve, delay));
    throwIfAborted(signal);
    delay = Math.min(delay * 1.5, 5000);
  }
  console.warn('[custom-app proxy] 等地址生效超时', lastError ?? '回应不是预期的状态码');
  return false;
}

/** 同名脚本直接覆盖并换新密钥，所以任何一步失败后重跑一遍就行。 */
export async function deployNetworkProxy(input: DeployNetworkProxyInput): Promise<DeployNetworkProxyResult> {
  const { signal } = input;
  const token = input.token.trim();
  const report = (step: ProvisionStepId, message: string) => {
    throwIfAborted(signal);
    input.onProgress?.({ step, message });
  };

  // 请求头装不下的字符会让 fetch 抛错，有的浏览器把整个头的值写进报错里，等于把 Token 显示出来。
  if (!/^[\x21-\x7e]+$/.test(token)) {
    return fail('TOKEN_INVALID', 'Token 格式有误，可能在复制时混入了空格、换行或其他文字。');
  }

  report('relay', '检查网络代理是否可用…');
  if (!(await checkRelayAvailable())) {
    return fail(
      'RELAY_UNSUPPORTED',
      '无法连接当前的网络代理，或该代理不支持一键部署。'
        + '如已更换代理地址，请恢复默认后重试。',
    );
  }

  report('token', '验证 Token…');
  const verified = await verifyToken(token);
  if (!verified.ok) return fail(verified.code, verified.message);

  report('account', '查找可用的 Cloudflare 账号…');
  let accountId = input.accountId?.trim() || '';
  if (!accountId) {
    const accounts = await findUsableAccounts(token);
    if (!accounts.ok) return fail('CF_ERROR', accounts.error || '读取账号列表失败。');
    const usable = accounts.body ?? [];
    if (usable.length === 0) {
      return fail(
        'NO_USABLE_ACCOUNT',
        '该 Token 在你的账号下均无 Workers 权限。请重新创建，并勾选 Workers Scripts 的 Read 与 Edit。',
      );
    }
    if (usable.length > 1) {
      return { ...fail('ACCOUNT_AMBIGUOUS', '该 Token 可用于多个账号，请选择目标账号。'), accounts: usable };
    }
    accountId = usable[0].id;
  }

  // 放在上传之前：账号还没有子域名时要先问用户，这时账号里还什么都没动。
  report('subdomain', '确认 workers.dev 地址…');
  const sub = await ensureSubdomain(token, accountId, input.desiredSubdomain);
  if (!sub.ok) return fail(sub.code, sub.error);

  report('upload', '上传代理…');
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  const uploaded = await uploadWorkerScript(token, accountId, NETWORK_PROXY_SCRIPT_NAME, {
    main_module: MAIN_MODULE,
    // 同 worker/mcp-proxy/wrangler.toml
    compatibility_date: '2025-01-01',
    // 没有它，代理转发到同一账号下的其它 workers.dev 地址会被 Cloudflare 拒掉（1042）
    compatibility_flags: ['global_fetch_strictly_public'],
    bindings: [{ type: 'secret_text', name: 'PROXY_KEY', text: key }],
  }, proxySource);
  if (!uploaded.ok) return fail('UPLOAD_FAILED', uploaded.error || '上传代理失败。');
  // 从这一刻起线上认的就是新密钥：先交出去，后面失败或取消也不会让本机留着一把已经作废的
  const url = deriveWorkerUrl(NETWORK_PROXY_SCRIPT_NAME, sub.subdomain);
  input.onUploaded?.({ url, key });

  report('expose', '开启访问地址…');
  const exposed = await cfApi(
    token,
    `/accounts/${accountId}/workers/scripts/${NETWORK_PROXY_SCRIPT_NAME}/subdomain`,
    {
      method: 'POST',
      body: JSON.stringify({ enabled: true, previews_enabled: false }),
      contentType: 'application/json',
    },
  );
  if (!exposed.ok) return fail('CF_ERROR', `开启 workers.dev 地址失败（${exposed.error}）。`);

  report('expose', '等待地址生效…');
  if (!(await waitForProxyReady(url, key, signal))) {
    return fail(
      'NETWORK',
      '代理已部署至你的账号，地址与密钥已填入，但暂时无法访问。'
        + '新地址可能尚未生效，请稍后再试；如当前网络无法访问 workers.dev，请更换网络后重试。',
    );
  }

  report('done', '部署完成。');
  return { ok: true, url, key };
}
