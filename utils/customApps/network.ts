// 联网请求的模板：解析占位、填值、拼出要发的请求和给确认框看的样子。只有纯函数，manifest 校验（审核 Worker 也在用）和宿主共用。
// 地址的域名部分登记死在包里，App 给的值只能进路径、查询、请求头和请求体，而且进去之前先编码或核对。设计见 docs/custom-apps.md。
import { NETWORK_BODY_MAX_BYTES, NETWORK_HEADER_VALUE_MAX_LENGTH, NETWORK_VALUES_MAX_BYTES, NETWORK_VALUES_MAX_DEPTH } from './limits';
import { HostApiError } from './protocol';
import type { CustomAppNetworkRequest, CustomAppNetworkSecret } from './types';

/** value、secret 的 text 是占位的名字、密钥的 id。 */
export interface NetworkTemplatePart {
  kind: 'text' | 'value' | 'secret';
  text: string;
}

const VALUE_PATTERN = /^\{([A-Za-z][A-Za-z0-9_]{0,31})\}$/;
const SECRET_PATTERN = /^\{secret:([a-z0-9-]{1,32})\}$/;

/** 拆成文字和占位；花括号不成对、占位写法不对返回 null。 */
export function parseNetworkTemplate(template: string): NetworkTemplatePart[] | null {
  const parts: NetworkTemplatePart[] = [];
  for (const piece of template.split(/(\{[^{}]*\})/)) {
    if (!piece) continue;
    const value = VALUE_PATTERN.exec(piece)?.[1];
    const secret = SECRET_PATTERN.exec(piece)?.[1];
    if (value !== undefined) parts.push({ kind: 'value', text: value });
    else if (secret !== undefined) parts.push({ kind: 'secret', text: secret });
    else if (/[{}]/.test(piece)) return null;
    else parts.push({ kind: 'text', text: piece });
  }
  return parts;
}

const stringLeaves = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  return typeof node === 'object' && node !== null ? Object.values(node).flatMap(stringLeaves) : [];
};

/** 一条请求里能带占位的全部文字：地址、请求头的值、请求体的字符串。 */
export const networkTemplates = (request: CustomAppNetworkRequest): string[] => [request.url, ...Object.values(request.headers ?? {}), ...stringLeaves(request.body)];

const placeholdersOf = (request: CustomAppNetworkRequest, kind: NetworkTemplatePart['kind']): string[] =>
  [...new Set(networkTemplates(request).flatMap((template) => parseNetworkTemplate(template) ?? []).filter((part) => part.kind === kind).map((part) => part.text))];

/** 要 App 填值的占位名。空数组就是不带填值的请求，发之前不弹带填值的确认。 */
export const networkValueNames = (request: CustomAppNetworkRequest): string[] => placeholdersOf(request, 'value');
export const networkSecretIds = (request: CustomAppNetworkRequest): string[] => placeholdersOf(request, 'secret');

const authorityOf = (url: string) => /^https:\/\/([^/?#\\]+)/.exec(url)?.[1];

/** 地址里写死的主机名（小写、中文域名转成 punycode）；域名部分有占位、账号密码或百分号转义，或者不是 https 时返回 null。 */
export function networkHost(url: string): string | null {
  const authority = authorityOf(url);
  if (!authority || /[{}@%]/.test(authority)) return null;
  try {
    return new URL(`https://${authority}`).hostname;
  } catch {
    return null;
  }
}

/** 公网上的域名：带点，不是 IP（URL 解析已经把 0x7f.1 这类写法转成四段数字）、localhost 或内网域名。 */
export const isPublicNetworkHost = (host: string): boolean =>
  host.includes('.') && !host.endsWith('.') && !host.startsWith('[') && !/^[\d.]+$/.test(host) && !/\.(localhost|local|internal|lan)$/.test(host);

/** 一把密钥在 secretValues 里的键。 */
export const customAppSecretKey = (secret: Pick<CustomAppNetworkSecret, 'id' | 'host'>): string => `${secret.id}|${secret.host}`;

/** 只留这些登记对得上的密钥：id 和主机都没变的。没登记密钥返回 undefined；登记了就总有一份，哪怕是空的。 */
export function keepCustomAppSecrets(values: unknown, secrets: readonly CustomAppNetworkSecret[] | undefined): Record<string, string> | undefined {
  if (!secrets?.length) return undefined;
  const source = (typeof values === 'object' && values !== null ? values : {}) as Record<string, unknown>;
  return Object.fromEntries(secrets.map(customAppSecretKey).flatMap((key) => (typeof source[key] === 'string' ? [[key, source[key] as string]] : [])));
}

const invalid = () => new HostApiError('invalid_argument');
const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** 核对 App 给的填值：模板里的每个名字都要给、不能多给。返回只含 JSON 值的副本，之后 App 改不动它。 */
export function readNetworkValues(request: CustomAppNetworkRequest, raw: unknown): Record<string, unknown> {
  let values: unknown;
  try {
    const text = JSON.stringify(raw === undefined ? {} : raw);
    if (byteLength(text) > NETWORK_VALUES_MAX_BYTES) throw invalid();
    values = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (typeof values !== 'object' || values === null || Array.isArray(values)) throw invalid();
  // 确认框按缩进排版请求体，缩进量是「层数 × 元素数」：几十 KB 的深嵌套能排出上亿个字符
  const tooDeep = (node: unknown, depth: number): boolean =>
    typeof node === 'object' && node !== null && (depth >= NETWORK_VALUES_MAX_DEPTH || Object.values(node).some((child) => tooDeep(child, depth + 1)));
  if (tooDeep(values, 0)) throw invalid();
  const names = networkValueNames(request);
  if (names.some((name) => !Object.hasOwn(values, name)) || Object.keys(values).some((name) => !names.includes(name))) throw invalid();
  return values as Record<string, unknown>;
}

/** 夹在别的文字中间的值只收文字、数字和布尔。 */
const textOf = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') throw invalid();
  return String(value);
};

type FillPart = (part: NetworkTemplatePart) => string;
const fill = (template: string, fillPart: FillPart): string =>
  parseNetworkTemplate(template)!.map((part) => (part.kind === 'text' ? part.text : fillPart(part))).join('');

function fillBody(node: unknown, values: Record<string, unknown>, fillPart: FillPart): unknown {
  if (typeof node === 'string') {
    const parts = parseNetworkTemplate(node)!;
    // 整个字符串就是一个填值占位：可以填任意 JSON 值
    return parts.length === 1 && parts[0].kind === 'value' ? values[parts[0].text] : fill(node, fillPart);
  }
  if (Array.isArray(node)) return node.map((item) => fillBody(item, values, fillPart));
  if (typeof node === 'object' && node !== null) return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, fillBody(child, values, fillPart)]));
  return node;
}

