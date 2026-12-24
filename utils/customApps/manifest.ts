// manifest.json 的校验。规则见 docs/custom-apps.md「App 包」。
import { CUSTOM_APP_API_VERSION, SHORTCUT_DESCRIPTION_MAX_LENGTH, SHORTCUT_PARAM_LABEL_MAX_LENGTH, SHORTCUT_PARAMS_MAX, SHORTCUTS_MAX } from './limits';
import { isPublicNetworkHost, networkHost, networkSecretIds, networkTemplates, parseNetworkTemplate } from './network';
import {
  CUSTOM_APP_MODEL_KINDS,
  CUSTOM_APP_PERMISSIONS,
  CUSTOM_APP_SHORTCUT_SCENES,
  CUSTOM_APP_WRITE_TARGETS,
  MODEL_KIND_PERMISSION,
  modelPurposeKind,
  type CustomAppManifest,
  type CustomAppModelPurpose,
  type CustomAppNetworkRequest,
  type CustomAppNetworkSecret,
  type CustomAppPermission,
  type CustomAppShortcut,
  type CustomAppShortcutScene,
  type CustomAppWidget,
  type CustomAppWritePurpose,
} from './types';
import { checkCustomAppWidgets } from './widgets';

export type ManifestValidation = { ok: true; manifest: CustomAppManifest } | { ok: false; error: string };

const ID_PATTERN = /^[a-z0-9][a-z0-9.-]{2,63}$/;
const PURPOSE_ID_PATTERN = /^[a-z0-9-]{1,32}$/;
/** 快捷方式的参数名，和联网请求的占位名同一套写法（network.ts）。 */
export const PARAM_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const MAX_MODEL_PURPOSES = 10;
const MAX_WRITE_PURPOSES = 10;
// 「这次请求了第几张图」本身能带出信息，登记得越多带得越多，所以设上限。
const MAX_IMAGE_URLS = 16;
const IMAGE_URL_MAX_LENGTH = 300;
const MAX_REQUESTS = 10;
const REQUEST_URL_MAX_LENGTH = 500;
const MAX_REQUEST_HEADERS = 10;
const REQUEST_HEADER_MAX_LENGTH = 300;
const REQUEST_BODY_MAX_BYTES = 8 * 1024;
const MAX_SECRETS = 5;
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** 由浏览器、连接本身或联网代理决定的请求头，包里不能登记。 */
const BANNED_HEADERS = new Set([
  'host', 'cookie', 'origin', 'referer', 'content-length', 'connection', 'transfer-encoding', 'upgrade', 'x-proxy-key', 'x-mcp-forward-headers', 'x-proxy-redirect',
]);
// 完整的 https 地址，不含空白、控制字符和零宽、改变文字方向这类格式字符：地址原样进 HTML，也原样列在安装页上。
const IMAGE_URL_PATTERN = /^https:\/\/[^\s\p{Cc}\p{Cf}]+$/u;
/** 私聊的两种目标要写明消息算谁说的。 */
const CHAT_TARGETS: readonly string[] = ['chat.text', 'chat.html'];
// 安装页和授权胶囊原样显示这些文字：换行、控制字符和改变文字方向的字符都能伪造版面。
const LAYOUT_BREAKING_CHARS = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;
// Unicode 标签字符：界面上什么都看不见，模型却读得出来，能在审核和用户都看不到的地方夹带文字。
const TAG_CHARS = /[\u{E0000}-\u{E007F}]/u;

/**
 * 从某个接口版本起才有的权限、写入目标和 manifest 字段。包的 api 低于登记的版本却用到了，校验报错。
 * 已经发出去的旧客户端和旧的审核后端不认识这些：新权限、新目标直接校验失败，新字段被当成表外字段悄悄丢掉，
 * 算出的整包指纹和新客户端对不上，过审的包到了旧客户端那边按未审处理、功能也残缺。要求写高版本号，
 * 旧客户端就按「需要更高版本的应用」明确拒装。以后再升版本，照着往下加。
 * 只在运行时才看得出来的接口（如 sully.worldbook.list、流式的 onText）不在这里，开发文档要求用到时写高版本号。
 */
