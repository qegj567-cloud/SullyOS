/**
 * 应用内锁写给模型看的两段文字：用法教学和当前状态。说明见 docs/app-lock.md「角色看到什么」。
 *
 * 零依赖叶子（连 type import 都没有）：定时主动消息由 Worker 到点渲染锁的状态，
 * 两边各写一份措辞的话，同一个角色在聊天里和主动消息里看到的锁会对不上。
 */

/**
 * 用法教学。什么都锁不了时返回空串：不教一个用不上的能力，免得角色写了标签却什么都没发生。
 * phonePresets 是连接了 Latch 时的白名单预设名（已去掉会破坏标签的字符），null 是没连接、锁不了手机。
 */
export const buildAppLockTeaching = ({ proactive, appNames, chatLockable, phonePresets, maxMinutes }: {
    proactive: boolean;
    appNames: string[];
    chatLockable: boolean;
    phonePresets: string[] | null;
    maxMinutes: number;
}): string => {
    if (appNames.length === 0 && !chatLockable && !phonePresets) return '';
    const inPhone = [appNames.length > 0 ? '某个 App' : '', chatLockable ? '和某个联系人的聊天窗口' : ''].filter(Boolean).join('，或者');
    const what = [inPhone && `对方手机里的${inPhone}`, phonePresets ? '对方的整台手机' : ''].filter(Boolean).join('，还可以锁住');
    const examples: string[] = [];
    if (appNames.length > 0) examples.push(`锁 App：[[ACTION:LOCK | app | ${appNames[0]} | 45 | 先去睡觉，明天再玩]]`);
    if (chatLockable) examples.push('锁聊天窗口：[[ACTION:LOCK | chat | 自己 | 30 | 我要冷静一下]]');
    if (phonePresets) examples.push('锁手机：[[ACTION:LOCK | phone | 默认 | 45 | 专心写作业，写完来找我]]');
    if (appNames.length > 0) examples.push(`提前解开一把：[[ACTION:UNLOCK | app | ${appNames[0]}]]`);
    if (phonePresets) examples.push('提前解开手机：[[ACTION:UNLOCK | phone]]');
    examples.push('解开你设下的全部锁：[[ACTION:UNLOCK]]');

    const lines = [
        '### 上锁',
        `你可以锁住${what}，到点自动解开。需要时在回复末尾单独一行写：`,
        ...examples.map(e => `- ${e}`),
        `四段依次是类型（${[appNames.length > 0 || !phonePresets ? 'app' : '', chatLockable ? 'chat' : '', phonePresets ? 'phone' : ''].filter(Boolean).join(' 或 ')}）、目标、分钟数、留言。分钟数最多 ${maxMinutes}；留言会显示在锁住的页面上，可以不写。`,
    ];
    if (appNames.length > 0) lines.push(`能锁的 App 只有这些：${appNames.join('、')}。`);
    if (chatLockable) lines.push('锁聊天窗口时目标写联系人的名字；写「自己」就是锁你和对方的这个窗口。');
    if (phonePresets) {
        lines.push('锁手机时，白名单以外的 App 和网站全都打不开，比锁单个 App 重得多，想清楚了再用。和你的聊天窗口不会被锁，对方随时能回来找你。');
        lines.push(phonePresets.length > 0
            ? `锁手机时目标写白名单的名字，它决定哪些 App 还能用。现有的白名单：${phonePresets.join('、')}。不挑就写「默认」。`
            : '锁手机时目标写「默认」。');
        lines.push('手机已经被别人锁着时，你锁不上，也解不开。');
    }
    lines.push('你只能解开自己上的锁。');
    lines.push(proactive
        ? '锁不锁、锁多久，你可以按情况自己决定，但要有分寸：锁是真的会拦住对方的，别动不动就锁，也别拿它闹着玩。'
        : '只有对方明确要你帮忙锁的时候才上锁，不要自己决定去锁。');
    return `\n\n${lines.join('\n')}\n`;
};

const formatRemaining = (ms: number): string => {
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    if (minutes < 60) return `约 ${minutes} 分钟`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `约 ${hours} 小时 ${rest} 分钟` : `约 ${hours} 小时`;
};

/**
 * 这个角色当前设下的锁。只写相对时长，不写钟点：钟点要按时区折算，相对时长不用。
 * 没有锁时也明说没有：上一轮写了标签却没锁成（目标不在名单里、名字对不上），
 * 角色得能从这里看出来，而不是照着自己说过的话以为锁还在。
 */
export const buildAppLockStatus = (locks: { label: string; until: number }[], now: number): string => {
    const active = locks.filter(l => l.until > now).sort((a, b) => a.until - b.until);
    if (active.length === 0) return '\n### 你设下的锁\n你现在没有锁着任何东西。\n';
    const rows = active.map(l => `- ${l.label}：还剩${formatRemaining(l.until - now)}`);
    return `\n### 你设下的锁\n${rows.join('\n')}\n`
        + '（让你心里有数就好，不用每句话都提。已经锁着的不用再写标签，再写一次会从现在重新计时。）\n';
};
