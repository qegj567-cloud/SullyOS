// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { trackEvent } from '../analytics';
import { observeCompanionReply } from './replyStats';
import { CompanionDebugStore } from './debug';

vi.mock('../analytics', async original => ({ ...await original<typeof import('../analytics')>(), trackEvent: vi.fn(), isAnalyticsEnabled: () => true }));

it('buckets completed and discarded paid attempts once on page exit, without turn content', () => {
  let now = 0;
  const store = new CompanionDebugStore(() => now);
  const turn = store.start(new AbortController().signal, 'private user line', false, observeCompanionReply(false, false));
  turn.begin('full_tts'); now = 3500; turn.deliveryStart('full', 'text'); turn.finish('done');
  const aborted = new AbortController();
  const quick = store.start(aborted.signal, 'private input', true, observeCompanionReply(true, true));
  quick.request('quick', 'private body'); aborted.abort();
  expect(trackEvent).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new Event('pagehide'));
  expect(trackEvent).toHaveBeenCalledTimes(2);
  expect(trackEvent).toHaveBeenCalledWith('同行会话回复效果', expect.objectContaining({ 方式: '仅正式回复', 轮数: '1', 完成: '1', 十秒内首次交付: '1' }));
  expect(trackEvent).toHaveBeenCalledWith('同行会话回复效果', expect.objectContaining({ 方式: '独立模型接话', 轮数: '1', 中断: '1', 接话已请求未交付: '1' }));
  expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toMatch(/private|3500/);
});