export const API_VERSION_FEATURES: {
  permissions: Partial<Record<CustomAppPermission, number>>;
  writeTargets: Partial<Record<CustomAppWritePurpose['target'], number>>;
  fields: readonly { name: string; since: number; used: (manifest: CustomAppManifest) => boolean }[];
} = {
  permissions: { 'calendar.read': 2, vision: 2, speech: 2, 'images.pick': 2, audio: 2, network: 3, status: 4 },
  writeTargets: { 'worldbook.character': 2, 'memory.palace': 2 },
  fields: [
    { name: 'modelPurposes 的 kind', since: 2, used: (manifest) => manifest.modelPurposes.some((purpose) => purpose.kind !== undefined) },
    { name: 'writePurposes 的 openButton', since: 2, used: (manifest) => (manifest.writePurposes ?? []).some((purpose) => purpose.openButton) },
    { name: 'widgets', since: 2, used: (manifest) => (manifest.widgets ?? []).length > 0 },
    { name: 'requests', since: 3, used: (manifest) => (manifest.requests ?? []).length > 0 },
    { name: 'secrets', since: 3, used: (manifest) => (manifest.secrets ?? []).length > 0 },
    { name: 'shortcuts', since: 4, used: (manifest) => (manifest.shortcuts ?? []).length > 0 },
  ],
};

/**
 * 登记表里的字段从哪个版本起按新规则校验。包的 api 低于它时，这个字段在当时的契约里不存在，
 * 只有取到新版本的合法值才算用到（留着，交给 checkApiVersionFeatures 报要写高版本号）；别的值照旧版本当表外字段丢掉、不报错，
 * 旧包校验出来的 manifest 和指纹不变。
 */
const fieldStrict = (name: string, api: number) => api >= API_VERSION_FEATURES.fields.find((field) => field.name === name)!.since;

/** 包用到了比它声明的 api 更新的东西时报错，列出用到的每一样和要写成的版本号。 */
function checkApiVersionFeatures(manifest: CustomAppManifest): void {
  const used: string[] = [];
  let needed = manifest.api;
  const note = (name: string, since: number | undefined) => {
    if (since === undefined || since <= manifest.api) return;
    used.push(name);
    needed = Math.max(needed, since);
  };
  for (const permission of manifest.permissions) note(`权限 ${permission}`, API_VERSION_FEATURES.permissions[permission]);
  for (const target of new Set((manifest.writePurposes ?? []).map((purpose) => purpose.target))) note(`写入目标 ${target}`, API_VERSION_FEATURES.writeTargets[target]);
  for (const field of API_VERSION_FEATURES.fields) if (field.used(manifest)) note(field.name, field.since);
  if (used.length) throw new ManifestError(`使用以下功能需将接口版本（api）写为 ${needed}：${used.join('、')}`);
}

class ManifestError extends Error {}

/** 按字符数（不是 UTF-16 码元）量长度，中文和表情各算一个字。 */
const charCount = (text: string) => [...text].length;

/** 报错里引用包作者写的值时截短并转义，免得把奇怪的字符原样显示出来。 */
const quote = (value: unknown) => (typeof value === 'string' ? JSON.stringify(charCount(value) > 40 ? `${[...value].slice(0, 40).join('')}…` : value) : '非文字的一项');

function readText(value: unknown, label: string, min: number, max: number, singleLine: boolean): string {
  if (typeof value !== 'string') throw new ManifestError(`${label}应为文字`);
  const text = value.trim();
  const length = charCount(text);
  if (length < min || length > max) throw new ManifestError(min > 0 ? `${label}需为 ${min}–${max} 个字` : `${label}最多 ${max} 个字`);
  if (singleLine && LAYOUT_BREAKING_CHARS.test(text)) throw new ManifestError(`${label}中不能包含换行或控制字符`);
  return text;
}

