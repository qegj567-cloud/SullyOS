import { trackEvent } from '../analytics';

const gameNames = { avoid: '默契避雷', know: '谁最懂TA', draw: '你画我猜' } as const;
const actions = {
    start: '开局', submit: '作答', hint: '补笔', reveal: '揭晓',
    publish: '发到群里', quit: '放弃', retry: '重试', error: '失败', visionSkipped: '识图跳过',
} as const;
const reasons = { model: '模型', drawing: '画稿', storage: '保存' } as const;

export function trackGroupGame(game: keyof typeof gameNames, action: keyof typeof actions, reason?: keyof typeof reasons) {
    if (!Object.hasOwn(gameNames, game) || !Object.hasOwn(actions, action)) return;
    const data: Record<string, string> = { 玩法: gameNames[game], 动作: actions[action] };
    if (action === 'error') data.原因 = reason && Object.hasOwn(reasons, reason) ? reasons[reason] : '其他';
    trackEvent('游玩群小游戏', data);
}
