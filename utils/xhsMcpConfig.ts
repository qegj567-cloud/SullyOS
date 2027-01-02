import type { XhsMcpConfig } from '../types';
import { packageHas } from './iosPackage';

export type XhsDeploymentMode = 'local' | 'lite';

// 只限定发布预告的时间。过渡期结束后也不能靠设备时钟修改用户的连接设置。
export const isXhsLocalNoticeWindow = (now = Date.now()) =>
    now >= Date.parse('2027-01-02T00:00:00+08:00') && now < Date.parse('2027-01-09T00:00:00+08:00');

/**
 * 小红书在这份构建里实际生效的实时感知配置。
 *
 * iOS 包不带小红书（见 docs/ios-package.md）：从网页版导入的配置照样存着，但读出来一律视为关闭。
 * 提示词、聊天工具、云端工具配置、自由活动判断的都是「小红书 MCP 开着 + 有地址」，
 * 所以在配置的来源处关掉 enabled，模型就不会被告知、也不会发出请求。
 * 只改返回的视图，不改存储里的原值，备份导回网页版后照常可用。网页版和安卓包原样返回同一个对象。
 */
export const gateXhsForPackage = <T extends { xhsEnabled?: boolean; xhsMcpConfig?: { enabled?: boolean } }>(
    config: T,
): T => {
    if (packageHas('xiaohongshu') || !config) return config;
    return {
        ...config,
        xhsEnabled: false,
        ...(config.xhsMcpConfig ? { xhsMcpConfig: { ...config.xhsMcpConfig, enabled: false } } : {}),
    };
};

const normalizeUrl = (value: string): string => value.trim().replace(/\/+$/, '').toLowerCase();

/**
 * Deployment mode is not the same thing as wire protocol:
 * - local MCP uses JSON-RPC at /mcp;
 * - local Skills and cloud Lite both use the bridge REST contract at /api.
 *
 * New configs persist an explicit mode. For old configs, a stored Lite cookie or
 * the current project Worker URL identifies Lite; every other custom URL is kept
 * as local so opening Settings never silently replaces a user's server.
 */
export const resolveXhsDeploymentMode = (
    config: Pick<XhsMcpConfig, 'mode' | 'serverUrl' | 'cookie'> | undefined,
    currentLiteUrl: string,
): XhsDeploymentMode => {
    if (config?.mode === 'local' || config?.mode === 'lite') return config.mode;

    const serverUrl = normalizeUrl(config?.serverUrl || '');
    if (!serverUrl) return 'lite';
    if (config?.cookie?.trim()) return 'lite';
    return serverUrl === normalizeUrl(currentLiteUrl) ? 'lite' : 'local';
};
