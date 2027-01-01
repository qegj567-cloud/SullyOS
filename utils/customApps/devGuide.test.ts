// @vitest-environment jsdom
// 开发文档的回归守卫：接口、名单、短码新增了文档要跟上；数值跟着代码走；示例的包能装上。
// 示例能不能在运行库里真的跑起来，在 pipeline.test.ts 的「开发文档的完整示例」里测。
// 写入一节的字段表、卡片规矩拿真的字段校验（writeTargets.ts）和消毒器（writeHtml.ts）逐项核对；消毒器要 DOMParser，所以跑在 jsdom 里。
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  CARD_CSS_AT_RULES,
  CARD_CSS_FUNCTIONS,
  CARD_CSS_REJECTED,
  CARD_CSS_REJECTED_FUNCTIONS,
  CARD_DROPPED_TAGS,
  CUSTOM_APP_DEV_GUIDE,
  CUSTOM_APP_DEV_GUIDE_DOWNLOAD,
  CUSTOM_APP_DEV_GUIDE_RULES,
  CUSTOM_APP_NETWORK_EXAMPLE,
  CUSTOM_APP_SAMPLE,
  CUSTOM_APP_SAMPLE_CARD,
  CUSTOM_APP_SHORTCUT_EXAMPLE,
  CUSTOM_APP_WIDGET_EXAMPLE,
  CUSTOM_APP_WRITE_EXAMPLE,
  HOST_ERROR_HELP,
  MANIFEST_RULES,
  WRITE_TARGET_DOCS,
} from './devGuide';
import {
  AUDIO_DATA_MAX_LENGTH,
  AUDIO_MAX_CHANNELS,
  CHAT_RECENT_MAX,
  CUSTOM_APP_API_VERSION,
  HEARTBEAT_TIMEOUT_MS,
  MODEL_AUTO_PER_DAY_DEFAULT,
  MODEL_BATCH_MAX,
  MODEL_INPUT_MAX_LENGTH,
  MODEL_USER_PER_DAY_DEFAULT,
  MODEL_USER_PER_MINUTE_DEFAULT,
  NETWORK_BODY_MAX_BYTES,
  NETWORK_HEADER_VALUE_MAX_LENGTH,
  NETWORK_PER_DAY,
  NETWORK_PER_MINUTE,
  NETWORK_RESPONSE_MAX_BYTES,
  NETWORK_TIMEOUT_MS,
  NETWORK_VALUES_MAX_BYTES,
  NETWORK_VALUES_MAX_DEPTH,
  PACKAGE_ICON_MAX_BYTES,
  PACKAGE_MAX_BYTES,
  PROMPT_TIMEOUT_MS,
  RENDER_MAX_NODES,
  SHORTCUT_ARG_MAX_LENGTH,
  SHORTCUT_DESCRIPTION_MAX_LENGTH,
  SHORTCUT_PARAMS_MAX,
  SHORTCUTS_MAX,
  STORAGE_DEFAULT_QUOTA_BYTES,
  STORAGE_VALUE_MAX_BYTES,
  STORAGE_WRITES_PER_WINDOW,
  SPEECH_AUTO_PER_DAY_DEFAULT,
  SPEECH_USER_PER_DAY_DEFAULT,
  SPEECH_USER_PER_MINUTE_DEFAULT,
  USER_TAP_WINDOW_MS,
  VISION_AUTO_PER_DAY_DEFAULT,
  VISION_IMAGE_MAX_LENGTH,
  VISION_USER_PER_DAY_DEFAULT,
  VISION_USER_PER_MINUTE_DEFAULT,
  WIDGETS_MAX,
  WIDGET_SLOTS_MAX,
  WIDGET_TEMPLATE_MAX_BYTES,
  WIDGET_TEXT_MAX_LENGTH,
  WRITE_AUTO_PER_DAY_DEFAULT,
  WRITE_BATCH_MAX,
} from './limits';
import { validateManifest } from './manifest';
import { PACKAGE_ICON_NAMES, readCustomAppPackage } from './package';
import { HOST_ERROR_CODES, HOST_METHODS } from './protocol';
import { EVENTS, HTML_TAGS, INPUT_TYPES, SVG_TAGS } from './renderer';
import { CUSTOM_APP_PERMISSIONS, CUSTOM_APP_SHORTCUT_SCENES, CUSTOM_APP_WRITE_TARGETS } from './types';
import { sanitizeAppHtml } from './writeHtml';
import { WRITE_TARGET_RULES } from './writeTargets';
import { CUSTOM_APP_AUDIO_FORMATS } from './audioData';