function readPermissions(value: unknown): CustomAppPermission[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('权限（permissions）应为列表');
  const permissions = new Set<CustomAppPermission>();
  for (const item of value) {
    if (!(CUSTOM_APP_PERMISSIONS as readonly unknown[]).includes(item)) throw new ManifestError(`权限（permissions）中有无法识别的项：${quote(item)}`);
    permissions.add(item as CustomAppPermission);
  }
  return [...permissions];
}

function readRequiredPermissions(value: unknown, permissions: CustomAppPermission[]): CustomAppPermission[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('必需的权限（requiredPermissions）应为列表');
  const required = new Set<CustomAppPermission>();
  for (const item of value) {
    if (!(permissions as unknown[]).includes(item)) throw new ManifestError(`必需的权限（requiredPermissions）中的每一项都须先写入 permissions：${quote(item)}`);
    // 调模型、识图、语音合成和写入每次都要用户当场确认（或绑定点按），选图每次都经宿主的弹窗，都不能在启动时一次给掉
    if (item === 'model' || item === 'vision' || item === 'speech') throw new ManifestError(`${KIND_NAME[item]}（${item}）不能标记为必需的权限`);
    if (item === 'write') throw new ManifestError('写入（write）不能标记为必需的权限');
    if (item === 'images.pick') throw new ManifestError('选取图片（images.pick）不能标记为必需的权限');
    // 播放声音是声明式的：申请了就能用，没有启动前可问的授权
    if (item === 'audio') throw new ManifestError('播放声音（audio）不能标记为必需的权限');
    // 联网要先看密钥、目标和填的值，启动前没有可问的
    if (item === 'network') throw new ManifestError('联网（network）不能标记为必需的权限');
    // 写状态申请了就能用，没有启动前可问的授权
    if (item === 'status') throw new ManifestError('向角色展示状态（status）不能标记为必需的权限');
    required.add(item as CustomAppPermission);
  }
  // 聊天、记忆和纪念日是按角色给的，标成必需的意思是「挑角色时连它一起给」，所以得有挑角色这一项
  if ((required.has('chat.read') || required.has('memory.recall') || required.has('calendar.read')) && !permissions.includes('characters')) {
    throw new ManifestError('将读取聊天（chat.read）、读取记忆（memory.recall）或读取纪念日（calendar.read）标记为必需时，须同时申请选择角色（characters）权限');
  }
  return [...required];
}

/** 报错里对三种调用类型和它们权限的叫法。 */
const KIND_NAME: Record<string, string> = { model: '调用模型', vision: '识图', speech: '语音合成' };

function readModelPurposes(value: unknown, api: number): CustomAppModelPurpose[] {
  const strictKind = fieldStrict('modelPurposes 的 kind', api);
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('调用模型的用途（modelPurposes）应为列表');
  if (value.length > MAX_MODEL_PURPOSES) throw new ManifestError(`调用模型的用途（modelPurposes）最多登记 ${MAX_MODEL_PURPOSES} 条`);
  const seenIds = new Set<string>();
  return value.map((item: unknown, index) => {
    const at = `第 ${index + 1} 条调用模型的用途`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}应写成 { id, label, trigger } 的形式`);
    const { id, label, trigger, kind } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 仅可使用 1–32 位小写字母、数字和横线`);
    if (seenIds.has(id)) throw new ManifestError(`调用模型的用途 id「${id}」重复`);
    seenIds.add(id);
    if (trigger !== 'user' && trigger !== 'auto') throw new ManifestError(`${at}的 trigger 仅可填写 user 或 auto`);
    if (strictKind && kind !== undefined && !(CUSTOM_APP_MODEL_KINDS as readonly unknown[]).includes(kind)) throw new ManifestError(`${at}的 kind 仅可填写 chat、vision 或 speech`);
    return {
      id, label: readText(label, `${at}的说明（label）`, 1, 40, true), trigger,
      // 对话类不带这个字段（写了 chat 也一样），旧包存下来的 manifest 和指纹不变
      ...(kind === 'vision' || kind === 'speech' ? { kind } : {}),
    };
  });
}

