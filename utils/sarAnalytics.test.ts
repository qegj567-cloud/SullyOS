import { beforeEach, expect, it, vi } from 'vitest';
const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock('./analytics', () => ({ trackEvent }));
import { trackSARFeature, trackSARModuleEnd, trackAnniversaryDownload, trackChristmasFeature, trackFishingClimate } from './sarAnalytics';
beforeEach(() => vi.clearAllMocks());
it('人造气候仅上报固定动作与失败分类，不带天气、鱼名、存档或错误原文', () => {
    for (const value of ['snow', '低压鳐', 'aiven', 'constructor', '__proto__', { used: 1 }, new Error('私密原文')]) trackFishingClimate(value);
    expect(trackEvent).not.toHaveBeenCalled();
    for (const action of ['intro', 'leave', 'unlock', 'open', 'cancel', 'change', 'unlock-failed', 'change-failed', 'stale']) trackFishingClimate(action);
    expect(trackEvent.mock.calls).toEqual([
        ['彼方人造气候', { 动作: '观看开场' }], ['彼方人造气候', { 动作: '暂离开场' }], ['彼方人造气候', { 动作: '解锁' }],
        ['彼方人造气候', { 动作: '打开修改气候' }], ['彼方人造气候', { 动作: '取消修改' }], ['彼方人造气候', { 动作: '修改成功' }],
        ['彼方人造气候', { 动作: '解锁失败', 原因: '本机存档' }], ['彼方人造气候', { 动作: '修改失败', 原因: '本机存档' }],
        ['彼方人造气候', { 动作: '修改失败', 原因: '状态变化' }],
    ]);
});
it('圣诞事件只记录固定动作和失败分类，不带人物、正文、物品和错误原文', () => {
    for (const input of ['caian', 'aiven', '小雨', '叮。', 'christmas-dinosaur', 'constructor', '__proto__', { error: '私密内容' }, null]) trackChristmasFeature(input);
    expect(trackEvent).not.toHaveBeenCalled();
    for (const action of ['story', 'story-complete', 'dialogue', 'replay', 'collection', 'gift', 'failed', 'change', 'remove', 'outfit-failed']) trackChristmasFeature(action);
    expect(trackEvent.mock.calls).toEqual([
        ['体验彼方圣诞节', { 功能: '节前对话' }], ['体验彼方圣诞节', { 功能: '收录节前回忆' }],
        ['体验彼方圣诞节', { 功能: '节日对话' }], ['体验彼方圣诞节', { 功能: '回看对话' }],
        ['体验彼方圣诞节', { 功能: '圣诞节收藏' }], ['体验彼方圣诞节', { 功能: '收到节日赠礼' }],
        ['体验彼方圣诞节', { 功能: '收录失败', 原因: '本机存档' }],
        ['体验彼方圣诞节', { 功能: '更换装扮' }], ['体验彼方圣诞节', { 功能: '去除装扮' }],
        ['体验彼方圣诞节', { 功能: '换装失败', 原因: '本机存档' }],
    ]);
});
it('圣诞合照只统计七个固定动作，收录、导出和取消分开计数', () => {
    for (const action of ['photo-open', 'photo-save', 'photo-failed', 'photo-view', 'photo-export', 'photo-cancel', 'photo-export-failed']) {
        trackChristmasFeature(action);
    }
    expect(trackEvent.mock.calls).toStrictEqual([
        ['体验彼方圣诞节', { 功能: '打开合照编辑器' }],
        ['体验彼方圣诞节', { 功能: '收录合照' }],
        ['体验彼方圣诞节', { 功能: '合照收录失败', 原因: '本机存档' }],
        ['体验彼方圣诞节', { 功能: '查看图鉴合照' }],
        ['体验彼方圣诞节', { 功能: '导出合照' }],
        ['体验彼方圣诞节', { 功能: '取消分享合照' }],
        ['体验彼方圣诞节', { 功能: '合照导出失败', 原因: '文件导出' }],
    ]);
});
it('圣诞合照拒绝选择明细、图像、路径、带用户信息的动作和异常对象', () => {
    for (const input of [
        'photo-select', 'photo-open:caian', 'photo-save-私密备注', 'photo-export:file:///private/photo.png',
        'data:image/png;base64,cHJpdmF0ZQ==', 'blob:https://private.invalid/photo', 'file:///private/photo.png',
        { action: 'photo-save', characters: ['私密角色'], caption: '私密备注' }, new Error('私密路径'),
    ]) trackChristmasFeature(input);
    expect(trackEvent).not.toHaveBeenCalled();
});
it('提前结束只统计对象类型，不上传角色名、模块名或轮次', () => {
    trackSARModuleEnd('私密角色名');
    trackSARModuleEnd('constructor');
    expect(trackEvent).not.toHaveBeenCalled();
    trackSARModuleEnd('character');
    trackSARModuleEnd('user');
    expect(trackEvent.mock.calls).toEqual([
        ['提前结束SAR模块', { 对象: '角色' }], ['提前结束SAR模块', { 对象: '自己' }],
    ]);
});
it('只允许固定 SAR 入口，未知/原型键/秘密字符串不会透传', () => {
    for (const input of ['https://private.invalid/secret', 'private-char-name', 'constructor', '__proto__', '', 'unknown']) trackSARFeature(input);
    expect(trackEvent).not.toHaveBeenCalled();
    for (const input of ['room','dialogue','replay','water','board','garden','gacha','cabinet','modules','warehouse','settings','collection','roster','simulation']) trackSARFeature(input);
    expect(trackEvent).toHaveBeenCalledTimes(14);
    expect(trackEvent).toHaveBeenCalledWith('使用SAR功能', { 功能: '恐龙花园' });
    expect(trackEvent).toHaveBeenCalledWith('使用SAR功能', { 功能: '推演' });
});
it('周年下载结果只记录固定结果代号，不能带错误原文', () => {
    trackAnniversaryDownload('secret error detail');
    expect(trackEvent).not.toHaveBeenCalled();
    for (const result of ['shared','downloaded','cancelled','failed']) trackAnniversaryDownload(result);
    expect(trackEvent.mock.calls).toEqual([
        ['保存周年赠礼', { 结果: '分享' }], ['保存周年赠礼', { 结果: '下载' }],
        ['保存周年赠礼', { 结果: '取消' }], ['保存周年赠礼', { 结果: '失败' }],
    ]);
});