const doc = CUSTOM_APP_DEV_GUIDE;
const MB = 1024 * 1024;
/** 名单里的词在文档里要作为独立的词出现（a、b、i 这种单字母标签不能靠别的单词蒙混过关）。 */
const hasWord = (word: string) => new RegExp(`(^|[\\s\`'"(（：，、/])${word}($|[\\s\`'"),）：，、/(])`, 'm').test(doc);
const bodyWithoutSample = doc.slice(0, doc.indexOf('【manifest】'));

describe('开发文档覆盖全部接口和名单', () => {
  it('每个错误码都在，并且有说明', () => {
    for (const code of HOST_ERROR_CODES) {
      expect(doc).toContain(`- ${code}：`);
      expect(HOST_ERROR_HELP[code].length).toBeGreaterThan(0);
    }
  });

  it('每个权限名、每个 sully 方法都在', () => {
    for (const permission of CUSTOM_APP_PERMISSIONS) expect(hasWord(permission)).toBe(true);
    for (const method of HOST_METHODS) expect(doc).toContain(`sully.${method}(`);
  });

  it('每个事件、HTML 标签、SVG 标签、input type 都在', () => {
    for (const list of [EVENTS, HTML_TAGS, SVG_TAGS, INPUT_TYPES]) {
      for (const word of list) expect(hasWord(word), word).toBe(true);
    }
  });

  it('关键数值跟着 limits.ts 走', () => {
    for (const text of [
      `${STORAGE_VALUE_MAX_BYTES / MB} MB`,
      `${STORAGE_DEFAULT_QUOTA_BYTES / MB} MB`,
      `最多 ${STORAGE_WRITES_PER_WINDOW} 次`,
      `超过 ${HEARTBEAT_TIMEOUT_MS / 1000} 秒没响应`,
      `${USER_TAP_WINDOW_MS / 1000} 秒内的第一次 generate`,
      `${PROMPT_TIMEOUT_MS / 1000} 秒没人点`,
      `每天 ${MODEL_AUTO_PER_DAY_DEFAULT} 次`,
      `每分钟 ${MODEL_USER_PER_MINUTE_DEFAULT} 次、每天 ${MODEL_USER_PER_DAY_DEFAULT} 次`,
      `不超过 ${MODEL_INPUT_MAX_LENGTH} 字`,
      `超过 ${CHAT_RECENT_MAX} 按 ${CHAT_RECENT_MAX} 给`,
      `超过 ${RENDER_MAX_NODES} 个`,
      `每天默认最多 ${WRITE_AUTO_PER_DAY_DEFAULT} 次`,
      `识图 ${VISION_AUTO_PER_DAY_DEFAULT}、${VISION_USER_PER_MINUTE_DEFAULT}、${VISION_USER_PER_DAY_DEFAULT} 次`,
      `语音合成 ${SPEECH_AUTO_PER_DAY_DEFAULT}、${SPEECH_USER_PER_MINUTE_DEFAULT}、${SPEECH_USER_PER_DAY_DEFAULT} 次`,
      `不超过 ${VISION_IMAGE_MAX_LENGTH} 个字符`,
      `不超过 ${AUDIO_DATA_MAX_LENGTH} 个字符`,
      `格式只收 ${Object.keys(CUSTOM_APP_AUDIO_FORMATS).join('、')}`,
      '要同时申请 memory.recall',
      `最多同时 ${AUDIO_MAX_CHANNELS} 路`,
      `最多 ${WIDGETS_MAX} 个桌面组件`,
      `合计不超过 ${WIDGET_TEMPLATE_MAX_BYTES / 1024} KB`,
      `最多 ${WIDGET_SLOTS_MAX} 个`,
      `最多 ${WIDGET_TEXT_MAX_LENGTH} 字的字符串`,
      `{ source: 'widget', widgetId }`,
      `每分钟最多 ${NETWORK_PER_MINUTE} 次、每天 ${NETWORK_PER_DAY} 次，失败的也算`,
      `最多等 ${NETWORK_TIMEOUT_MS / 1000} 秒，响应不超过 ${NETWORK_RESPONSE_MAX_BYTES / MB} MB`,
      `填完不超过 ${NETWORK_HEADER_VALUE_MAX_LENGTH} 字；全部填值不超过 ${NETWORK_VALUES_MAX_BYTES / 1024} KB、最多套 ${NETWORK_VALUES_MAX_DEPTH} 层，填完的 body 不超过 ${NETWORK_BODY_MAX_BYTES / 1024} KB`,
      `shortcuts：最多 ${SHORTCUTS_MAX} 个`,
      `单行，最多 ${SHORTCUT_DESCRIPTION_MAX_LENGTH} 字`,
      `params：可选，最多 ${SHORTCUT_PARAMS_MAX} 个`,
      `每个最多 ${SHORTCUT_ARG_MAX_LENGTH} 字，超出的截掉`,
      `{ source: 'shortcut', callId, shortcutId, args, scene, character, initiatorName }`,
      `最多 ${MODEL_BATCH_MAX} 位，不能重复`,
      `内容给数组，最多 ${WRITE_BATCH_MAX} 笔`,
      ...CUSTOM_APP_SHORTCUT_SCENES,
    ]) {
      expect(doc).toContain(text);
    }
  });

  // 写入一节带了十张字段表和卡片规矩，后来又加了流式、启动参数、跳转，选图、识图、语音合成和声音（含格式名单），以及桌面组件、自绘菜单入口、联网、快捷方式和给角色看的状态、缩图示例、一次请几位角色、一次写几笔，上限随之放宽；再涨就该考虑把示例挪出提示词
  it('正文不超过 11300 个汉字，不提内部实现，不出现三个连续的反引号', () => {
    expect(bodyWithoutSample.match(/\p{Script=Han}/gu)!.length).toBeLessThanOrEqual(11300);
    expect(doc).not.toMatch(/Remote DOM|渲染器|内容策略/);
    expect(doc).not.toContain('```');
  });
});