function readWritePurposes(value: unknown, api: number): CustomAppWritePurpose[] {
  const strictOpenButton = fieldStrict('writePurposes 的 openButton', api);
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('写入入口（writePurposes）应为列表');
  if (value.length > MAX_WRITE_PURPOSES) throw new ManifestError(`写入入口（writePurposes）最多登记 ${MAX_WRITE_PURPOSES} 个`);
  const seenIds = new Set<string>();
  return value.map((item: unknown, index) => {
    const at = `第 ${index + 1} 个写入入口`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}应写成 { id, label, target, trigger } 的形式`);
    const { id, label, target, as, trigger } = item as Record<string, unknown>;
    const raw = (item as Record<string, unknown>).openButton;
    // 旧版本的包：只有私聊目标上的 true 算用到，别的值当表外字段丢掉
    const openButton = strictOpenButton || (raw === true && CHAT_TARGETS.includes(target as string)) ? raw : undefined;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 仅可使用 1–32 位小写字母、数字和横线`);
    if (seenIds.has(id)) throw new ManifestError(`写入入口 id「${id}」重复`);
    seenIds.add(id);
    if (!(CUSTOM_APP_WRITE_TARGETS as readonly unknown[]).includes(target)) throw new ManifestError(`${at}的 target 无法识别：${quote(target)}`);
    const writeTarget = target as CustomAppWritePurpose['target'];
    if (CHAT_TARGETS.includes(writeTarget)) {
      if (as !== 'user' && as !== 'character') throw new ManifestError(`${at}写入私聊时，须用 as 指明消息的发送者（user 或 character）`);
    } else if (as !== undefined) {
      throw new ManifestError(`${at}的目标不是私聊，不能包含 as`);
    }
    if (trigger !== 'user' && trigger !== 'auto') throw new ManifestError(`${at}的 trigger 仅可填写 user 或 auto`);
    if (openButton !== undefined && typeof openButton !== 'boolean') throw new ManifestError(`${at}的 openButton 仅可填写 true 或 false`);
    if (openButton === true && !CHAT_TARGETS.includes(writeTarget)) throw new ManifestError(`${at}的目标不是私聊，不能包含 openButton`);
    return {
      id,
      label: readText(label, `${at}的说明（label）`, 1, 40, true),
      target: writeTarget,
      ...(as === 'user' || as === 'character' ? { as } : {}),
      trigger,
      // 没写或写 false 都不带这个字段，存下来的 manifest 和指纹与以前一样
      ...(openButton === true ? { openButton: true as const } : {}),
    };
  });
}

function readImageUrls(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('图片地址（imageUrls）应为列表');
  const urls = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !IMAGE_URL_PATTERN.test(item)) throw new ManifestError(`图片地址（imageUrls）仅支持 https:// 开头、不含空白的完整地址：${quote(item)}`);
    if (item.length > IMAGE_URL_MAX_LENGTH) throw new ManifestError(`图片地址（imageUrls）每条最长 ${IMAGE_URL_MAX_LENGTH} 个字符：${quote(item)}`);
    urls.add(item);
  }
  if (urls.size > MAX_IMAGE_URLS) throw new ManifestError(`图片地址（imageUrls）最多登记 ${MAX_IMAGE_URLS} 条`);
  return [...urls];
}

function readWidgets(value: unknown): CustomAppWidget[] {
  const widgets = checkCustomAppWidgets(value);
  if (!widgets.ok) throw new ManifestError(widgets.error);
  // 组件名显示在组件库里，和包里其他单行文案同一条规矩。模板组件的校验是主应用共用的，这一条只加在 App 这一层
  for (const [index, widget] of widgets.widgets.entries()) {
    if (LAYOUT_BREAKING_CHARS.test(widget.name)) throw new ManifestError(`第 ${index + 1} 个桌面组件（${widget.id}）的名字（name）中不能包含换行或控制字符`);
  }
  return widgets.widgets;
}

/** 报错里对第几条请求的叫法。 */
const requestAt = (index: number) => `第 ${index + 1} 条联网请求`;

