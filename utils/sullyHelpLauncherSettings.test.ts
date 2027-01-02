import { expect, it, vi } from 'vitest';
import { readHelpDeskSettings } from './sullyHelpSettings';

vi.mock('./activeMsgStore', async importOriginal => {
    const actual = await importOriginal<typeof import('./activeMsgStore')>();
    return { ...actual, ActiveMsgStore: { ...actual.ActiveMsgStore, getGlobalConfig: vi.fn(async () => null) } };
});
/** 数据载入完成时摘要里一定有「外观」；收窄一下类型。 */
const widgetsOf = (result: Awaited<ReturnType<typeof readHelpDeskSettings>>) => {
    if (!('外观' in result)) throw new Error('设置摘要缺少外观');
    return result.外观.桌面组件;
};
const base = { isDataLoaded: true, apiConfig: {}, memoryPalaceConfig: { lightLLM: {}, embedding: {} }, realtimeConfig: {} } as any;

it('Sully-11 读到桌面组件库的个数和被移除的内置组件名，模板、组件样式、角色和照片都不带', async () => {
    const theme = {
        launcherWidgetInstances: {
            'widget:photo#p1': { config: { image: 'blobref:PRIVATE_IMAGE' } },
            'widget:custom:PRIVATE_TEMPLATE#a1': { config: { charId: 'PRIVATE_CHAR' } },
            'widget:anniversary#demo': { config: {anniversaryId:'PRIVATE_ANNIVERSARY', style:'classic'} },
            'widget:calendar#demo': { config: {scope:'PRIVATE_CHAR'} },
            'widget:character': { config: { charId: 'PRIVATE_CHAR' } },
        },
        timeContractPinnedCovers: {'PRIVATE_CHAR':'PRIVATE_ANNIVERSARY'},
        launcherCustomWidgets: [{ id: 'PRIVATE_TEMPLATE', name: 'PRIVATE_NAME', sizes: ['2x2'], html: '<div>PRIVATE_HTML</div>', css: '.PRIVATE_CSS{}' }],
        launcherWidgetCss: '.sully-widget-card{color:red}/* PRIVATE_CSS */',
        launcherRemovedWidgets: ['widget:clock', 'PRIVATE_JUNK', 'widget:constructor'],
        launcherMusicVisible: false,
    };
    const result = await readHelpDeskSettings({ ...base, theme });
    expect(widgetsOf(result)).toEqual({
        当前桌面皮肤有组件库: true,
        从组件库加的组件数: 4,
        指定了纪念日的组件数: 1, 置顶纪念日的分册数: 1, 经典半透明纪念日小卡数: 1, 已限制范围的月历数: 1,
        显示大小为铺满格子的组件数: 0,
        自制模板数: 1,
        写了组件样式: true,
        移除了的默认组件: ['正在播放', '时钟'],
    });
    expect(JSON.stringify(result)).not.toContain('PRIVATE');

    const untouched = await readHelpDeskSettings({ ...base, theme: { skin: 'companion' } });
    expect(widgetsOf(untouched)).toEqual({
        当前桌面皮肤有组件库: true, 组件页:'第二页', 已替换常用应用数:0, 从组件库加的组件数: 0,
        指定了纪念日的组件数: 0, 置顶纪念日的分册数: 0, 经典半透明纪念日小卡数: 0, 已限制范围的月历数: 0, 自制模板数: 0, 写了组件样式: false, 移除了的默认组件: '无',
    });
});
