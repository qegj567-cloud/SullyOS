import { AppID } from '../types';

// 「自理安全区」的 App 名单：这些 App 自己把内容铺满到刘海/home 条下，并用
// --chrome-top / --safe-bottom 给顶/底控件让位，所以外壳（PhoneShell）不再统一加 padding，
// 刘海那块显示的就是 App 自己的背景色，实现顶部无缝。
// 不在名单里的 App 仍由外壳兜底让位安全区（见 docs：TODO(safe-area-A) 迁移计划）。
export const SELF_SAFE_AREA_APPS: ReadonlySet<AppID> = new Set<AppID>([
    AppID.Launcher,
    AppID.VRWorld,
    AppID.Chat,
    AppID.GroupChat,
    AppID.Social,
    // 批量迁移（顶栏用 --chrome-top 让开安全区和 SullyOS 状态栏，外层/内层拆见各 App）：
    AppID.Settings,
    AppID.Character,
    AppID.ThemeMaker,
    AppID.Appearance,
    AppID.Gallery,
    AppID.SpaceManager,
    AppID.Date,
    AppID.User,
    AppID.Journal,
    AppID.Schedule,
    AppID.Room,
    AppID.CheckPhone,
    AppID.FriendFeed,
    AppID.Study,
    AppID.FAQ,
    AppID.Game,
    AppID.Worldbook,
    AppID.Novel,
    AppID.Bank,
    AppID.XhsStock,
    AppID.XhsFreeRoam,
    AppID.Browser,
    AppID.Songwriting,
    AppID.Music,
    AppID.Call,
    AppID.VoiceDesigner,
    AppID.Guidebook,
    AppID.LifeSim,
    AppID.MemoryPalace,
    AppID.Handbook,
    AppID.QQBridge,
    AppID.HotNews,
    AppID.WorldHome,
    AppID.CharCreatorDev,
    AppID.SpecialMoments,
    AppID.CustomApp,
    AppID.AppManager,
    AppID.AppMarket,
    AppID.LifeRecord,
    AppID.DesktopPet,
]);

// 自己处理横屏左右刘海的 App：壁纸、舞台或整屏的左右滑动要铺到屏幕边，由各自的控件引用 --safe-left / --safe-right。
// 其余 App 由外壳给它们的根节点加左右内边距（index.html 的 data-sully-side-inset 规则）。
const SELF_SIDE_SAFE_AREA_APPS: ReadonlySet<AppID> = new Set<AppID>([
    AppID.Launcher,
]);

export const shellInsetsAppSides = (appId: AppID): boolean => !SELF_SIDE_SAFE_AREA_APPS.has(appId);

// 外壳是否需要替这个 App 让出安全区：不在自理名单里的才需要。
export const shellHandlesSafeArea = (appId: AppID): boolean => !SELF_SAFE_AREA_APPS.has(appId);
