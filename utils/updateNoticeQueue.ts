import { isChristmasMomentLaunchWindow, isKanataChristmas } from './vrWorld/christmasCalendar';
import { packageHas } from './iosPackage';
import { RELEASE_CHANNEL } from './releaseChannel';
import { isSpecialHome } from './homeWidgetPage';
import { getProxyWorkerUrl, rewriteStaleWorkerUrl } from './proxyWorker';
import { isXhsLocalNoticeWindow, resolveXhsDeploymentMode } from './xhsMcpConfig';
import { XHS_LOCAL_NOTICE_KEY, WIDGET_FACE_UPDATE_KEY, WINTER_LETTER_KEY, CHRISTMAS_MOMENT_LAUNCH_KEY, CHRISTMAS_UPDATE_KEY, AMSG_RECENT_UPDATE_KEY, GAME_NIGHT_UPDATE_KEY, HELP_STICKERS_UPDATE_KEY, PET_UPDATE_KEY, RELEASE_V325_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';

/**
 * 启动公告队列的顺序和已读判断。启动时要同步判断有没有公告，弹窗本身
 * （components/UpdateNotificationEvent.tsx）带图片和样式，等真要弹时才加载，所以两者分开放。
 * Only current announcements are eligible, even on a fresh installation.
 */
export const UPDATE_QUEUE_KEYS: readonly string[] = [
    // 12.24–12.25 圣诞限定时光首登提醒优先展示，单次启动只弹一条。
    CHRISTMAS_MOMENT_LAUNCH_KEY,
    // 圣诞预热季只占一轮启动，未读月度信和常规公告留到下一次。
    CHRISTMAS_UPDATE_KEY,
    // 过渡期只提醒正在用小红书旧版接入的用户。
    ...(packageHas('xiaohongshu') ? [XHS_LOCAL_NOTICE_KEY] : []),
    // 桌面组件改了大小、怎么换回去。canary 也弹：那边的用户已经看到变化了，更新日志里的一行容易错过。
    WIDGET_FACE_UPDATE_KEY,
    // 版本公告排在圣诞两条后面：前面的公告关掉就结束本轮，它下次启动再弹。canary 用户已在 canary 更新日志里看过，不弹。
    ...(RELEASE_CHANNEL === 'stable' ? [RELEASE_V325_UPDATE_KEY, WINTER_LETTER_KEY] : []),
    ...(packageHas('tipping') ? [SULLY_SUPPORT_NOTICE_KEY] : []),
    ...(RELEASE_CHANNEL === 'stable' ? [PET_UPDATE_KEY] : []),
    GAME_NIGHT_UPDATE_KEY,
    HELP_STICKERS_UPDATE_KEY,
    AMSG_RECENT_UPDATE_KEY,
];

/** storage 读不出来时当成看过：宁可少弹一次，也别每次开机都糊用户一脸。 */
export const isUpdateSeen = (key: string): boolean => {
    try {
        return !!localStorage.getItem(key);
    } catch {
        return true;
    }
};

/** 当前用户用的是不是图标和组件排在一起的桌面。居家、手游这几套皮肤的桌面没有变化，换回来以后再提醒。 */
const usesIconDesktop = (): boolean => {
    try { return !isSpecialHome(JSON.parse(localStorage.getItem('os_theme') || '{}')?.skin); } catch { return true; /* 读不出主题时按默认桌面算 */ }
};

function usesLegacyXhs() {
    if (!packageHas('xiaohongshu') || !isXhsLocalNoticeWindow()) return false;
    try {
        const config = JSON.parse(localStorage.getItem('os_realtime_config') || 'null')?.xhsMcpConfig;
        if (!config?.enabled || typeof config.serverUrl !== 'string' || !config.serverUrl.trim()) return false;
        // 和设置页一样，先认出历史公共代理，再判断没有 mode 的旧配置。
        const serverUrl = rewriteStaleWorkerUrl(config.serverUrl);
        return resolveXhsDeploymentMode({ ...config, serverUrl }, getProxyWorkerUrl() + '/api') === 'local';
    } catch { return false; /* 不能确认用户在用旧入口时不打扰。 */ }
}

const eligible = (key: string) => {
    if (key === XHS_LOCAL_NOTICE_KEY) return usesLegacyXhs();
    if (key === CHRISTMAS_MOMENT_LAUNCH_KEY) return isChristmasMomentLaunchWindow();
    if (key === CHRISTMAS_UPDATE_KEY) return isKanataChristmas();
    if (key === WIDGET_FACE_UPDATE_KEY) return usesIconDesktop();
    return true;
};
export const isNoticePending = (key: string) => !isUpdateSeen(key) && eligible(key);
export const supportsDialog = () => typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function';
export const shouldShowUpdateNotification = (): boolean => supportsDialog() && UPDATE_QUEUE_KEYS.some(isNoticePending);

/**
 * 新装设备首次确认使用说明时调用：版本公告是给老用户看的更新说明，新用户不弹。
 * 月度信（打赏报告与感谢名单）和 12.24–12.25 圣诞限定时光提醒不是版本说明，新用户也照常收到，所以不记已读。
 */
export const markUpdateNotificationsSeen = (): void => {
    for (const key of UPDATE_QUEUE_KEYS) {
        if (key === SULLY_SUPPORT_NOTICE_KEY || key === CHRISTMAS_MOMENT_LAUNCH_KEY || !eligible(key)) continue;
        try { localStorage.setItem(key, '1'); } catch { /* 写不进去最多多弹一次 */ }
    }
};
