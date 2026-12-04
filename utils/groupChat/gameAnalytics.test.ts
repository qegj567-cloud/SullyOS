import { beforeEach, expect, it, vi } from 'vitest';
import { trackEvent } from '../analytics';
import { trackGroupGame } from './gameAnalytics';

vi.mock('../analytics', () => ({ trackEvent: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

it('只发送玩法、动作和固定失败原因', () => {
    trackGroupGame('know', 'submit');
    trackGroupGame('draw', 'error', 'drawing');
    trackGroupGame('draw', 'visionSkipped');
    trackGroupGame('draw', 'error', '包含私密提示的错误' as never);
    trackGroupGame('角色姓名' as never, 'submit');
    trackGroupGame('avoid', '玩家答案' as never);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['游玩群小游戏', { 玩法: '谁最懂TA', 动作: '作答' }],
        ['游玩群小游戏', { 玩法: '你画我猜', 动作: '失败', 原因: '画稿' }],
        ['游玩群小游戏', { 玩法: '你画我猜', 动作: '识图跳过' }],
        ['游玩群小游戏', { 玩法: '你画我猜', 动作: '失败', 原因: '其他' }],
    ]);
});
