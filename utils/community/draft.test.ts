// 新建反馈拼正文、认设备、裁日志。
import { afterEach, expect, it, vi } from 'vitest';
import type { SystemLog } from '../../types';
import { FEEDBACK_RULE_SECTIONS, feedbackRules } from '../../components/community/FeedbackFormPage';
import { buildFeedbackLog, composeFeedback, composeSameProblem, describeDevice, describeEnvironment, describeModel } from './draft';

it('没填的项不写进正文，首尾空白去掉', () => {
  const draft = { title: '无法保存', steps: ' 打开设置\n点击保存 ', expected: '保存成功', actual: '没有反应', reproduce: '必然', extra: ' ' } as const;
  const body = '## 操作步骤\n打开设置\n点击保存\n## 预期结果\n保存成功\n## 实际结果\n没有反应\n## 能否复现\n必然';
  expect(composeFeedback(draft, '')).toBe(body);
  expect(composeFeedback(draft, '- 设备：iOS')).toBe(`${body}\n## 环境信息\n- 设备：iOS`);
});

it.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1', 'iOS 18.2，Safari 18.2'],
  ['Mozilla/5.0 (Linux; Android 14; 23127PN0CC Build/UKQ1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36', 'Android 14 23127PN0CC，WebView 131'],
  ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0', 'Android 10，EdgA 131'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'macOS，Chrome 131'],
  ['别的东西', ''],
])('认系统和浏览器：%s', (ua, text) => expect(describeDevice(ua)).toBe(text));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
it.each([
  ['UA 停在 18，按样式能力认出更新的系统', IPHONE, { tier: 'Safari 26+' }, 'iOS 26 或更高版本'],
  ['档位和 UA 对得上时用更细的版本号', IPHONE, { tier: 'Safari 18' }, 'iOS 18.6'],
  ['更早的系统 UA 可信', IPHONE.replace('18_6', '14_8'), { tier: 'Safari <15.4' }, 'iOS 14.8'],
  ['iPad 请求桌面网站', MAC, { tier: 'Safari 17.4-17.7', touch: true }, 'iPadOS 17.4-17.7，Safari 26.1'],
  ['Mac 没有触摸屏', MAC, { tier: 'Safari 26+' }, 'macOS，Safari 26.1'],
  ['安卓用浏览器给的真实版本和机型', ANDROID, { details: { version: '16', model: 'Pixel 9' } }, 'Android 16 Pixel 9，Chrome 140'],
  ['安卓没给机型时不写 K', ANDROID, { details: { version: '16', model: '' } }, 'Android 16，Chrome 140'],
])('系统版本：%s', (_name, ua, known, text) => expect(describeDevice(ua, known)).toBe(text));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const stubPage = (navigator: object) => { for (const [name, value] of Object.entries({ innerWidth: 390, innerHeight: 844, devicePixelRatio: 2.625, navigator })) vi.stubGlobal(name, value); };

it('环境信息由应用采集，认不出设备时给浏览器自报的原文', async () => {
  stubPage({ userAgent: '' });
  const text = await describeEnvironment('别的东西');
  expect(text.split('\n').map((line) => line.split('：')[0])).toEqual(['- 应用版本', '- 设备', '- 窗口', '- 运行方式']);
  expect(text).toContain('- 设备：别的东西\n- 窗口：390 × 844，像素比 2.63');
});

it('安卓的真实版本读不到时按 UA 写，并记下原因', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubPage({ userAgent: ANDROID, userAgentData: { getHighEntropyValues: async () => ({ platformVersion: '16.0.0', model: 'Pixel 9' }) } });
  expect(await describeEnvironment()).toContain('- 设备：Android 16 Pixel 9，Chrome 140');
  stubPage({ userAgent: ANDROID, userAgentData: { getHighEntropyValues: async () => { throw new Error('不允许'); } } });
  expect(await describeEnvironment()).toContain('- 设备：Android 10，Chrome 140');
  expect(warn).toHaveBeenCalledOnce();
});

it('「我也有相同问题」：不留言也写标题和环境信息', () => {
  expect(composeSameProblem(' ', '- 设备：iOS')).toBe('## 我也有相同问题\n## 环境信息\n- 设备：iOS');
  expect(composeSameProblem(' 重启后也会 ', '- 设备：iOS')).toBe('## 我也有相同问题\n重启后也会\n## 环境信息\n- 设备：iOS');
});

it('模型名里的符号不当排版', () => expect(describeModel(' [免费]gpt`_5 ')).toBe('- 对话模型：`[免费]gpt_5`'));

it('日志超过上限时从旧的开始去掉，留下的仍是完整的 JSON', () => {
  const logs = Array.from({ length: 50 }, (_, index) => ({ id: String(index), timestamp: index, type: 'error', source: 'test', message: `第 ${index} 条 ${'长'.repeat(200)}` }) as SystemLog);
  expect(buildFeedbackLog(logs, 1024 * 1024).kept).toBe(50);
  const { text, kept } = buildFeedbackLog(logs, 8 * 1024);
  expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(8 * 1024);
  expect(kept).toBeGreaterThan(3);
  const ids = (JSON.parse(text).logs as SystemLog[]).map((log) => Number(log.id));
  expect(ids).toHaveLength(kept);
  expect([ids[0], ids[ids.length - 1]]).toEqual([49, 50 - kept]);
});

it('日志里有循环引用和 bigint 也附得上', () => {
  const context: any = { big: BigInt(5) };
  context.self = context;
  const { text, kept } = buildFeedbackLog([{ id: '1', timestamp: 1, type: 'error', source: 'test', message: '坏', context } as SystemLog], 1e6);
  expect(kept).toBe(1);
  expect(JSON.parse(text).logs[0].context).toEqual({ big: '5', self: '[Circular]' });
});

it('首次发布前显示的规则从社区规则文档里取，节标题都对得上', () => {
  const rules = feedbackRules();
  for (const title of FEEDBACK_RULE_SECTIONS) expect(rules).toContain(`## ${title}`);
  expect(rules).toContain('无效反馈');
  expect(rules).not.toContain('类脑');
});
