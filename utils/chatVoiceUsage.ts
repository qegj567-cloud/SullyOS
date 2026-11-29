import { bucketInstantChatFailures, isAnalyticsEnabled, trackEvent } from './analytics';

const counts = () => ({ 打开: 0, 尝试: 0, 发出: 0, 取消: 0, 收音失败: 0, 转写失败: 0, 无文本: 0, 保存失败: 0 });
const totals = { 录音: counts(), 文字: counts() };
const last = new Map<string, string>();
let attached = false;

function flush() {
    for (const mode of ['录音', '文字'] as const) {
        if (!isAnalyticsEnabled()) { totals[mode] = counts(); last.delete(mode); continue; }
        if (!totals[mode].打开 && !totals[mode].尝试) continue;
        const buckets = Object.fromEntries(Object.entries(totals[mode]).map(([key, value]) => [key, bucketInstantChatFailures(value)]));
        const signature = JSON.stringify(buckets);
        if (last.get(mode) === signature) continue;
        last.set(mode, signature);
        trackEvent('私聊语音输入效果', { 方式: mode, ...buckets });
    }
}

export function countVoiceInput(mode: keyof typeof totals, action: keyof ReturnType<typeof counts>) {
    if (!isAnalyticsEnabled()) return;
    if (!attached) {
        attached = true;
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', () => { if (document.hidden) queueMicrotask(flush); });
    }
    totals[mode][action]++;
}
