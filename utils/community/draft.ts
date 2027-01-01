// 新建反馈：把表单拼成正文，采集环境信息，把报错日志裁到上限以内。
import { Capacitor } from '@capacitor/core';
import type { SystemLog } from '../../types';
import { readBrowserEngineTier } from '../browserEngine';
import { APP_VERSION, BUILD_LABEL } from '../buildInfo';
import { stringifySystemLogsExport } from '../networkRequestSource';

export const REPRODUCE_OPTIONS = ['必然', '偶尔', '仅一次'] as const;
export interface FeedbackDraft { title: string; steps: string; expected: string; actual: string; reproduce: typeof REPRODUCE_OPTIONS[number] | ''; extra: string }

/** 没填的不写。小标题用二级标题：三级标题在 Discord 里和正文一样大，看不出层级。标题自带间距，段落之间不空行。 */
const compose = (sections: [string, string][]): string => sections.filter(([, value]) => value.trim()).map(([label, value]) => `## ${label}\n${value.trim()}`).join('\n');
/** 拼成发到论坛的正文。 */
export const composeFeedback = (draft: FeedbackDraft, environment: string): string => compose([
  ['操作步骤', draft.steps], ['预期结果', draft.expected], ['实际结果', draft.actual],
  ['能否复现', draft.reproduce], ['补充说明', draft.extra], ['环境信息', environment],
]);

export const SAME_PROBLEM = '我也有相同问题';
/** 「我也有相同问题」的回帖。留言可以不填，标题照写。 */
export const composeSameProblem = (note: string, environment: string): string =>
  [`## ${SAME_PROBLEM}`, note.trim(), compose([['环境信息', environment]])].filter(Boolean).join('\n');

/** Chromium 提供的真实安卓版本和机型；UA 里这两样被固定成 Android 10 和 K。 */
interface AndroidDetails { version: string; model: string }

async function readAndroidDetails(): Promise<AndroidDetails | undefined> {
  const data = (navigator as Navigator & { userAgentData?: { getHighEntropyValues(hints: string[]): Promise<{ platformVersion?: string; model?: string }> } }).userAgentData;
  if (!data || !/Android/.test(navigator.userAgent)) return undefined;
  try {
    const { platformVersion = '', model = '' } = await data.getHighEntropyValues(['platformVersion', 'model']);
    return { version: platformVersion.replace(/(?:\.0)+$/, ''), model };
  } catch (error) {
    console.warn('[community] 安卓版本和机型读取失败，按 UA 填写', error);
    return undefined;
  }
}

/**
 * iPhone 和 iPad 的系统版本。新系统的 UA 一直写 18，所以和统计用同一套按样式能力认出的档位（browserEngine.ts）核对：
 * 档位比 UA 新就以档位为准，否则用 UA 里更细的版本号。
 */
function appleVersion(uaVersion: string, tier: string): string {
  const range = tier.replace('Safari ', '');
  return uaVersion && !(parseInt(range, 10) > parseInt(uaVersion, 10)) ? uaVersion : range.replace('+', ' 或更高版本').replace('<', '低于 ');
}

/** 系统和浏览器，名字照浏览器自报的写法（CriOS、Edg 之类），给维护者看；认不出时是空串。 */
export function describeDevice(ua: string, { tier = '', touch = false, details }: { tier?: string; touch?: boolean; details?: AndroidDetails } = {}): string {
  const ios = /OS (\d+(?:_\d+)*) like Mac/.exec(ua)?.[1].replace(/_/g, '.');
  const android = /(Android) (\d+(?:\.\d+)*)(?:; ([^;)]+?))?(?: Build\/[^;)]*)?[;)]/.exec(ua);
  const model = details?.model || (android?.[3] !== 'K' && android?.[3]);
  // iPad 默认请求桌面网站，UA 写成 Macintosh；Mac 没有触摸屏
  const system = ios || (touch && /Macintosh/.test(ua)) ? `${/iPhone|iPod/.test(ua) ? 'iOS' : 'iPadOS'} ${appleVersion(ios ?? '', tier)}`
    : android ? [android[1], details?.version || android[2], model].filter(Boolean).join(' ')
    : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  const [, name, number] = /(MicroMessenger|SamsungBrowser|Edg\w*|OPR|Firefox|FxiOS)\/(\d+)/.exec(ua) ?? /(Chrome|CriOS)\/(\d+)/.exec(ua) ?? [];
  const safari = /Version\/(\d+(?:\.\d+)*).*Safari/.exec(ua)?.[1];
  // 安装包里跑的是系统自带的网页内核，版本号同样有用
  const browser = name ? `${/; wv\)/.test(ua) ? 'WebView' : name} ${number}` : safari ? `Safari ${safari}` : '';
  return [system, browser].filter(Boolean).join('，');
}

/** 应用自己采集、随每个反馈发出的环境信息。用户不填也不改，所以认不出设备时给浏览器自报的原文。 */
export async function describeEnvironment(ua: string = navigator.userAgent): Promise<string> {
  const device = describeDevice(ua, { tier: readBrowserEngineTier(), touch: navigator.maxTouchPoints > 1, details: await readAndroidDetails() });
  const standalone = globalThis.matchMedia?.('(display-mode: standalone)')?.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return [
    `- 应用版本：${APP_VERSION}，构建 ${BUILD_LABEL}`,
    `- 设备：${device || ua.slice(0, 200)}`,
    `- 窗口：${innerWidth} × ${innerHeight}，像素比 ${Math.round(devicePixelRatio * 100) / 100}`,
    `- 运行方式：${Capacitor.isNativePlatform() ? '安装包' : standalone ? '网页版（已添加到主屏幕）' : '网页版'}`,
  ].join('\n');
}

/** 模型名原样显示，里面的符号不当排版。 */
export const describeModel = (model: string): string => `- 对话模型：\`${model.replace(/`/g, '').trim()}\``;

const bytesOf = (value: string): number => new TextEncoder().encode(value).length;

/** 附带的报错日志，内容和「复制记录」一样。超过上限时从旧的开始去掉，返回留下的条数。日志读不了时抛错。 */
export function buildFeedbackLog(logs: readonly SystemLog[], maxBytes: number): { text: string; kept: number } {
  const newest = [...logs].sort((a, b) => b.timestamp - a.timestamp);
  const render = (kept: number) => stringifySystemLogsExport(newest.slice(0, kept));
  let text = render(newest.length);
  if (bytesOf(text) <= maxBytes) return { text, kept: newest.length };
  let fits = 0;
  for (let over = newest.length; over - fits > 1;) {
    const middle = Math.floor((fits + over) / 2);
    if (bytesOf(render(middle)) <= maxBytes) fits = middle; else over = middle;
  }
  text = render(fits);
  return { text, kept: fits };
}
