/**
 * 中转相关的埋点，口径见 docs/analytics.md「大陆连接优化」。
 * 只报源码里写死的字面量：不带地址、令牌、搜索词、歌名和报错原文。
 */
import { bucketSessionMessages, trackEvent } from './analytics';
import { decisionShareBucket } from './decisionAnalytics';
import { RELAY_FEATURES, type RelayFeature, type RelayProxyFeature } from './relayFeatures';

export type RelayFailureReason = '令牌失效' | '限额' | '代理不通' | '连不上' | '超时' | '其他';
type RelayLine = '中转' | '直连';

// 主动消息那项在看板里一直叫「主动消息2.0」，不跟着简称改
const featureName = (feature: RelayFeature) =>
  feature === 'amsg2' ? '主动消息2.0' : RELAY_FEATURES.find(item => item.id === feature)!.name;

export const relayElapsedBucket = (ms: number): '1秒内' | '1到3秒' | '3到8秒' | '8秒以上' =>
  ms < 1000 ? '1秒内' : ms < 3000 ? '1到3秒' : ms < 8000 ? '3到8秒' : '8秒以上';

// 逐条报会攒出用户几点点单、几点搜歌的时间线，所以只在内存里计数，页面切到后台时报一次档位。
interface Tally { feature: RelayProxyFeature; line: RelayLine; elapsed: number[]; failed: number; reason: RelayFailureReason | '没有失败'; reported: string }
const tallies = new Map<string, Tally>();
let installed = false;

function report(): void {
  for (const tally of tallies.values()) {
    const sorted = [...tally.elapsed].sort((a, b) => a - b);
    const props = {
      功能: featureName(tally.feature),
      线路: tally.line,
      次数: bucketSessionMessages(sorted.length),
      失败占比: decisionShareBucket(tally.failed, sorted.length),
      最近失败原因: tally.reason,
      典型用时: relayElapsedBucket(sorted[Math.floor(sorted.length / 2)]),
    };
    const signature = JSON.stringify(props);
    if (signature === tally.reported) continue;
    tally.reported = signature;
    trackEvent('本次会话代理线路', props);
  }
}

/** 记一次经官方主代理的请求：走的哪条线、多久收到响应头、为什么没走通。只加内存计数。 */
export function noteProxyRoute(feature: RelayProxyFeature, line: RelayLine, elapsedMs: number, failure?: RelayFailureReason): void {
  const key = `${feature}|${line}`;
  const tally = tallies.get(key) ?? { feature, line, elapsed: [], failed: 0, reason: '没有失败', reported: '' };
  tallies.set(key, tally);
  tally.elapsed.push(elapsedMs);
  if (failure) { tally.failed += 1; tally.reason = failure; }
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') report(); });
}

/** 用户亲手拨某一项中转开关。 */
export const trackRelaySwitch = (feature: RelayFeature, on: boolean): void =>
  trackEvent('切换大陆连接优化', { 功能: featureName(feature), 状态: on ? '开' : '关' });

/** 打开中转前那道数据提醒的结局。 */
export const trackRelayConsent = (accepted: boolean): void =>
  trackEvent('大陆连接优化提醒', { 结果: accepted ? '确认打开' : '先不开' });

/** 冷启动快照那一格：开到什么程度。 */
export const relaySnapshotValue = (
  config: { useRelay?: boolean; relayToken?: string; relayFeatures?: Partial<Record<RelayProxyFeature, boolean>> },
): '没开' | '开了没令牌' | '仅2.0' | '仅其他功能' | '都有' => {
  const others = Object.values(config.relayFeatures ?? {}).some(Boolean);
  if (!config.useRelay && !others) return '没开';
  if (!config.relayToken?.trim()) return '开了没令牌';
  return !others ? '仅2.0' : config.useRelay ? '都有' : '仅其他功能';
};