describe('文档里的组件示例', () => {
  it('接在完整示例的 manifest 上能通过校验，文档里原样写着它', () => {
    const result = validateManifest({ ...CUSTOM_APP_SAMPLE.manifest, api: 2, widgets: [CUSTOM_APP_WIDGET_EXAMPLE] });
    expect(result.ok && result.manifest.widgets).toEqual([CUSTOM_APP_WIDGET_EXAMPLE]);
    expect(doc).toContain(JSON.stringify(CUSTOM_APP_WIDGET_EXAMPLE));
  });
});

describe('文档里的联网示例', () => {
  it('接在完整示例的 manifest 上能通过校验、原样不变，文档里原样写着它', () => {
    const result = validateManifest({ ...CUSTOM_APP_SAMPLE.manifest, modelPurposes: [], ...CUSTOM_APP_NETWORK_EXAMPLE });
    expect(result).toMatchObject({ ok: true, manifest: CUSTOM_APP_NETWORK_EXAMPLE });
    expect(doc).toContain(JSON.stringify(CUSTOM_APP_NETWORK_EXAMPLE));
  });
});

describe('文档里的快捷方式示例', () => {
  it('接在完整示例的 manifest 上能通过校验、原样不变，文档里原样写着它', () => {
    const result = validateManifest({ ...CUSTOM_APP_SAMPLE.manifest, modelPurposes: [], ...CUSTOM_APP_SHORTCUT_EXAMPLE });
    expect(result).toMatchObject({ ok: true, manifest: CUSTOM_APP_SHORTCUT_EXAMPLE });
    expect(doc).toContain(JSON.stringify(CUSTOM_APP_SHORTCUT_EXAMPLE));
  });
});

