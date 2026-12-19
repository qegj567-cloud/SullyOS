/**
 * 主动消息 2.0 中转：大陆网络连不上 workers.dev（DNS 污染 + SNI 重置），
 * 用户可以在设置里选择让请求经 SullyOS 的中转服务器转发。设计与取舍见 docs/amsg2-relay.md。
 *
 * 存盘的 workerUrl 始终是 Worker 本身的地址：它同时是客户端缓存、云端数据归属等处的身份标识，
 * 换成中转地址会让这些地方误以为换了一台后端。只有真正发请求的那一步才换成这里算出来的地址。
 */
import { detectDeploymentSource, type DeploymentSource } from './deploymentSource';

export const AMSG_RELAY_BASE = 'https://amsg-relay.friedsully.com/t';

/** 打开中转前那道数据提醒的版本。提醒的范围变大时加一，读过旧版的人会再确认一次。 */
export const RELAY_CONSENT_VERSION = 1;

export const hasRelayConsent = (config?: { relayConsentVersion?: number } | null): boolean =>
  (config?.relayConsentVersion ?? 0) >= RELAY_CONSENT_VERSION;

/** 主动消息 2.0 以外、经官方主代理的功能。哪些接口归哪一类见 utils/proxyRelay.ts。 */
export type RelayProxyFeature = 'ordering' | 'xhs' | 'music' | 'search';

// 只有官方渠道（官方网址、签名校验过的官方 APK）能用官方中转：二改版本里改过的主动消息逻辑
// 可能产生未经认证的流量，会被当成滥用。判定复用首页二改提醒那套。本地开发（localhost）也算不上官方，
// 一样走直连。这里只是客户端这一道，中转服务那边还会按请求来源的网址再拦一次。
let deploymentCheck: Promise<DeploymentSource> | undefined;
let officialDeployment = false;

/** 重新判断一次当前是不是官方渠道。正常只在模块加载时判一次，测试里用它换场景。 */
export const checkRelayDeployment = (): Promise<DeploymentSource> => {
  // 没有页面地址（非浏览器环境）时传空串，判定结果就是 unknown
  deploymentCheck = detectDeploymentSource(globalThis.location?.href ?? '').then((source) => {
    officialDeployment = source === 'official';
    return source;
  });
  return deploymentCheck;
};

export const getRelayDeploymentSource = (): Promise<DeploymentSource> => deploymentCheck ?? checkRelayDeployment();
void getRelayDeploymentSource();

// 和 infra/amsg-relay/relay.py 认的令牌格式一致：Discord 机器人发的是 43 位，留出余量。
const RELAY_TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

// 域名而不是 IP：最后一段以字母开头就排除了 IPv4，IPv6 在 URL 里带方括号也过不了。
// 目标是不是托管在 Cloudflare 上由中转那边判断，客户端不查。
const DNS_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export const isRelayTokenWellFormed = (token?: string): boolean => RELAY_TOKEN.test(token?.trim() ?? '');

/** 这个 Worker 地址能不能走中转：https、域名（不是 IP）、不带端口和路径。 */
export const canRelayWorkerUrl = (workerUrl: string): boolean => {
  try {
    const url = new URL(workerUrl.trim());
    return url.protocol === 'https:' && !url.port && !url.username && !url.search && !url.hash
      && url.pathname.replace(/\/+$/, '') === '' && DNS_HOST.test(url.hostname);
  } catch {
    return false;
  }
};

/** 当前环境与配置是否满足走官方中转（官方渠道 + 开关打开 + 令牌格式合法）。调用前确保 getRelayDeploymentSource() 已完成。 */
export const isRelayActive = (useRelay?: boolean, relayToken?: string): boolean =>
  Boolean(useRelay && officialDeployment && isRelayTokenWellFormed(relayToken));

/**
 * 实际发请求用的地址（不带结尾斜杠）。官方渠道、开了中转、令牌格式对、地址也走得了中转时才换成中转地址，
 * 否则就是 Worker 地址本身。
 */
export const resolveWorkerFetchBase = (workerUrl: string, useRelay?: boolean, relayToken?: string): string => {
  const direct = workerUrl.trim().replace(/\/+$/, '');
  if (!isRelayActive(useRelay, relayToken) || !canRelayWorkerUrl(direct)) return direct;
  return `${AMSG_RELAY_BASE}/${relayToken!.trim()}/${new URL(direct).hostname}`;
};

/** 官方主代理上的一个接口经中转时的地址，path 以 / 开头、带查询串。 */
export const relayProxyUrl = (relayToken: string, path: string): string => `${AMSG_RELAY_BASE}/${relayToken.trim()}/_proxy${path}`;

export const relayUsageUrl = (relayToken: string): string => `${AMSG_RELAY_BASE}/${relayToken.trim()}/_usage`;

export const relayCfApiUrl = (relayToken: string, apiPath?: string): string =>
  `${AMSG_RELAY_BASE}/${relayToken.trim()}/_cf-api${apiPath ? `?path=${encodeURIComponent(apiPath)}` : ''}`;

export const relayDeployAssetUrl = (
  relayToken: string,
  file: 'worker.bundle.js' | 'wrangler.toml',
  channel?: 'stable' | 'canary',
): string => `${AMSG_RELAY_BASE}/${relayToken.trim()}/_deploy/${file}${channel && channel !== 'stable' ? `?channel=${channel}` : ''}`;

/** 单位是字节。 */
export interface RelayUsageWindow { up: number; down: number; requests: number }

export type RelayUsageResult =
  | { kind: 'ok'; last30: RelayUsageWindow; proxy?: RelayUsageWindow }
  | { kind: 'invalid-token' }
  | { kind: 'error' };

/** 查这个令牌近 30 天经中转的流量。中转只按账号按天记上传、下载字节和请求次数。 */
export const fetchRelayUsage = async (relayToken: string): Promise<RelayUsageResult> => {
  try {
    const response = await fetch(relayUsageUrl(relayToken));
    if (response.status === 401) return { kind: 'invalid-token' };
    if (!response.ok) return { kind: 'error' };
    const data = await response.json();
    const read = (value: any): RelayUsageWindow | undefined =>
      [value?.up, value?.down, value?.requests].every(Number.isFinite)
        ? { up: value.up, down: value.down, requests: value.requests } : undefined;
    const last30 = read(data?.last30);
    if (!last30) return { kind: 'error' };
    const proxy = read(data?.proxy?.last30);
    return { kind: 'ok', last30, ...(proxy ? { proxy } : {}) };
  } catch {
    return { kind: 'error' };
  }
};