/** secretOf(id, inUrl)：密钥在这个位置写成什么，地址里的要自己编码好。 */
function fillRequest(request: CustomAppNetworkRequest, values: Record<string, unknown>, secretOf: (id: string, inUrl: boolean) => string) {
  const authority = authorityOf(request.url)!;
  const url = new URL(`https://${authority}`).origin + fill(request.url.slice(`https://${authority}`.length), (part) => {
    if (part.kind === 'secret') return secretOf(part.text, true);
    try {
      return encodeURIComponent(textOf(values[part.text]));
    } catch {
      throw invalid(); // 不成对的代理字符编码不了
    }
  });
  const plain: FillPart = (part) => (part.kind === 'secret' ? secretOf(part.text, false) : textOf(values[part.text]));
  const headers = Object.fromEntries(Object.entries(request.headers ?? {}).map(([name, template]) => [name, fill(template, plain)]));
  const body = request.body === undefined ? undefined : fillBody(request.body, values, plain);
  if (body !== undefined && !Object.keys(headers).some((name) => name.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  return { url, headers, body };
}

/** 确认框里显示的一次请求，全部当纯文字显示。 */
export interface CustomAppNetworkPreview {
  method: CustomAppNetworkRequest['method'];
  url: string;
  headers: [string, string][];
  body?: string;
}

// 零宽、改变文字方向、变体选择符这类看不见的字符写成 \uXXXX：确认框是用户唯一看得见数据的地方，藏在里面的东西要露出来。
// 变体选择符有 256 个，一个就能藏一个字节。只放过紧跟在表情后面的 U+FE0F，那是表情的正常写法、带不了信息。
const showInvisible = (text: string) =>
  text.replace(/(\p{Extended_Pictographic}\uFE0F)|(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu, (match, emoji) =>
    (emoji ? match : match.split('').map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')));

const pathDepth = (url: string) => new URL(url).pathname.split('/').length;

/** 填一遍并核对，返回给用户看的样子，密钥一律写成 ••••。填的值不合规抛 invalid_argument。 */
export function previewNetworkRequest(request: CustomAppNetworkRequest, values: Record<string, unknown>): CustomAppNetworkPreview {
  const { url, headers, body } = fillRequest(request, values, () => '••••');
  // 编码管不到「.」和「..」：浏览器会把这样的一段吃掉，地址就退到登记的路径外面，或者和确认框里显示的不一样
  if (url.split(/[?#]/)[0].split('/').some((segment) => segment === '.' || segment === '..')) throw invalid();
  if (pathDepth(url) !== pathDepth(fill(request.url, () => 'x'))) throw invalid();
  // 请求头只装得下单行的 Latin-1 文字，别的字符浏览器在发的时候才报错。密钥不在这里核对，先换成占位
  for (const value of Object.values(fillRequest(request, values, () => 'x').headers)) {
    if (/[^\t\x20-\x7e\x80-\xff]/.test(value) || value.length > NETWORK_HEADER_VALUE_MAX_LENGTH) throw invalid();
  }
  if (body !== undefined && byteLength(JSON.stringify(body)) > NETWORK_BODY_MAX_BYTES) throw invalid();
  return {
    method: request.method,
    url: showInvisible(url),
    headers: Object.entries(headers).map(([name, value]) => [name, showInvisible(value)]),
    ...(body !== undefined ? { body: showInvisible(JSON.stringify(body, null, 2)) } : {}),
  };
}

/** 拼好、马上要发的请求。密钥已经填进去，不能进日志、统计和任何发给 App 的消息。 */
export interface CustomAppNetworkCall {
  method: CustomAppNetworkRequest['method'];
  url: string;
  headers: Record<string, string>;
  body?: string;
}

/** 拼出真正要发的请求。先过 previewNetworkRequest。密钥按请求的主机去取，绑在别的主机上的取不到。 */
export function buildNetworkRequest(request: CustomAppNetworkRequest, values: Record<string, unknown>, secretValues: Record<string, string>): CustomAppNetworkCall {
  const host = networkHost(request.url)!;
  const { url, headers, body } = fillRequest(request, values, (id, inUrl) => {
    const secret = secretValues[customAppSecretKey({ id, host })];
    if (!secret) throw new HostApiError('internal_error');
    return inUrl ? encodeURIComponent(secret) : secret;
  });
  // manifest 校验和编码已经保证了，这里再断言一次
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.hostname !== host) throw new HostApiError('internal_error');
  return { method: request.method, url: target.href, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) };
}
