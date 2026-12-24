// iOS 原生推送的订阅地址与推送精简内容，Worker 和 App 共用（叶子模块，不引浏览器 API）。链路与取舍见 docs/ios-native-push.md。

export const APNS_RELAY_ORIGIN = 'https://apns-relay.friedsully.com';

// 只认路径不认域名：自建安装包配自己的转发点时 Worker 不用改。
const APNS_RELAY_ENDPOINT = /^https:\/\/[^/?#]+\/apns\/v1\/[0-9a-f]{64,200}$/;
const DEVICE_TOKEN = /^[0-9a-f]{64,200}$/;

/** 苹果给的设备令牌（大小写都可能）拼成转发点上的订阅地址。格式不对直接抛，免得 Worker 把它当普通网页推送、发出完整负载。 */
export const buildApnsRelayEndpoint = (deviceToken: string): string => {
  const token = deviceToken.trim().toLowerCase();
  if (!DEVICE_TOKEN.test(token)) throw new Error('APNs 设备令牌格式有误');
  return `${APNS_RELAY_ORIGIN}/apns/v1/${token}`;
};

export const isApnsRelayEndpoint = (endpoint: unknown): boolean =>
  typeof endpoint === 'string' && APNS_RELAY_ENDPOINT.test(endpoint);

/** 不弹通知的几类推送：显式不显示、思考过程、工具请求。第三方推送与 iOS 原生推送都不发它们。 */
const isSilentPushPayload = (payload: Record<string, any>): boolean => {
  const show = payload.notification?.show;
  if (show === 'never' || show === false) return true;
  const kind = payload.messageKind;
  return kind === 'reasoning' || kind === 'tool-request';
};

export interface PushDisplay {
  payload: Record<string, any>;
  title: string;
  body: string;
  charId?: string;
  /** 点开后的去处（noticeTarget.ts），和角色编号不同时才有。 */
  target?: string;
}

/** 通知栏上显示的标题、正文和角色，第三方推送和 iOS 原生推送按同一套字段取。静默类返回 null。 */
export const readPushDisplay = (rawPayload: string): PushDisplay | null => {
  let payload: Record<string, any>;
  try {
    payload = JSON.parse(rawPayload);
  } catch {
    payload = { body: rawPayload };
  }
  if (!payload || typeof payload !== 'object') payload = { body: rawPayload };
  if (isSilentPushPayload(payload)) return null;

  const title = String(
    payload.notification?.title
    ?? payload.title
    ?? payload.contactName
    ?? payload.metadata?.charName
    ?? '主动消息',
  ).trim() || '主动消息';
  const body = String(
    payload.notification?.body
    ?? payload.message
    ?? payload.body
    ?? '',
  ).trim() || '有一条新消息';
  const charId = String(payload.charId ?? payload.metadata?.charId ?? '').trim() || undefined;
  const target = String(payload.metadata?.charId ?? '').trim();
  return { payload, title, body, charId, ...(target && target !== charId ? { target } : {}) };
};

const utf8 = new TextEncoder();
const jsonBytes = (text: string): number => utf8.encode(JSON.stringify(text)).byteLength - 2;

/**
 * 按 JSON 转义之后的 UTF-8 字节数截断：引号、换行、控制字符转义后会变长，按原文算会顶穿密文上限。
 * 超了就在码点边界截断并补「…」，总长仍不超过 maxBytes。
 */
const truncateJsonText = (text: string, maxBytes: number): string => {
  if (jsonBytes(text) <= maxBytes) return text;
  const budget = maxBytes - jsonBytes('…');
  let used = 0;
  let kept = '';
  for (const char of text) {
    const cost = jsonBytes(char);
    if (used + cost > budget) break;
    used += cost;
    kept += char;
  }
  return `${kept}…`;
};

const TITLE_MAX_BYTES = 120;
const BODY_MAX_BYTES = 2000;
// 角色 ID 截短了就指错人，超长直接不带：只影响点通知跳转，消息照样从收件箱补收。
const CHAR_ID_MAX_BYTES = 200;
// 去处同理，超长不带，点开进私聊。两个编号各占几十字节，这个上限只防异常值。
const TARGET_MAX_BYTES = 300;

/**
 * 发给转发点的精简内容（加密前的明文）：只带显示要用的标题、正文、角色 ID、点开后的去处、是否静音。
 * 完整消息在打开 App 时从 Worker 的收件箱补收。静默类返回 null，不发。
 */
export const buildApnsAlertContent = (rawPayload: string): string | null => {
  const display = readPushDisplay(rawPayload);
  if (!display) return null;
  const { payload, title, body, charId, target } = display;
  return JSON.stringify({
    title: truncateJsonText(title, TITLE_MAX_BYTES),
    body: truncateJsonText(body, BODY_MAX_BYTES),
    ...(charId && jsonBytes(charId) <= CHAR_ID_MAX_BYTES ? { charId } : {}),
    ...(target && jsonBytes(target) <= TARGET_MAX_BYTES ? { target } : {}),
    // 'when-visible' 由 App 前台展示时自己处理，不算静音。
    ...(payload.notification?.silent === true ? { silent: true } : {}),
  });
};
