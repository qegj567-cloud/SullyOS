// 自定义 App 联网用的代理：网页版访问不允许跨域的服务时，全部请求经用户自己部署的 worker/mcp-proxy。安装包走原生请求，用不上。
// 各用户空间共用一份；代理密钥登记在 utils/backupSecrets.ts，导出备份时可以不带。
export const CUSTOM_APP_PROXY_KEY = 'sullyos_custom_app_proxy_v1';

export interface CustomAppProxySettings {
  url: string;
  key: string;
}

/** 存着的设置，给设置页显示；没填的项是空串。 */
export function readCustomAppProxySettings(): CustomAppProxySettings {
  try {
    const { url, key } = JSON.parse(localStorage.getItem(CUSTOM_APP_PROXY_KEY) ?? '{}') as Record<string, unknown>;
    return { url: typeof url === 'string' ? url : '', key: typeof key === 'string' ? key : '' };
  } catch (error) {
    console.warn('[custom-app proxy] 读设置失败，当成没配', error);
    return { url: '', key: '' };
  }
}

/** 正在用的代理。地址和密钥都填了才算配置了，否则是 null、请求由浏览器直接发。 */
export function activeCustomAppProxy(): CustomAppProxySettings | null {
  const settings = readCustomAppProxySettings();
  return isCustomAppProxyUrl(settings.url) && settings.key ? settings : null;
}

export const isCustomAppProxyUrl = (url: string): boolean => /^https?:\/\/[^\s/]+/i.test(url.trim());

/** 两项都空就删掉这个键。 */
export function saveCustomAppProxySettings(settings: CustomAppProxySettings): void {
  const url = settings.url.trim().replace(/\/+$/, '');
  const key = settings.key.trim();
  if (url || key) localStorage.setItem(CUSTOM_APP_PROXY_KEY, JSON.stringify({ url, key }));
  else localStorage.removeItem(CUSTOM_APP_PROXY_KEY);
}
