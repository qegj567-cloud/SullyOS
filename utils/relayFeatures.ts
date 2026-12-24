import { packageHas, type PackageFeature } from './iosPackage';

/** 经过中转时能看到什么：登录 Cookie 按平台合并成一句，其余各写一句。 */
type RelaySees = { sees: string; loginCookie?: never } | { loginCookie: true; sees?: never };
type RelayFeatureEntry = { id: string; label: string; name: string; help?: string; packageFeature?: PackageFeature } & RelaySees;

/**
 * 能走官方中转的功能（docs/amsg2-relay.md）。设置里的开关、打开前的提醒、十一号的设置摘要和使用统计都取自这张表。
 * label 是开关上的字，name 是摘要、统计和提醒里的简称；packageFeature 登记只有部分构建带的功能。
 * 新增一项或 sees 的范围变大时，RELAY_CONSENT_VERSION（utils/amsgRelay.ts）加一，已读过旧提醒的人才会再确认一次。
 */
export const RELAY_FEATURES = [
  { id: 'amsg2', label: '主动消息 2.0', name: '主动消息', sees: '主动消息 2.0 的聊天、提示词、API Key 和后端密钥' },
  { id: 'ordering', label: '瑞幸、麦当劳点单', name: '点单', sees: '点单的 token 和订单' },
  { id: 'xhs', label: '小红书', name: '小红书', loginCookie: true, packageFeature: 'xiaohongshu' },
  { id: 'music', label: '网易云音乐', name: '网易云', loginCookie: true, packageFeature: 'neteaseMusic' },
  { id: 'search', label: '搜索与笔记', name: '搜索与笔记', help: '联网搜索、新闻、链接内容、Notion、飞书', sees: '搜索词、链接，以及 Notion、飞书的密钥和笔记' },
] as const satisfies readonly RelayFeatureEntry[];

export type RelayFeature = (typeof RELAY_FEATURES)[number]['id'];
/** 主动消息 2.0 以外、经官方主代理的功能。哪些接口归哪一类见 utils/proxyRelay.ts。 */
export type RelayProxyFeature = Exclude<RelayFeature, 'amsg2'>;

/** 这份构建带的中转功能。 */
export const relayFeaturesInPackage = (): readonly (RelayFeatureEntry & { id: RelayFeature })[] =>
  (RELAY_FEATURES as readonly (RelayFeatureEntry & { id: RelayFeature })[]).filter(item => !item.packageFeature || packageHas(item.packageFeature));

/** 打开前的提醒里「技术上可以看到」的那一串，只写这份构建带的功能。 */
export const relaySeesText = (): string => {
  const items = relayFeaturesInPackage();
  const cookies = items.filter(item => item.loginCookie);
  return items.flatMap(item => item.sees ?? (item === cookies[0] ? `${cookies.map(cookie => cookie.name).join('、')}的登录 Cookie` : [])).join('；');
};
