import { trackEvent } from './analytics';

export function trackFishingClimate(action: unknown): void {
    switch (action) {
        case 'intro': trackEvent('彼方人造气候', { 动作: '观看开场' }); break;
        case 'leave': trackEvent('彼方人造气候', { 动作: '暂离开场' }); break;
        case 'unlock': trackEvent('彼方人造气候', { 动作: '解锁' }); break;
        case 'open': trackEvent('彼方人造气候', { 动作: '打开修改气候' }); break;
        case 'cancel': trackEvent('彼方人造气候', { 动作: '取消修改' }); break;
        case 'change': trackEvent('彼方人造气候', { 动作: '修改成功' }); break;
        case 'unlock-failed': trackEvent('彼方人造气候', { 动作: '解锁失败', 原因: '本机存档' }); break;
        case 'change-failed': trackEvent('彼方人造气候', { 动作: '修改失败', 原因: '本机存档' }); break;
        case 'stale': trackEvent('彼方人造气候', { 动作: '修改失败', 原因: '状态变化' }); break;
    }
}

/** Only the action and fixed outcome. Never accept a speaker, reply, name or error message. */
export function trackChristmasFeature(action: unknown): void {
    switch (action) {
        case 'story': trackEvent('体验彼方圣诞节', { 功能: '节前对话' }); break;
        case 'story-complete': trackEvent('体验彼方圣诞节', { 功能: '收录节前回忆' }); break;
        case 'dialogue': trackEvent('体验彼方圣诞节', { 功能: '节日对话' }); break;
        case 'replay': trackEvent('体验彼方圣诞节', { 功能: '回看对话' }); break;
        case 'collection': trackEvent('体验彼方圣诞节', { 功能: '圣诞节收藏' }); break;
        case 'gift': trackEvent('体验彼方圣诞节', { 功能: '收到节日赠礼' }); break;
        case 'failed': trackEvent('体验彼方圣诞节', { 功能: '收录失败', 原因: '本机存档' }); break;
        case 'change': trackEvent('体验彼方圣诞节', { 功能: '更换装扮' }); break;
        case 'remove': trackEvent('体验彼方圣诞节', { 功能: '去除装扮' }); break;
        case 'outfit-failed': trackEvent('体验彼方圣诞节', { 功能: '换装失败', 原因: '本机存档' }); break;
        case 'photo-open': trackEvent('体验彼方圣诞节', { 功能: '打开合照编辑器' }); break;
        case 'photo-save': trackEvent('体验彼方圣诞节', { 功能: '收录合照' }); break;
        case 'photo-failed': trackEvent('体验彼方圣诞节', { 功能: '合照收录失败', 原因: '本机存档' }); break;
        case 'photo-view': trackEvent('体验彼方圣诞节', { 功能: '查看图鉴合照' }); break;
        case 'photo-export': trackEvent('体验彼方圣诞节', { 功能: '导出合照' }); break;
        case 'photo-cancel': trackEvent('体验彼方圣诞节', { 功能: '取消分享合照' }); break;
        case 'photo-export-failed': trackEvent('体验彼方圣诞节', { 功能: '合照导出失败', 原因: '文件导出' }); break;
    }
}

// 分发处重写固定字面量。新增入口不会自动上传，角色、剧情、物品名称不进统计。
export function trackSARFeature(feature: string): void {
    let label: string;
    switch (feature) {
        case 'room': label = '活动室'; break;
        case 'dialogue': label = '角色交谈'; break;
        case 'replay': label = '剧情回顾'; break;
        case 'water': label = '钓鱼'; break;
        case 'board': label = '水产市场'; break;
        case 'garden': label = '恐龙花园'; break;
        case 'gacha': label = '芯片卡池'; break;
        case 'cabinet': label = '组装柜'; break;
        case 'modules': label = '模块商店'; break;
        case 'warehouse': label = '仓库'; break;
        case 'settings': label = '设置'; break;
        case 'collection': label = '收藏册'; break;
        case 'roster': label = '名册'; break;
        case 'simulation': label = '推演'; break;
        default: return;
    }
    trackEvent('使用SAR功能', { 功能: label });
}

export function trackSARModuleEnd(target: string): void {
    if (target === 'character') trackEvent('提前结束SAR模块', { 对象: '角色' });
    else if (target === 'user') trackEvent('提前结束SAR模块', { 对象: '自己' });
}

export function trackAnniversaryDownload(result: string): void {
    switch (result) {
        case 'shared': trackEvent('保存周年赠礼', { 结果: '分享' }); break;
        case 'downloaded': trackEvent('保存周年赠礼', { 结果: '下载' }); break;
        case 'cancelled': trackEvent('保存周年赠礼', { 结果: '取消' }); break;
        case 'failed': trackEvent('保存周年赠礼', { 结果: '失败' }); break;
    }
}
