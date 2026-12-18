// manifest.json 的校验。规则见 docs/custom-apps.md「App 包」。
import { CUSTOM_APP_API_VERSION } from './limits';
import {
  CUSTOM_APP_MODEL_KINDS,
  CUSTOM_APP_PERMISSIONS,
  CUSTOM_APP_WRITE_TARGETS,
  MODEL_KIND_PERMISSION,
  modelPurposeKind,
  type CustomAppManifest,
  type CustomAppModelPurpose,
  type CustomAppPermission,
  type CustomAppWidget,
  type CustomAppWritePurpose,
} from './types';
import { checkCustomAppWidgets } from './widgets';

export type ManifestValidation = { ok: true; manifest: CustomAppManifest } | { ok: false; error: string };

const ID_PATTERN = /^[a-z0-9][a-z0-9.-]{2,63}$/;
const PURPOSE_ID_PATTERN = /^[a-z0-9-]{1,32}$/;
const MAX_MODEL_PURPOSES = 10;
const MAX_WRITE_PURPOSES = 10;
// 「这次请求了第几张图」本身能带出信息，登记得越多带得越多，所以设上限。
const MAX_IMAGE_URLS = 16;
const IMAGE_URL_MAX_LENGTH = 300;
// 完整的 https 地址，不含空白、控制字符和零宽、改变文字方向这类格式字符：地址原样进 HTML，也原样列在安装页上。
const IMAGE_URL_PATTERN = /^https:\/\/[^\s\p{Cc}\p{Cf}]+$/u;
/** 私聊的两种目标要写明消息算谁说的。 */
const CHAT_TARGETS: readonly string[] = ['chat.text', 'chat.html'];
// 安装页和授权胶囊原样显示这些文字：换行、控制字符和改变文字方向的字符都能伪造版面。
const LAYOUT_BREAKING_CHARS = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

/**
 * 从某个接口版本起才有的权限、写入目标和 manifest 字段。包的 api 低于登记的版本却用到了，校验报错。
 * 已经发出去的旧客户端和旧的审核后端不认识这些：新权限、新目标直接校验失败，新字段被当成表外字段悄悄丢掉，
 * 算出的整包指纹和新客户端对不上，过审的包到了旧客户端那边按未审处理、功能也残缺。要求写高版本号，
 * 旧客户端就按「需要更新版本的应用」明确拒装。以后再升版本，照着往下加。
 * 只在运行时才看得出来的接口（如 sully.worldbook.list、流式的 onText）不在这里，开发文档要求用到时写高版本号。
 */
