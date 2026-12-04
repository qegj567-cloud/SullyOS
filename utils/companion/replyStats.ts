import { bucketInstantChatFailures, isAnalyticsEnabled, trackEvent } from '../analytics';
import type { CompanionDebugTurn } from './debug';

type Path = '仅正式回复' | '同模型接话' | '独立模型接话';
const counts = () => ({ 轮数: 0, 完成: 0, 中断: 0, 生成失败: 0, 语音失败: 0, 其他失败: 0, 接话已请求未交付: 0, 首次交付: 0, 十秒内首次交付: 0 });
type Counts = ReturnType<typeof counts>;
const byPath = new Map<Path, Counts>();
const lastReport = new Map<Path, string>();
let listening = false;

function flush() {
  if (!isAnalyticsEnabled()) { byPath.clear(); lastReport.clear(); return; }
  for (const [path, totals] of byPath) {
    const buckets = Object.fromEntries(Object.entries(totals).map(([key, count]) => [key, bucketInstantChatFailures(count)]));
    const signature = JSON.stringify(buckets);
    if (lastReport.get(path) === signature) continue;
    lastReport.set(path, signature);
    trackEvent('同行会话回复效果', { 方式: path, ...buckets });
  }
}

/** Only fixed counters persist in page memory. No trace, content or exact latency leaves this call. */
export function observeCompanionReply(quick: boolean, independent: boolean) {
  if (!isAnalyticsEnabled() || typeof document === 'undefined') return undefined;
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);
  }
  const path: Path = quick ? (independent ? '独立模型接话' : '同模型接话') : '仅正式回复';
  return (turn: CompanionDebugTurn) => {
    if (!isAnalyticsEnabled()) return;
    const tally = byPath.get(path) ?? counts();
    byPath.set(path, tally);
    tally.轮数++;
    if (turn.status === 'done') tally.完成++;
    else if (turn.status === 'cancelled') tally.中断++;
    else if (turn.delivery.quick?.failed || turn.delivery.full?.failed) tally.语音失败++;
    else if (turn.stages.quick_request?.status === 'error' || turn.stages.full_request?.status === 'error') tally.生成失败++;
    else tally.其他失败++;
    if (turn.requests.quick && !turn.delivery.quick?.mode && !turn.delivery.quick?.failed) tally.接话已请求未交付++;
    const first = (['quick', 'full'] as const).flatMap(phase => {
      const delivery = turn.delivery[phase];
      const at = turn.stages[`${phase}_tts`]?.end;
      return (delivery?.mode || delivery?.failed) && at !== undefined ? [at] : [];
    });
    if (first.length) {
      tally.首次交付++;
      if (Math.min(...first) <= 10_000) tally.十秒内首次交付++;
    }
  };
}
