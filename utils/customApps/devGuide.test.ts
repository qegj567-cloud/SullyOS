// 开发文档的回归守卫：接口、名单、短码新增了文档要跟上；数值跟着代码走；示例的包能装上。
// 示例能不能在运行库里真的跑起来，在 pipeline.test.ts 的「开发文档的完整示例」里测。
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { CUSTOM_APP_DEV_GUIDE, CUSTOM_APP_DEV_GUIDE_DOWNLOAD, CUSTOM_APP_SAMPLE, HOST_ERROR_HELP, MANIFEST_RULES } from './devGuide';
import {
  CHAT_RECENT_MAX,
  HEARTBEAT_TIMEOUT_MS,
  MODEL_AUTO_PER_DAY_DEFAULT,
  MODEL_INPUT_MAX_LENGTH,
  MODEL_USER_PER_DAY_DEFAULT,
  MODEL_USER_PER_MINUTE_DEFAULT,
  PACKAGE_ICON_MAX_BYTES,
  PACKAGE_MAX_BYTES,
  PROMPT_TIMEOUT_MS,
  RENDER_MAX_NODES,
  STORAGE_DEFAULT_QUOTA_BYTES,
  STORAGE_VALUE_MAX_BYTES,
  STORAGE_WRITES_PER_WINDOW,
  USER_TAP_WINDOW_MS,
} from './limits';
import { validateManifest } from './manifest';
import { PACKAGE_ICON_NAMES, readCustomAppPackage } from './package';
import { HOST_ERROR_CODES, HOST_METHODS } from './protocol';
import { EVENTS, HTML_TAGS, INPUT_TYPES, SVG_TAGS } from './renderer';
import { CUSTOM_APP_PERMISSIONS } from './types';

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
    ]) {
      expect(doc).toContain(text);
    }
  });

  it('正文不超过 6000 个汉字，不提内部实现，不出现三个连续的反引号', () => {
    expect(bodyWithoutSample.match(/\p{Script=Han}/gu)!.length).toBeLessThanOrEqual(6000);
    expect(doc).not.toMatch(/Remote DOM|渲染器|内容策略/);
    expect(doc).not.toContain('```');
  });
});

describe('文档里写的 manifest 规矩和校验一致', () => {
  const base = { ...CUSTOM_APP_SAMPLE.manifest };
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

  it('model 不能标成必需；chat.read 标成必需要同时申请 characters', () => {
    expect(accepts({ requiredPermissions: ['model'] })).toBe(false);
    const readChat = (permissions: string[]) => accepts({ permissions, requiredPermissions: ['chat.read'], modelPurposes: [] });
    expect(readChat(['chat.read'])).toBe(false);
    expect(readChat(['chat.read', 'characters'])).toBe(true);
  });
});

describe('完整示例', () => {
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