export const API_VERSION_FEATURES: {
  permissions: Partial<Record<CustomAppPermission, number>>;
  writeTargets: Partial<Record<CustomAppWritePurpose['target'], number>>;
  fields: readonly { name: string; since: number; used: (manifest: CustomAppManifest) => boolean }[];
} = {
  permissions: { 'calendar.read': 2, vision: 2, speech: 2, 'images.pick': 2, audio: 2 },
  writeTargets: { 'worldbook.character': 2, 'memory.palace': 2 },
  fields: [
    { name: 'modelPurposes 的 kind', since: 2, used: (manifest) => manifest.modelPurposes.some((purpose) => purpose.kind !== undefined) },
    { name: 'writePurposes 的 openButton', since: 2, used: (manifest) => (manifest.writePurposes ?? []).some((purpose) => purpose.openButton) },
    { name: 'widgets', since: 2, used: (manifest) => (manifest.widgets ?? []).length > 0 },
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
  if (used.length) throw new ManifestError(`用到的这些功能要把接口版本（api）写成 ${needed}：${used.join('、')}`);
}

class ManifestError extends Error {}

/** 按字符数（不是 UTF-16 码元）量长度，中文和表情各算一个字。 */
const charCount = (text: string) => [...text].length;

/** 报错里引用包作者写的值时截短并转义，免得把奇怪的字符原样显示出来。 */
const quote = (value: unknown) => (typeof value === 'string' ? JSON.stringify(charCount(value) > 40 ? `${[...value].slice(0, 40).join('')}…` : value) : '非文字的一项');

function readText(value: unknown, label: string, min: number, max: number, singleLine: boolean): string {
  if (typeof value !== 'string') throw new ManifestError(`${label}要写成文字`);
  const text = value.trim();
  const length = charCount(text);
  if (length < min || length > max) throw new ManifestError(min > 0 ? `${label}要填 ${min}–${max} 个字` : `${label}最多 ${max} 个字`);
  if (singleLine && LAYOUT_BREAKING_CHARS.test(text)) throw new ManifestError(`${label}里不能有换行或控制字符`);
  return text;
}

function readPermissions(value: unknown): CustomAppPermission[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('权限（permissions）要写成列表');
  const permissions = new Set<CustomAppPermission>();
  for (const item of value) {
    if (!(CUSTOM_APP_PERMISSIONS as readonly unknown[]).includes(item)) throw new ManifestError(`权限（permissions）里有不认识的一项：${quote(item)}`);
    permissions.add(item as CustomAppPermission);
  }
  return [...permissions];
}

function readRequiredPermissions(value: unknown, permissions: CustomAppPermission[]): CustomAppPermission[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('必需的权限（requiredPermissions）要写成列表');
  const required = new Set<CustomAppPermission>();
  for (const item of value) {
    if (!(permissions as unknown[]).includes(item)) throw new ManifestError(`必需的权限（requiredPermissions）里的每一项都要先写进 permissions：${quote(item)}`);
    // 调模型、识图、语音合成和写入每次都要用户当场确认（或绑定点按），选图每次都经宿主的弹窗，都不能在启动时一次给掉
    if (item === 'model' || item === 'vision' || item === 'speech') throw new ManifestError(`${KIND_NAME[item]}（${item}）不能标成必需的权限`);
    if (item === 'write') throw new ManifestError('写入（write）不能标成必需的权限');
    if (item === 'images.pick') throw new ManifestError('选取图片（images.pick）不能标成必需的权限');
    // 播放声音是声明式的：申请了就能用，没有启动前可问的授权
    if (item === 'audio') throw new ManifestError('播放声音（audio）不能标成必需的权限');
    required.add(item as CustomAppPermission);
  }
  // 聊天、记忆和纪念日是按角色给的，标成必需的意思是「挑角色时连它一起给」，所以得有挑角色这一项
  if ((required.has('chat.read') || required.has('memory.recall') || required.has('calendar.read')) && !permissions.includes('characters')) {
    throw new ManifestError('把读聊天（chat.read）、读取记忆（memory.recall）或读取纪念日（calendar.read）标成必需，就要同时申请挑角色（characters）权限');
  }
  return [...required];
}

/** 报错里对三种调用类型和它们权限的叫法。 */
const KIND_NAME: Record<string, string> = { model: '调模型', vision: '识图', speech: '语音合成' };

function readModelPurposes(value: unknown, api: number): CustomAppModelPurpose[] {
  const strictKind = fieldStrict('modelPurposes 的 kind', api);
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ManifestError('调模型的用途（modelPurposes）要写成列表');
  if (value.length > MAX_MODEL_PURPOSES) throw new ManifestError(`调模型的用途（modelPurposes）最多登记 ${MAX_MODEL_PURPOSES} 条`);
  const seenIds = new Set<string>();
  return value.map((item: unknown, index) => {
    const at = `第 ${index + 1} 条调模型的用途`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}要写成 { id, label, trigger } 的形式`);
    const { id, label, trigger, kind } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 只能用 1–32 位小写字母、数字和横线`);
    if (seenIds.has(id)) throw new ManifestError(`调模型的用途 id「${id}」重复了`);
    seenIds.add(id);
    if (trigger !== 'user' && trigger !== 'auto') throw new ManifestError(`${at}的 trigger 只能填 user 或 auto`);
    if (strictKind && kind !== undefined && !(CUSTOM_APP_MODEL_KINDS as readonly unknown[]).includes(kind)) throw new ManifestError(`${at}的 kind 只能填 chat、vision 或 speech`);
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
  if (!Array.isArray(value)) throw new ManifestError('写入入口（writePurposes）要写成列表');
  if (value.length > MAX_WRITE_PURPOSES) throw new ManifestError(`写入入口（writePurposes）最多登记 ${MAX_WRITE_PURPOSES} 个`);
  const seenIds = new Set<string>();
  return value.map((item: unknown, index) => {
    const at = `第 ${index + 1} 个写入入口`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) throw new ManifestError(`${at}要写成 { id, label, target, trigger } 的形式`);
    const { id, label, target, as, trigger } = item as Record<string, unknown>;
    const raw = (item as Record<string, unknown>).openButton;
    // 旧版本的包：只有私聊目标上的 true 算用到，别的值当表外字段丢掉
    const openButton = strictOpenButton || (raw === true && CHAT_TARGETS.includes(target as string)) ? raw : undefined;
    if (typeof id !== 'string' || !PURPOSE_ID_PATTERN.test(id)) throw new ManifestError(`${at}的 id 只能用 1–32 位小写字母、数字和横线`);
    if (seenIds.has(id)) throw new ManifestError(`写入入口 id「${id}」重复了`);
    seenIds.add(id);
    if (!(CUSTOM_APP_WRITE_TARGETS as readonly unknown[]).includes(target)) throw new ManifestError(`${at}的 target 不认识：${quote(target)}`);
    const writeTarget = target as CustomAppWritePurpose['target'];
    if (CHAT_TARGETS.includes(writeTarget)) {
      if (as !== 'user' && as !== 'character') throw new ManifestError(`${at}写到私聊，要用 as 写明这条消息算谁说的（user 或 character）`);
    } else if (as !== undefined) {
      throw new ManifestError(`${at}的目标不是私聊，不能写 as`);
    }
    if (trigger !== 'user' && trigger !== 'auto') throw new ManifestError(`${at}的 trigger 只能填 user 或 auto`);
    if (openButton !== undefined && typeof openButton !== 'boolean') throw new ManifestError(`${at}的 openButton 只能填 true 或 false`);
    if (openButton === true && !CHAT_TARGETS.includes(writeTarget)) throw new ManifestError(`${at}的目标不是私聊，不能写 openButton`);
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
  if (!Array.isArray(value)) throw new ManifestError('图片地址（imageUrls）要写成列表');
  const urls = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !IMAGE_URL_PATTERN.test(item)) throw new ManifestError(`图片地址（imageUrls）只收 https:// 开头、不含空白的完整地址：${quote(item)}`);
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
    if (LAYOUT_BREAKING_CHARS.test(widget.name)) throw new ManifestError(`第 ${index + 1} 个桌面组件（${widget.id}）的名字（name）里不能有换行或控制字符`);
  }
  return widgets.widgets;
}