describe('文档里写的 manifest 规矩和校验一致', () => {
  const base = { ...CUSTOM_APP_SAMPLE.manifest, api: CUSTOM_APP_API_VERSION };
  const accepts = (patch: Record<string, unknown>) => validateManifest({ ...base, ...patch }).ok;
  const text = (length: number) => '字'.repeat(length);
  const purposes = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i}`, label: '用途', trigger: 'user' }));

  it('长度和个数的边界', () => {
    const R = MANIFEST_RULES;
    expect(accepts({ id: 'a'.repeat(R.idMin) }) && !accepts({ id: 'a'.repeat(R.idMin - 1) })).toBe(true);
    expect(accepts({ id: 'a'.repeat(R.idMax) }) && !accepts({ id: 'a'.repeat(R.idMax + 1) })).toBe(true);
    expect(accepts({ name: text(R.nameMax) }) && !accepts({ name: text(R.nameMax + 1) })).toBe(true);
    expect(accepts({ version: text(R.versionMax) }) && !accepts({ version: text(R.versionMax + 1) })).toBe(true);
    expect(accepts({ author: text(R.authorMax) }) && !accepts({ author: text(R.authorMax + 1) })).toBe(true);
    expect(accepts({ description: text(R.descriptionMax) }) && !accepts({ description: text(R.descriptionMax + 1) })).toBe(true);
    expect(accepts({ modelPurposes: purposes(R.purposesMax) }) && !accepts({ modelPurposes: purposes(R.purposesMax + 1) })).toBe(true);
    const purpose = (patch: Record<string, unknown>) => ({ modelPurposes: [{ id: 'poem', label: '用途', trigger: 'user', ...patch }] });
    expect(accepts(purpose({ id: 'a'.repeat(R.purposeIdMax) })) && !accepts(purpose({ id: 'a'.repeat(R.purposeIdMax + 1) }))).toBe(true);
    expect(accepts(purpose({ label: text(R.labelMax) })) && !accepts(purpose({ label: text(R.labelMax + 1) }))).toBe(true);
  });

  it('写入入口和图片地址的个数、长度', () => {
    const R = MANIFEST_RULES;
    const write = (purposes: unknown[], imageUrls?: string[]) => accepts({ permissions: ['model', 'write'], writePurposes: purposes, ...(imageUrls ? { imageUrls } : {}) });
    const entries = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `w${i}`, label: '入口', target: 'chat.html', as: 'user', trigger: 'user' }));
    expect(write(entries(R.writePurposesMax)) && !write(entries(R.writePurposesMax + 1))).toBe(true);
    const urls = (count: number) => Array.from({ length: count }, (_, i) => `https://example.com/${i}.png`);
    expect(write(entries(1), urls(R.imageUrlsMax)) && !write(entries(1), urls(R.imageUrlsMax + 1))).toBe(true);
    const longUrl = (length: number) => `https://example.com/${'a'.repeat(length - 'https://example.com/'.length)}`;
    expect(write(entries(1), [longUrl(R.imageUrlMaxLength)]) && !write(entries(1), [longUrl(R.imageUrlMaxLength + 1)])).toBe(true);
  });

  it('联网请求和密钥的个数、长度，占位能放在哪', () => {
    const R = MANIFEST_RULES;
    const origin = 'https://api.example.com/';
    const list = <T>(count: number, item: (index: number) => T) => Array.from({ length: count }, (_, i) => item(i));
    const requests = (items: Record<string, unknown>[], secrets?: unknown[]) =>
      accepts({ permissions: ['model', 'network'], requests: items.map((item, i) => ({ id: `r${i}`, label: '查', method: 'POST', url: origin, ...item })), ...(secrets ? { secrets } : {}) });
    /** 刚好 length 个能过，多一个就不行。 */
    const limit = (length: number, passes: (length: number) => boolean) => expect([passes(length), passes(length + 1)]).toEqual([true, false]);
    limit(R.requestsMax, (n) => requests(list(n, () => ({}))));
    limit(R.requestUrlMaxLength, (n) => requests([{ url: origin + 'a'.repeat(n - origin.length) }]));
    limit(R.requestHeadersMax, (n) => requests([{ headers: Object.fromEntries(list(n, (i) => [`X-${i}`, 'a'])) }]));
    limit(R.requestHeaderMaxLength, (n) => requests([{ headers: { 'X-A': 'a'.repeat(n) } }]));
    limit(R.requestBodyMaxKb * 1024, (n) => requests([{ body: ['a'.repeat(n - 4)] }]));
    limit(R.secretsMax, (n) => requests([{ url: origin + list(n, (i) => `{secret:k${i}}`).join('/') }], list(n, (i) => ({ id: `k${i}`, label: 'Key', host: 'api.example.com' }))));
    // 占位只在路径、查询、请求头的值和 body 的字符串值里；域名、body 的键名不行，别的花括号也不行
    expect(requests([{ url: `${origin}{a}?q={b}`, headers: { 'X-A': '{c}' }, body: { d: 'x{d}' } }])).toBe(true);
    for (const bad of [{ url: 'https://{host}.example.com/' }, { body: { '{key}': 1 } }, { url: `${origin}{1a}` }, { body: ['{'] }]) expect(requests([bad]), JSON.stringify(bad)).toBe(false);
    // GET 不能带 body；IP、localhost、内网域名、# 和由浏览器定的请求头不收
    for (const bad of [{ method: 'GET', body: {} }, { url: 'https://10.0.0.1/' }, { url: 'https://localhost/' }, { url: 'https://nas.local/' }, { url: `${origin}#a` }, { url: 'http://api.example.com/' }, { headers: { Cookie: 'a' } }]) {
      expect(requests([bad]), JSON.stringify(bad)).toBe(false);
    }
    // 申请了 network 就要登记请求，反过来也一样；不能标成必需；登记的密钥要用到
    expect(accepts({ permissions: ['model', 'network'] })).toBe(false);
    expect(accepts({ requests: [{ id: 'r', label: '查', method: 'GET', url: origin }] })).toBe(false);
    expect(accepts({ permissions: ['model', 'network'], requiredPermissions: ['network'], requests: [{ id: 'r', label: '查', method: 'GET', url: origin }] })).toBe(false);
    expect(requests([{}], [{ id: 'k', label: 'Key', host: 'api.example.com' }])).toBe(false);
  });

  it('快捷方式的个数、长度，私聊场合要同时申请 characters', () => {
    const [base] = CUSTOM_APP_SHORTCUT_EXAMPLE.shortcuts;
    const shortcuts = (items: Record<string, unknown>[], permissions = ['model', 'characters']) =>
      accepts({ permissions, shortcuts: items.map((item, i) => ({ ...base, id: `s${i}`, ...item })) });
    const limit = (length: number, passes: (length: number) => boolean) => expect([passes(length), passes(length + 1)]).toEqual([true, false]);
    const params = (count: number, label = '参数') => ({ params: Array.from({ length: count }, (_, i) => ({ name: `p${i}`, label })) });
    limit(SHORTCUTS_MAX, (n) => shortcuts(Array(n).fill({})));
    limit(SHORTCUT_DESCRIPTION_MAX_LENGTH, (n) => shortcuts([{ description: text(n) }]));
    limit(SHORTCUT_PARAMS_MAX, (n) => shortcuts([params(n)]));
    limit(MANIFEST_RULES.labelMax, (n) => shortcuts([{ label: text(n) }]));
    limit(MANIFEST_RULES.labelMax, (n) => shortcuts([params(1, text(n))]));
    expect(shortcuts([{ scenes: [] }])).toBe(false);
    expect(shortcuts([{}], ['model'])).toBe(false);
    expect(shortcuts([{ scenes: ['group.groupChat'] }], ['model'])).toBe(true);
  });

  it('写入入口的 target、as、trigger 和图片地址按文档的规矩校验', () => {
    const write = (purpose: Record<string, unknown>, imageUrls?: string[]) =>
      accepts({ permissions: ['memory.recall', 'model', 'write'], writePurposes: [{ id: 'w', label: '入口', trigger: 'user', ...purpose }], ...(imageUrls ? { imageUrls } : {}) });
    for (const target of CUSTOM_APP_WRITE_TARGETS) {
      const chat = target === 'chat.text' || target === 'chat.html';
      // 私聊的两种必须写 as，别的不能写
      expect(write({ target, as: 'user' }), target).toBe(chat);
      expect(write({ target }), target).toBe(!chat);
    }
    expect(write({ target: 'chat.unknown', as: 'user' })).toBe(false);
    expect(write({ target: 'memory.daily', trigger: 'sometimes' })).toBe(false);
    // 写到记忆宫殿要同时申请读取记忆
    expect(accepts({ permissions: ['model', 'write'], writePurposes: [{ id: 'w', label: '入口', trigger: 'user', target: 'memory.palace' }] })).toBe(false);
    // 图片地址：只收 https，只有登记了 chat.html 入口才能带
    expect(write({ target: 'chat.html', as: 'user' }, ['https://example.com/a.png'])).toBe(true);
    expect(write({ target: 'chat.html', as: 'user' }, ['http://example.com/a.png'])).toBe(false);
    expect(write({ target: 'chat.html', as: 'user' }, ['https://example.com/a b.png'])).toBe(false);
    expect(write({ target: 'chat.text', as: 'user' }, ['https://example.com/a.png'])).toBe(false);
    // 申请了 write 就要登记入口，反过来也一样
    expect(accepts({ permissions: ['model', 'write'] })).toBe(false);
    expect(accepts({ writePurposes: [{ id: 'w', label: '入口', target: 'memory.daily', trigger: 'user' }] })).toBe(false);
    expect(accepts({ permissions: ['model', 'write'], requiredPermissions: ['write'], writePurposes: [{ id: 'w', label: '入口', target: 'memory.daily', trigger: 'user' }] })).toBe(false);
  });

  it('model 不能标成必需；chat.read 标成必需要同时申请 characters', () => {
    expect(accepts({ requiredPermissions: ['model'] })).toBe(false);
    // 文档写的：每种用途都要申请对应的权限，反过来也一样；识图、语音合成、选图也不能标成必需
    const looking = { modelPurposes: [{ id: 'look', label: '看图', trigger: 'user', kind: 'vision' }] };
    expect(accepts({ permissions: ['vision'], ...looking })).toBe(true);
    expect(accepts({ permissions: ['model'], ...looking })).toBe(false);
    expect(accepts({ permissions: ['vision'], requiredPermissions: ['vision'], ...looking })).toBe(false);
    expect(accepts({ permissions: ['model', 'images.pick'], requiredPermissions: ['images.pick'] })).toBe(false);
    expect(accepts({ permissions: ['model', 'audio'] })).toBe(true);
    expect(accepts({ permissions: ['model', 'audio'], requiredPermissions: ['audio'] })).toBe(false);
    const readChat = (permissions: string[]) => accepts({ permissions, requiredPermissions: ['chat.read'], modelPurposes: [] });
    expect(readChat(['chat.read'])).toBe(false);
    expect(readChat(['chat.read', 'characters'])).toBe(true);
  });
});