function readRequestUrl(url: unknown, at: string): string {
  if (typeof url !== 'string' || !IMAGE_URL_PATTERN.test(url)) throw new ManifestError(`${at}的地址（url）仅支持 https:// 开头、不含空白的完整地址：${quote(url)}`);
  if (url.length > REQUEST_URL_MAX_LENGTH) throw new ManifestError(`${at}的地址（url）最长 ${REQUEST_URL_MAX_LENGTH} 个字符`);
  // # 后面的部分不会发给对方；反斜杠会被浏览器当成斜杠。留着都会让看的人误会
  if (/[#\\]/.test(url)) throw new ManifestError(`${at}的地址（url）中不能包含 # 和反斜杠`);
  const host = networkHost(url);
  if (host === null) throw new ManifestError(`${at}的域名须为固定值，不能包含占位或账号密码：${quote(url)}`);
  if (!isPublicNetworkHost(host)) throw new ManifestError(`${at}的主机须为带点的域名，不能是 IP、localhost 或内网域名：${quote(host)}`);
  // 同意连接和密钥都只按主机名记，带端口的话同一个主机名下能指到另一个服务
  if (/^https:\/\/[^/?#\\]*:/.test(url)) throw new ManifestError(`${at}的地址（url）不能包含端口：${quote(url)}`);
  return url;
}

function readRequestHeaders(value: unknown, at: string): Record<string, string> {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ManifestError(`${at}的 headers 应写成 { 名字: 值 } 的形式`);
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_REQUEST_HEADERS) throw new ManifestError(`${at}的 headers 最多 ${MAX_REQUEST_HEADERS} 个`);
  const seen = new Set<string>();
  return Object.fromEntries(entries.map(([name, text]) => {
    const lower = name.toLowerCase();
    if (!HEADER_NAME_PATTERN.test(name)) throw new ManifestError(`${at}的请求头名字不合规：${quote(name)}`);
    if (BANNED_HEADERS.has(lower)) throw new ManifestError(`${at}不能登记请求头 ${name}`);
    if (seen.has(lower)) throw new ManifestError(`${at}的请求头 ${name} 重复`);
    seen.add(lower);
    const template = readText(text, `${at}的请求头 ${name} 的值`, 0, REQUEST_HEADER_MAX_LENGTH, true);
    // 请求头装不下中文这类字符，浏览器在发的时候才报错
    if (/[^\t\x20-\x7e\x80-\xff]/.test(template)) throw new ManifestError(`${at}的请求头 ${name} 的值仅可使用英文、数字和符号：${quote(template)}`);
    return [name, template];
  }));
}

const hasBracedKey = (node: unknown): boolean => {
  if (typeof node !== 'object' || node === null) return false;
  return Object.entries(node).some(([key, child]) => /[{}]/.test(key) || hasBracedKey(child));
};

function readRequestBody(value: unknown, method: unknown, at: string): CustomAppNetworkRequest['body'] {
  if (value === undefined) return undefined;
  if (method !== 'POST') throw new ManifestError(`${at}的 method 为 GET，不能包含 body`);
  if (typeof value !== 'object' || value === null) throw new ManifestError(`${at}的 body 应为 JSON 对象或列表`);
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > REQUEST_BODY_MAX_BYTES) throw new ManifestError(`${at}的 body 最大 ${REQUEST_BODY_MAX_BYTES / 1024} KB`);
  const body = JSON.parse(text) as CustomAppNetworkRequest['body'];
  if (hasBracedKey(body)) throw new ManifestError(`${at}的 body 中，占位仅可写在值中，不能写在键名中`);
  return body;
}

function readRequests(value: unknown): CustomAppNetworkRequest[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('联网请求（requests）应为列表');
  if (value.length > MAX_REQUESTS) throw new ManifestError(`联网请求（requests）最多登记 ${MAX_REQUESTS} 条`);
  const seenIds = new Set<string>();
  return value.map((item: unknown, index) => {
    const at = requestAt(index);
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}应写成 { id, label, method, url } 的形式`);
    const { id, label, method, url, headers: rawHeaders, body: rawBody } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 仅可使用 1–32 位小写字母、数字和横线`);
    if (seenIds.has(id)) throw new ManifestError(`联网请求 id「${id}」重复`);
    seenIds.add(id);
    if (method !== 'GET' && method !== 'POST') throw new ManifestError(`${at}的 method 仅可填写 GET 或 POST`);
    const headers = readRequestHeaders(rawHeaders, at);
    const body = readRequestBody(rawBody, method, at);
    const request: CustomAppNetworkRequest = {
      id,
      label: readText(label, `${at}的说明（label）`, 1, 40, true),
      method,
      url: readRequestUrl(url, at),
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(body !== undefined ? { body } : {}),
    };
    if (networkTemplates(request).some((template) => !parseNetworkTemplate(template))) {
      throw new ManifestError(`${at}中的花括号须成对使用，写成 {名字} 或 {secret:密钥id}，名字以字母开头，仅含字母、数字和下划线，最长 32 位`);
    }
    return request;
  });
}