function buildManifest(raw: unknown): CustomAppManifest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ManifestError('manifest.json 的内容要是一个对象');
  const source = raw as Record<string, unknown>;
  if (typeof source.id !== 'string' || !ID_PATTERN.test(source.id)) {
    throw new ManifestError('包的标识（id）只能用 3–64 位小写字母、数字、点和横线，并以字母或数字开头');
  }
  const name = readText(source.name, '名字（name）', 1, 30, true);
  const version = readText(source.version, '版本（version）', 1, 20, true);
  const author = readText(source.author, '作者（author）', 1, 40, true);
  const description = source.description === undefined ? '' : readText(source.description, '简介（description）', 0, 300, false);
  const { api } = source;
  if (typeof api !== 'number' || !Number.isInteger(api) || api < 1) throw new ManifestError('接口版本（api）要填不小于 1 的整数');
  if (api > CUSTOM_APP_API_VERSION) throw new ManifestError('这个 App 需要更新版本的应用才能安装');
  const permissions = readPermissions(source.permissions);
  const requiredPermissions = readRequiredPermissions(source.requiredPermissions, permissions);
  const modelPurposes = readModelPurposes(source.modelPurposes, api);
  // 每种调用类型：申请了对应权限就要登记至少一条这种用途，反过来也一样
  for (const kind of CUSTOM_APP_MODEL_KINDS) {
    const permission = MODEL_KIND_PERMISSION[kind];
    const wanted = permissions.includes(permission);
    const registered = modelPurposes.some((purpose) => modelPurposeKind(purpose) === kind);
    const what = KIND_NAME[permission];
    const purposeText = kind === 'chat' ? '调模型的用途（不写 kind 或写 chat）' : `kind 为 ${kind} 的用途`;
    if (wanted && !registered) throw new ManifestError(`申请了${what}（${permission}）权限，就要在 modelPurposes 里登记至少一条${purposeText}`);
    if (!wanted && registered) throw new ManifestError(`登记了${purposeText}，却没有申请${what}（${permission}）权限`);
  }
  const writePurposes = readWritePurposes(source.writePurposes, api);
  const wantsWrite = permissions.includes('write');
  if (wantsWrite && writePurposes.length === 0) throw new ManifestError('申请了写入（write）权限，就要在 writePurposes 里登记至少一个入口');
  if (!wantsWrite && writePurposes.length > 0) throw new ManifestError('登记了写入入口，却没有申请写入（write）权限');
  // 写记忆宫殿会按这个角色的全部记忆去重，「太像、没写」这个结果本身就是记忆里的内容，所以要有读取记忆的授权（hostApi.ts 的写入分支）
  if (writePurposes.some((purpose) => purpose.target === 'memory.palace') && !permissions.includes('memory.recall')) {
    throw new ManifestError('登记了写到记忆宫殿（memory.palace）的入口，就要同时申请读取记忆（memory.recall）权限');
  }
  const imageUrls = readImageUrls(source.imageUrls);
  if (imageUrls.length > 0 && !writePurposes.some((purpose) => purpose.target === 'chat.html')) {
    throw new ManifestError('只有登记了 chat.html 写入入口的包才能带图片地址（imageUrls）');
  }
  let widgets: CustomAppWidget[];
  try {
    widgets = readWidgets(source.widgets);
  } catch (error) {
    // 旧版本的包：不合格的 widgets 当表外字段丢掉
    if (!(error instanceof ManifestError) || fieldStrict('widgets', api)) throw error;
    widgets = [];
  }
  const manifest: CustomAppManifest = {
    id: source.id, name, version, author, description, api, permissions, requiredPermissions, modelPurposes,
    // 旧包没有这几项，没登记就不带这个字段，存下来的 manifest 和指纹和以前一样
    ...(writePurposes.length ? { writePurposes } : {}),
    ...(imageUrls.length ? { imageUrls } : {}),
    ...(widgets.length ? { widgets } : {}),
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