describe('完整示例', () => {
  it('示例和写入示例的 api 填的是实际需要的最低版本：写高了旧版本的应用会拒装', () => {
    expect(CUSTOM_APP_SAMPLE.manifest.api).toBe(1);
    expect(CUSTOM_APP_WRITE_EXAMPLE.manifest.api).toBe(1);
  });

  it('manifest 能通过校验，校验后原样不变', () => {
    const result = validateManifest(CUSTOM_APP_SAMPLE.manifest);
    expect(result).toEqual({ ok: true, manifest: { ...CUSTOM_APP_SAMPLE.manifest, requiredPermissions: [] } });
  });

  it('代码是能直接放进 Worker 的经典脚本', () => {
    const { code } = CUSTOM_APP_SAMPLE;
    expect(code.trim().length).toBeGreaterThan(0);
    expect(code).not.toContain('```');
    expect(code).not.toMatch(/^\s*(import|export)\s/m);
    expect(code).not.toContain('fetch(');
    // 语法能过（经典脚本，不是模块）
    expect(() => new Function(code)).not.toThrow();
  });

  it('文档里的示例就是 CUSTOM_APP_SAMPLE 本身', () => {
    expect(doc).toContain(JSON.stringify(CUSTOM_APP_SAMPLE.manifest, null, 2));
    expect(doc).toContain(CUSTOM_APP_SAMPLE.code);
  });
});