function readSecrets(value: unknown, requests: CustomAppNetworkRequest[]): CustomAppNetworkSecret[] {
  if (value !== undefined && !Array.isArray(value)) throw new ManifestError('密钥（secrets）应为列表');
  const list: unknown[] = value ?? [];
  if (list.length > MAX_SECRETS) throw new ManifestError(`密钥（secrets）最多登记 ${MAX_SECRETS} 个`);
  const secrets = new Map<string, CustomAppNetworkSecret>();
  list.forEach((item, index) => {
    const at = `第 ${index + 1} 个密钥`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}应写成 { id, label, host } 的形式`);
    const { id, label, host: rawHost } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 仅可使用 1–32 位小写字母、数字和横线`);
    if (secrets.has(id)) throw new ManifestError(`密钥 id「${id}」重复`);
    const host = typeof rawHost === 'string' && /^[^\s/?#\\:]+$/.test(rawHost) ? networkHost(`https://${rawHost}`) : null;
    if (host === null) throw new ManifestError(`${at}的 host 仅可填写主机名：${quote(rawHost)}`);
    secrets.set(id, { id, label: readText(label, `${at}的说明（label）`, 1, 40, true), host });
  });
  const used = new Set<string>();
  requests.forEach((request, index) => {
    const host = networkHost(request.url);
    for (const id of networkSecretIds(request)) {
      const secret = secrets.get(id);
      if (!secret) throw new ManifestError(`${requestAt(index)}用到的密钥「${id}」未登记`);
      if (secret.host !== host) throw new ManifestError(`密钥「${id}」绑定的主机是 ${secret.host}，不能用于发往 ${host} 的${requestAt(index)}`);
      used.add(id);
    }
  });
  for (const id of secrets.keys()) if (!used.has(id)) throw new ManifestError(`登记的密钥「${id}」未被任何请求使用`);
  return [...secrets.values()];
}

/** 快捷方式里会进官方聊天提示词的文字：单行，不能带看不见的标签字符。其他字段不查，查了会改变旧包的校验结果。 */
function readPromptText(value: unknown, label: string, max: number): string {
  const text = readText(value, label, 1, max, true);
  if (TAG_CHARS.test(text)) throw new ManifestError(`${label}中不能包含不可见字符`);
  return text;
}

