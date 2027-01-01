import { Capacitor } from '@capacitor/core';

/**
 * 这份构建是不是 iOS 安装包。iOS 包有一批功能不带，清单和每项的原因见 docs/ios-package.md。
 *
 * 构建变量由 `pnpm build:ios` 设置，直接按这个常量写的三元，打包时会摇掉用不到的那一支；
 * 运行时的平台判断兜住没走这条脚本打出来的包。
 */
export const IS_IOS_PACKAGE: boolean = import.meta.env.VITE_NATIVE_TARGET === 'ios' || isNativeOn('ios');

function isNativeOn(platform: 'ios' | 'android'): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === platform;
  } catch {
    return false;
  }
}

/** 装在手机上的安装包（iOS 与安卓）：没有浏览器、标签页和扩展，数据在 App 自己的存储里。重复出现的平台说法从 utils/platformWording.ts 取。 */
export const IS_PACKAGED_APP: boolean = IS_IOS_PACKAGE || isNativeOn('android');

/** 只有部分构建带的功能，每项的原因见 docs/ios-package.md。手册里「构建：」标记写的也是这里的名字。 */
export const PACKAGE_FEATURES = [
  'postOffice', // 彼方 · 邮局 / 漂流瓶
  'signalPoetry', // 彼方 · 信号坠落处诗集
  'neteaseMusic', // 网易云音乐音源
  'xiaohongshu', // 小红书自由活动与图库
  'weibo', // 好友圈的微博接入
  'beautySubmission', // 美化投稿
  'tipping', // 打赏入口
  'homeIconEditor', // 主屏图标编辑器
  'unreviewedCustomApps', // 自定义 App 里没过审的包：导入文件、安装、运行（过审的照常装、照常开）
  'restrictedCustomApps', // 自定义 App 里带敏感标签的过审包：浏览、链接安装、安装、运行
  'customAppMaker', // 协同工作的「App 制作」和应用管理里的「下载开发文档」
  'communityFeedback', // 使用帮助里的「问题反馈」：浏览和发布官方社区论坛的内容，只有 App Store 构建不带
  'customApps', // 整套自定义 App，只有 App Store 构建不带
] as const;
export type PackageFeature = (typeof PACKAGE_FEATURES)[number];

/** iOS 包里只有 TestFlight 构建带的。 */
const TESTFLIGHT_FEATURES: readonly PackageFeature[] = ['customApps', 'communityFeedback'];

/**
 * 这份构建带不带某个功能。
 *
 * 要用在「这个功能是否生效」的判定处，不能只用来藏入口：
 * 从网页版导入的备份里可能带着已经开启的配置，在 iOS 包里也必须不生效。
 * 配置和数据本身原样保留，备份导回网页版后照常可用。
 *
 * TESTFLIGHT_FEATURES 里的另看构建变量 VITE_IOS_STORE（`pnpm build:ios:store` 设为 1）：App Store 构建不带，TestFlight 构建照常带。
 * 只能靠构建变量区分，审核人员测的包在运行时读不出是不是商店正式版。
 */
export const packageHas = (feature: PackageFeature): boolean =>
  !IS_IOS_PACKAGE || (TESTFLIGHT_FEATURES.includes(feature) && import.meta.env.VITE_IOS_STORE !== '1');