describe('写入一节', () => {
  const section = doc.slice(doc.indexOf('## 9. 写入'), doc.indexOf('## 10. '));
  const read = (target: keyof typeof WRITE_TARGET_DOCS, data: Record<string, unknown>) =>
    WRITE_TARGET_RULES[target]!.read(data, { imageUrls: CUSTOM_APP_WRITE_EXAMPLE.manifest.imageUrls ?? [] });
  const throwsInvalid = (run: () => unknown) => expect(run).toThrow('invalid_argument');

  it('每个 target 都有一张字段表', () => {
    for (const target of CUSTOM_APP_WRITE_TARGETS) {
      const heading = `#### ${target}：`;
      expect(section, target).toContain(heading);
      const table = section.slice(section.indexOf(heading));
      expect(table.slice(table.indexOf('\n'), table.indexOf('\n####') < 0 ? undefined : table.indexOf('\n####'))).toContain('| 字段 | 类型 | 必填 | 规则 |');
      for (const field of WRITE_TARGET_DOCS[target].fields) expect(table, `${target}.${field.name}`).toContain(`| ${field.name} |`);
    }
  });

  // 还没开放的目标（WRITE_TARGET_RULES 里没有）跳过，开放时这里自动接上
  it('字段表和真的字段校验一致：示例值能过，必填的缺了、单行的有换行、只收过去的给了将来都被拒，多余的字段忽略', () => {
    for (const target of CUSTOM_APP_WRITE_TARGETS) {
      const rule = WRITE_TARGET_RULES[target];
      if (!rule) continue;
      const { fields } = WRITE_TARGET_DOCS[target];
      // character 由宿主按授权检查，不在字段校验里；表里有没有它要和「按角色」一致
      expect(fields.some((field) => field.name === 'character'), target).toBe(rule.perCharacter);
      const content = Object.fromEntries(fields.filter((field) => field.name !== 'character').map((field) => [field.name, field.example]));
      expect(() => read(target, { ...content, somethingElse: 1 }), target).not.toThrow();
      for (const field of fields) {
        if (field.name === 'character') continue;
        const { [field.name]: _omitted, ...without } = content;
        if (field.required) throwsInvalid(() => read(target, without));
        else expect(() => read(target, without), `${target}.${field.name}`).not.toThrow();
        if (field.singleLine) throwsInvalid(() => read(target, { ...content, [field.name]: '第一行\n第二行' }));
        if (field.pastDate) throwsInvalid(() => read(target, { ...content, [field.name]: '2999-01-01' }));
        if (field.maxLength !== undefined) {
          expect(() => read(target, { ...content, [field.name]: 'x'.repeat(field.maxLength!) }), `${target}.${field.name}`).not.toThrow();
          throwsInvalid(() => read(target, { ...content, [field.name]: 'x'.repeat(field.maxLength! + 1) }));
        }
      }
    }
    // 表里写到的几条细则
    throwsInvalid(() => read('worldbook.entry', { book: '书', title: '条', content: '正文', keywords: ['一,二'] }));
    throwsInvalid(() => read('bank.transaction', { type: 'expense', amount: '12.5', note: '咖啡' }));
    throwsInvalid(() => read('bank.transaction', { type: 'expense', amount: 0.1 + 0.2, note: '咖啡' }));
    throwsInvalid(() => read('calendar.anniversary', { title: '见面', date: '2027-02-14', appointment: {} }));
    throwsInvalid(() => read('life.record', { category: 'expense', content: '午饭' }));
    expect(read('chat.text', { text: 'a\u200bb\u200dc\r\n' }).fields.text).toBe('ab\u200dc\n');
  });

  it('写入接口会抛的每个短码都写在「会抛」那一行', () => {
    const throwsLine = section.split('\n').find((line) => line.startsWith('会抛：'))!;
    const source = fs.readFileSync(path.resolve(__dirname, 'hostApi.ts'), 'utf8');
    const writeBranch = source.slice(source.indexOf('const write = async'), source.indexOf('const run = async'));
    const codes = new Set([...writeBranch.matchAll(/HostApiError\('([a-z_]+)'\)/g)].map((match) => match[1]));
    // 参数检查（invalid()、requirePickedCharacter）、字段校验和「角色在写入前被删了」走的是共用的函数
    for (const code of ['invalid_argument', 'character_not_granted', 'permission_not_declared']) codes.add(code);
    // 写之前的检查（writes.ts 的 WRITE_PRECHECKS）抛的短码
    const writes = fs.readFileSync(path.resolve(__dirname, 'writes.ts'), 'utf8');
    const prechecks = writes.slice(writes.indexOf('const WRITE_PRECHECKS'), writes.indexOf('export const checkCustomAppWrite'));
    for (const [, code] of prechecks.matchAll(/HostApiError\('([a-z_]+)'\)/g)) codes.add(code);
    expect(codes.size).toBeGreaterThan(5);
    for (const code of codes) expect(throwsLine, code).toContain(code);
  });

  it('示例 manifest 能通过校验、原样不变，示例代码语法能过', () => {
    const result = validateManifest(CUSTOM_APP_WRITE_EXAMPLE.manifest);
    expect(result).toEqual({ ok: true, manifest: { ...CUSTOM_APP_WRITE_EXAMPLE.manifest, requiredPermissions: [] } });
    expect(section).toContain(JSON.stringify(CUSTOM_APP_WRITE_EXAMPLE.manifest, null, 2));
    expect(section).toContain(CUSTOM_APP_WRITE_EXAMPLE.code);
    expect(() => new Function(CUSTOM_APP_WRITE_EXAMPLE.code)).not.toThrow();
    // 示例里调的每个入口都登记了
    for (const [, id] of CUSTOM_APP_WRITE_EXAMPLE.code.matchAll(/sully\.write\('([a-z-]+)'/g)) {
      expect(CUSTOM_APP_WRITE_EXAMPLE.manifest.writePurposes!.map((purpose) => purpose.id)).toContain(id);
    }
  });

  it('制作器的提示词里带着写入一节', () => {
    expect(CUSTOM_APP_DEV_GUIDE_RULES).toContain(section);
  });
});

it('联网接口会抛的每个短码都写在它的「会抛」那一行', () => {
  const section = doc.slice(doc.indexOf('联网（network）：'));
  const throwsLine = section.split('\n').find((line) => line.startsWith('- 会抛：'))!;
  const source = fs.readFileSync(path.resolve(__dirname, 'hostApi.ts'), 'utf8');
  const branch = source.slice(source.indexOf('const askNetwork = async'), source.indexOf('const autoWriteLimitReached'));
  const codes = new Set([...branch.matchAll(/networkBlocked\('([a-z_]+)'\)/g)].map((match) => match[1]).concat('network_failed'));
  // 没申请权限在第 6 节开头统一写过；unavailable 只在宿主没接上发送时出现，运行页总是接着的
  for (const code of ['permission_not_declared', 'unavailable']) codes.delete(code);
  expect(codes.size).toBeGreaterThan(5);
  for (const code of codes) expect(throwsLine, code).toContain(code);
});

describe('HTML 卡片的规矩和真的消毒器一致', () => {
  const imageUrls = CUSTOM_APP_WRITE_EXAMPLE.manifest.imageUrls ?? [];
  const sanitize = (html: string) => sanitizeAppHtml(html, imageUrls);
  const keepsStyle = (css: string) => sanitize(`<style>${css}</style>`).html.includes('<style>');

  it('文档里的卡片示例经消毒后一字不变，用到的图片地址都登记了', () => {
    expect(doc).toContain(CUSTOM_APP_SAMPLE_CARD);
    const result = sanitize(CUSTOM_APP_SAMPLE_CARD);
    expect(result.html).toBe(CUSTOM_APP_SAMPLE_CARD);
    expect(result.removed).toBe(0);
    expect(result.imageUrls).toEqual(imageUrls);
    expect(CUSTOM_APP_SAMPLE_CARD).toContain('content: "\\201C"');
  });

  it('列出的会整段丢掉的写法真的被丢，style 属性里也一样', () => {
    for (const { css, show } of CARD_CSS_REJECTED) {
      expect(doc).toContain(show ?? css);
      expect(keepsStyle(css), css).toBe(false);
      if (!css.startsWith('@')) {
        const declarations = css.slice(css.indexOf('{') + 1, css.lastIndexOf('}'));
        expect(sanitize(`<p style='${declarations}'>x</p>`).html, css).toBe('<p>x</p>');
      }
    }
  });

  it('列出的函数和 @ 规则都能用，列出的名单外函数都被拒', () => {
    for (const fn of CARD_CSS_FUNCTIONS.split(' ')) expect(keepsStyle(`.a { --x: ${fn}(1); }`), fn).toBe(true);
    for (const rule of CARD_CSS_AT_RULES) expect(keepsStyle(`@${rule} a { .b { color: red; } }`), rule).toBe(true);
    for (const fn of CARD_CSS_REJECTED_FUNCTIONS) expect(keepsStyle(`.a { --x: ${fn}(1); }`), fn).toBe(false);
    expect(keepsStyle('@font-face { font-family: x; src: url(data:font/woff2;base64,AAAA); }')).toBe(false);
  });

  it('列出的标签连内容一起去掉；名单外的其他标签只拆外壳；链接去掉地址；没登记的图片整个去掉', () => {
    for (const tag of CARD_DROPPED_TAGS) {
      const { html } = sanitize(`<p>前<${tag}>秘密</${tag}>后</p>`);
      expect(html, tag).not.toContain(`<${tag}`);
      // embed 是单标签，后面的字不算它的内容
      if (tag !== 'embed') expect(html, tag).not.toContain('秘密');
    }
    expect(sanitize('<form><b>留下</b></form><font color="red">也留下</font>').html).toBe('<b>留下</b>也留下');
    expect(sanitize('<a href="https://example.com/" onclick="x()">链接</a>').html).toBe('<a>链接</a>');
    expect(sanitize('<img src="https://example.com/other.png"><img src="data:image/svg+xml,AAAA">').html).toBe('');
  });
});

describe('下载版的打包说明', () => {
  it('写到的每个图标文件名和上限都和读包的代码一致', () => {
    expect(CUSTOM_APP_DEV_GUIDE_DOWNLOAD.startsWith(CUSTOM_APP_DEV_GUIDE)).toBe(true);
    for (const name of PACKAGE_ICON_NAMES) expect(CUSTOM_APP_DEV_GUIDE_DOWNLOAD).toContain(name);
    expect(CUSTOM_APP_DEV_GUIDE_DOWNLOAD).toContain(`${PACKAGE_ICON_MAX_BYTES / MB} MB`);
    expect(CUSTOM_APP_DEV_GUIDE_DOWNLOAD).toContain(`${PACKAGE_MAX_BYTES / MB} MB`);
  });

  it('照说明把示例打成 zip（文件在最外层），能直接导入', async () => {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(CUSTOM_APP_SAMPLE.manifest, null, 2));
    zip.file('app.js', CUSTOM_APP_SAMPLE.code);
    const pack = await readCustomAppPackage(new Blob([await zip.generateAsync({ type: 'arraybuffer' })]));
    expect(pack.manifest.id).toBe(CUSTOM_APP_SAMPLE.manifest.id);
    expect(pack.code).toBe(CUSTOM_APP_SAMPLE.code);
  });
});
