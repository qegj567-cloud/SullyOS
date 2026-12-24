import { AppID } from '../types';
import { trackEvent } from './analytics';
import { DISABLEABLE_APP_IDS, readDisabledApps, writeDisabledApps } from './disabledApps';
import { cancelCloudGenJob, listCloudGenJobs } from './cloudGen/registry';
import { mutateFriendFeed } from './friendFeed';

/** 上报用的固定名字，不从应用清单取：清单里的名字将来可能变成用户能改的。 */
const ANALYTICS_NAMES: Partial<Record<string, string>> = {
    [AppID.FriendFeed]: '哔哔', [AppID.VRWorld]: '彼方', [AppID.DesktopPet]: '随行桌宠', [AppID.Social]: 'Spark',
    [AppID.Study]: '自习室', [AppID.Game]: 'TRPG', [AppID.Novel]: '笔友会', [AppID.Songwriting]: '写歌', [AppID.HotNews]: '热点',
    [AppID.Guidebook]: '攻略本', [AppID.LifeSim]: '都市人生', [AppID.Journal]: '交换日记', [AppID.SpecialMoments]: '特别时光', [AppID.AppMarket]: '应用市场',
};

/**
 * 停用或启用一个内置应用。只改名单，不碰应用自己的设置和内容，所以重新启用就是原样。
 * 例外是哔哔积压的动态通知：启用前先作废，否则旧动态会在接下来几轮聊天里一起塞给角色。
 * 放在启用这一步而不是停用时，停用期间到达的（在途的同步、恢复的备份）才一并处理得到。
 */
export async function setBuiltinAppEnabled(id: string, enabled: boolean): Promise<void> {
    const disabled = new Set(readDisabledApps());
    if (!DISABLEABLE_APP_IDS.has(id) || disabled.has(id) === !enabled) return;
    if (enabled && id === AppID.FriendFeed) {
        // 失败不挡启用：哔哔的数据读不出来时，用户得先能打开它
        await mutateFriendFeed(feed => {
            for (const notice of feed.notices || []) { notice.done = true; delete notice.lease; }
        }).catch(error => console.warn('[builtinApps] 重新启用哔哔时作废积压通知失败', error));
    }
    // 上面可能等过一次读库，写之前重读，免得盖掉这期间对别的应用的改动
    const latest = new Set(readDisabledApps());
    if (enabled) latest.delete(id); else latest.add(id);
    writeDisabledApps([...latest]);
    if (!enabled && id === AppID.FriendFeed) {
        // 在云端跑的刷新和接话反正不会落库，取消掉，免得停用后还弹一条完成通知；判丢的也一并收掉，免得重新启用后又冒出来
        for (const job of listCloudGenJobs()) if (job.purpose === 'friend-feed' || job.purpose === 'friend-reply') void cancelCloudGenJob(job.jobId);
    }
    const app = ANALYTICS_NAMES[id];
    if (app) trackEvent('切换内置应用', { 应用: app, 状态: enabled ? '启用' : '停用' });
}