function readShortcutParams(value: unknown, at: string): NonNullable<CustomAppShortcut['params']> {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError(`${at}的参数（params）应为列表`);
  if (value.length > SHORTCUT_PARAMS_MAX) throw new ManifestError(`${at}的参数（params）最多 ${SHORTCUT_PARAMS_MAX} 个`);
  const seen = new Set<string>();
  return value.map((item: unknown, index) => {
    const paramAt = `${at}的第 ${index + 1} 个参数`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${paramAt}应写成 { name, label } 的形式`);
    const { name, label } = item as Record<string, unknown>;
    if (typeof name !== 'string' || !PARAM_NAME_PATTERN.test(name)) throw new ManifestError(`${paramAt}的 name 须以字母开头，仅含字母、数字和下划线，最长 32 位`);
    if (seen.has(name)) throw new ManifestError(`${at}的参数名「${name}」重复`);
    seen.add(name);
    return { name, label: readPromptText(label, `${paramAt}的说明（label）`, SHORTCUT_PARAM_LABEL_MAX_LENGTH) };
  });
}

function readShortcuts(value: unknown, permissions: CustomAppPermission[]): CustomAppShortcut[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('快捷方式（shortcuts）应为列表');
  if (value.length > SHORTCUTS_MAX) throw new ManifestError(`快捷方式（shortcuts）最多登记 ${SHORTCUTS_MAX} 个`);
  const seenIds = new Set<string>();
  const shortcuts = value.map((item: unknown, index): CustomAppShortcut => {
    const at = `第 ${index + 1} 个快捷方式`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}应写成 { id, label, description, scenes } 的形式`);
    const { id, label, description, scenes, params: rawParams } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 仅可使用 1–32 位小写字母、数字和横线`);
    if (seenIds.has(id)) throw new ManifestError(`快捷方式 id「${id}」重复`);
    seenIds.add(id);
    if (!Array.isArray(scenes) || scenes.length === 0) throw new ManifestError(`${at}的场合（scenes）应为列表，且至少填写一项`);
    for (const scene of scenes) {
      if (!(CUSTOM_APP_SHORTCUT_SCENES as readonly unknown[]).includes(scene)) throw new ManifestError(`${at}的场合（scenes）仅可填写 ${CUSTOM_APP_SHORTCUT_SCENES.join('、')}：${quote(scene)}`);
    }
    if (new Set(scenes).size !== scenes.length) throw new ManifestError(`${at}的场合（scenes）中有重复项`);
    const params = readShortcutParams(rawParams, at);
    return {
      id,
      label: readPromptText(label, `${at}的名称（label）`, 40),
      description: readPromptText(description, `${at}的说明（description）`, SHORTCUT_DESCRIPTION_MAX_LENGTH),
      scenes: [...scenes] as CustomAppShortcutScene[],
      ...(params.length ? { params } : {}),
    };
  });
  // 私聊里的开关按挑过的角色给
  if (!permissions.includes('characters') && shortcuts.some((shortcut) => shortcut.scenes.includes('chat.private'))) {
    throw new ManifestError('登记了用于私聊（chat.private）的快捷方式，须同时申请选择角色（characters）权限');
  }
  return shortcuts;
}

function buildManifest(raw: unknown): CustomAppManifest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ManifestError('manifest.json 的内容应为对象');
  const source = raw as Record<string, unknown>;
  if (typeof source.id !== 'string' || !ID_PATTERN.test(source.id)) {
    throw new ManifestError('包的标识（id）仅可使用 3–64 位小写字母、数字、点和横线，并以字母或数字开头');
  }
  const name = readText(source.name, '名字（name）', 1, 30, true);
  const version = readText(source.version, '版本（version）', 1, 20, true);
  const author = readText(source.author, '作者（author）', 1, 40, true);
  const description = source.description === undefined ? '' : readText(source.description, '简介（description）', 0, 300, false);
  const { api } = source;
  if (typeof api !== 'number' || !Number.isInteger(api) || api < 1) throw new ManifestError('接口版本（api）应为不小于 1 的整数');
  if (api > CUSTOM_APP_API_VERSION) {
    // 正式版已是最新时更新也装不上：新的接口版本先在 canary 上线，所以两种情况都写明
    throw new ManifestError('此 App 需要更高版本的应用才能安装。如已是最新版本，说明所需功能仍在 canary 测试中，正式版暂不支持');
  }
  const permissions = readPermissions(source.permissions);
  const requiredPermissions = readRequiredPermissions(source.requiredPermissions, permissions);
  const modelPurposes = readModelPurposes(source.modelPurposes, api);
  // 每种调用类型：申请了对应权限就要登记至少一条这种用途，反过来也一样
  for (const kind of CUSTOM_APP_MODEL_KINDS) {
    const permission = MODEL_KIND_PERMISSION[kind];
    const wanted = permissions.includes(permission);
    const registered = modelPurposes.some((purpose) => modelPurposeKind(purpose) === kind);
    const what = KIND_NAME[permission];
    const purposeText = kind === 'chat' ? '调用模型的用途（不写 kind 或写 chat）' : `kind 为 ${kind} 的用途`;
    if (wanted && !registered) throw new ManifestError(`申请了${what}（${permission}）权限，须在 modelPurposes 中登记至少一条${purposeText}`);
    if (!wanted && registered) throw new ManifestError(`登记了${purposeText}，但未申请${what}（${permission}）权限`);
  }
  const writePurposes = readWritePurposes(source.writePurposes, api);
  const wantsWrite = permissions.includes('write');
  if (wantsWrite && writePurposes.length === 0) throw new ManifestError('申请了写入（write）权限，须在 writePurposes 中登记至少一个入口');
  if (!wantsWrite && writePurposes.length > 0) throw new ManifestError('登记了写入入口，但未申请写入（write）权限');
  // 写记忆宫殿会按这个角色的全部记忆去重，「太像、没写」这个结果本身就是记忆里的内容，所以要有读取记忆的授权（hostApi.ts 的写入分支）
  if (writePurposes.some((purpose) => purpose.target === 'memory.palace') && !permissions.includes('memory.recall')) {
    throw new ManifestError('登记了写入记忆宫殿（memory.palace）的入口，须同时申请读取记忆（memory.recall）权限');
  }
  const imageUrls = readImageUrls(source.imageUrls);
  if (imageUrls.length > 0 && !writePurposes.some((purpose) => purpose.target === 'chat.html')) {
    throw new ManifestError('图片地址（imageUrls）仅可用于登记了 chat.html 写入入口的包');
  }
  let widgets: CustomAppWidget[];
  try {
    widgets = readWidgets(source.widgets);
  } catch (error) {
    // 旧版本的包：不合格的 widgets 当表外字段丢掉
    if (!(error instanceof ManifestError) || fieldStrict('widgets', api)) throw error;
    widgets = [];
  }
  // 没申请联网的旧版本包：同名的字段当表外字段丢掉
  const wantsNetwork = permissions.includes('network');
  const readsNetwork = wantsNetwork || fieldStrict('requests', api);
  const requests = readsNetwork ? readRequests(source.requests) : [];
  if (wantsNetwork && requests.length === 0) throw new ManifestError('申请了联网（network）权限，须在 requests 中登记至少一条请求');
  if (!wantsNetwork && requests.length > 0) throw new ManifestError('登记了联网请求，但未申请联网（network）权限');
  const secrets = readsNetwork ? readSecrets(source.secrets, requests) : [];
  let shortcuts: CustomAppShortcut[];
  try {
    shortcuts = readShortcuts(source.shortcuts, permissions);
  } catch (error) {
    // 旧版本的包：不合格的 shortcuts 当表外字段丢掉
    if (!(error instanceof ManifestError) || fieldStrict('shortcuts', api)) throw error;
    shortcuts = [];
  }
  const manifest: CustomAppManifest = {
    id: source.id, name, version, author, description, api, permissions, requiredPermissions, modelPurposes,
    // 旧包没有这几项，没登记就不带这个字段，存下来的 manifest 和指纹和以前一样
    ...(writePurposes.length ? { writePurposes } : {}),
    ...(imageUrls.length ? { imageUrls } : {}),
    ...(widgets.length ? { widgets } : {}),
    ...(requests.length ? { requests } : {}),
    ...(secrets.length ? { secrets } : {}),
    ...(shortcuts.length ? { shortcuts } : {}),
  };
  checkApiVersionFeatures(manifest);
  return manifest;
}

/** 校验 manifest.json 解析出的值，返回只含契约字段的干净对象；未知字段丢掉。 */
export function validateManifest(raw: unknown): ManifestValidation {
  try {
    return { ok: true, manifest: buildManifest(raw) };
  } catch (error) {
    if (error instanceof ManifestError) return { ok: false, error: error.message };
    throw error;
  }
}
